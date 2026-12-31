"""回本了么 • local HTTP server or loopback upstream behind an HTTPS reverse proxy."""

import hashlib
import hmac
import json
import os
from pathlib import Path
import secrets
import sqlite3
import sys
from threading import BoundedSemaphore, Lock
from time import monotonic, time
from collections import deque
from contextlib import asynccontextmanager, contextmanager
import unicodedata
from datetime import date, datetime
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from urllib.parse import unquote, urlsplit

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, ValidationError
from starlette.exceptions import HTTPException as StarletteError

STATIC = Path(__file__).resolve().parent / "static"
PORT = int(os.getenv("HUIBEN_PORT", "5198"))
MAX_VAULT_BYTES = 16 * 1024 * 1024
SESSION_TTL = 30 * 86400
HASH_SLOTS = BoundedSemaphore(2)


def default_data_dir():
    if path := os.getenv("HUIBEN_DATA_DIR"):
        return Path(path).expanduser()
    base = "Library/Application Support" if sys.platform == "darwin" else ".local/share"
    return Path.home() / base / "shiii-huiben"


@contextmanager
def database(path):
    db = sqlite3.connect(path, timeout=8)
    try:
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("PRAGMA secure_delete=ON")
        with db:
            yield db
    finally:
        db.close()


def initialize(path):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    path.touch(mode=0o600, exist_ok=True)
    with database(path) as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript("""
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL,
                lookup TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
                salt BLOB NOT NULL, digest BLOB NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token BLOB PRIMARY KEY, user_id INTEGER NOT NULL
                    REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS by_user ON sessions(user_id);
            CREATE INDEX IF NOT EXISTS by_expiry ON sessions(expires);
            CREATE TABLE IF NOT EXISTS vaults (
                user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                version INTEGER NOT NULL DEFAULT 0, payload TEXT
            );
        """)


class Login(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    username: str
    password: str


class Profile(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    name: str


class Confirm(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    password: str


class Password(Confirm):
    oldPassword: str


class Vault(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    version: int
    data: dict


def validate_dates(data, zone):
    try:
        today = datetime.now(ZoneInfo(zone)).date() if zone else date.today()
    except (ValueError, ZoneInfoNotFoundError):
        raise HTTPException(422, "设备时区无效。") from None

    def parse(value):
        try:
            day = date.fromisoformat(value)
            if day.isoformat() == value:
                return day
        except (ValueError, TypeError):
            pass
        raise HTTPException(422, "请填写有效日期。")

    items = data.get("items", [])
    if not isinstance(items, list):
        raise HTTPException(422, "物品列表格式错误。")
    for item in items:
        if not isinstance(item, dict):
            raise HTTPException(422, "物品格式错误。")
        if "date" not in item and "status" not in item and "endDate" not in item:
            continue  # Legacy records without lifecycle fields.
        start = parse(item.get("date"))
        closed = item.get("status") not in ("active", "idle", None)
        end = parse(item.get("endDate")) if closed or item.get("endDate") else today
        if not start <= end <= today:
            raise HTTPException(422, "结束日期必须在获取日期至今天之间。")
        fees = item.get("expenses", [])
        if not isinstance(fees, list):
            raise HTTPException(422, "费用格式错误。")
        for fee in fees:
            if not isinstance(fee, dict) or not start <= parse(fee.get("date")) <= end:
                raise HTTPException(422, "费用日期超出持有期间，请先核对收支明细。")


def body(model):
    """Limit JSON before parsing, including requests without Content-Length."""
    async def parse(request: Request):
        if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
            raise HTTPException(415, "请使用 JSON 格式。")
        limit = MAX_VAULT_BYTES + 1024 if model is Vault else 8192
        buffer = bytearray()
        async for part in request.stream():
            if len(buffer) + len(part) > limit:
                raise HTTPException(413, "数据超过上限，请减少图片大小或数量。")
            buffer.extend(part)
        try:
            return model.model_validate_json(buffer)
        except ValidationError:
            raise HTTPException(422, "提交的字段缺失或格式不正确。") from None

    return parse


def derive(password, salt):
    # Parameters fixed for the v1 schema. Bound simultaneous memory use on small instances.
    if not HASH_SLOTS.acquire(timeout=3):
        raise HTTPException(429, "当前请求较多，请稍后再试。")
    try:
        return hashlib.scrypt(password.encode(), salt=salt, n=2**17, r=8, p=1,
                              maxmem=192 * 1024 * 1024, dklen=32)
    finally:
        HASH_SLOTS.release()


def check_password(password):
    if not 8 <= len(password) <= 128:
        raise HTTPException(422, "密码长度需为 8 至 128 个字符。")


def verify(user, password):
    check_password(password)
    # Derive once even if the name doesn't exist.
    attempt = derive(password, user["salt"] if user else bytes(16))
    return user is not None and hmac.compare_digest(attempt, user["digest"])


def username_key(name):
    if not (2 <= len(name) <= 32 and all(c.isalnum() or c in "_.-" for c in name)):
        raise HTTPException(422, "用户名需为 2 至 32 个字符，只能包含字母、数字、中文或 _ . -")
    return unicodedata.normalize("NFKC", name).casefold()


def public_user(user):
    return {"username": user["username"], "name": user["name"]}


class Throttle:
    """Small single-worker sliding window for expensive account operations."""
    def __init__(self):
        self.events = {}
        self.lock = Lock()

    def check(self, request, action):
        key = (request.client.host if request.client else "local", action)
        with self.lock:
            now = monotonic()
            for k, values in list(self.events.items()):
                if values[-1] <= now - 300:
                    del self.events[k]
            events = self.events.setdefault(key, deque())
            while events and events[0] <= now - 300:
                events.popleft()
            if len(events) >= (12 if action == "register" else 25):
                raise HTTPException(429, "操作过于频繁，请稍后再试。")
            events.append(now)


def create_app(data_dir=None, port=PORT, origin=None):
    directory = Path(data_dir or default_data_dir()).resolve()
    if directory == STATIC or STATIC in directory.parents:
        raise ValueError("数据库不能位于公开资源目录内。")
    path = directory / "huiben.sqlite3"
    origin = (os.getenv("HUIBEN_ORIGIN", "") if origin is None else origin).lower().rstrip("/")
    if origin:
        url = urlsplit(origin)
        if (url.scheme != "https" or not url.hostname or url.username is not None
                or url.path or url.query or url.fragment):
            raise ValueError("HUIBEN_ORIGIN 必须是无路径的 HTTPS 站点地址。")
        origins = {url.netloc: origin}
    else:
        hosts = (f"127.0.0.1:{port}", f"localhost:{port}")
        origins = {host: "http://" + host for host in hosts}

    cookie = "__Host-huiben" if origin else "huiben_session"
    throttle = Throttle()

    @asynccontextmanager
    async def lifespan(_):
        initialize(path)
        yield

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)

    @app.middleware("http")
    async def guard(request: Request, call_next):
        host = request.headers.get("host", "").lower()
        source = request.headers.get("origin")
        site = request.headers.get("sec-fetch-site")
        if host not in origins:
            return JSONResponse({"error": "访问地址无效。"}, status_code=403)
        if source is not None and source.lower() != origins[host]:
            return JSONResponse({"error": "请从本站提交请求。"}, status_code=403)
        if request.url.path.startswith("/api/") and site not in {None, "same-origin", "none"}:
            return JSONResponse({"error": "不允许跨站请求。"}, status_code=403)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
            "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"
        )
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        elif (request.url.path.startswith("/icons/") and response.status_code == 200
              and response.headers.get("content-type") == "image/png"):
            response.headers["Cache-Control"] = "private, max-age=86400"
        else:
            response.headers["Cache-Control"] = "no-cache"
        return response

    @app.exception_handler(StarletteError)
    async def request_error(request, exc):
        detail = exc.detail
        if exc.status_code in (404, 405):
            detail = "找不到对应的页面或接口。"
        return JSONResponse({"error": detail}, status_code=exc.status_code)

    @app.exception_handler(sqlite3.Error)
    async def database_error(request, exc):
        return JSONResponse({"error": "暂时无法读写数据，请稍后再试。"}, status_code=503)

    def digest(request):
        return hashlib.sha256(request.cookies.get(cookie, "").encode()).digest()

    def signout(db, request, response):
        db.execute("DELETE FROM sessions WHERE token=?", (digest(request),))
        response.delete_cookie(cookie, path="/", secure=bool(origin), httponly=True, samesite="strict")

    def signin(db, request, response, uid):
        now = int(time())
        db.execute("DELETE FROM sessions WHERE token=? OR expires<=?", (digest(request), now))
        token = secrets.token_urlsafe(32)
        db.execute("INSERT INTO sessions VALUES(?,?,?)",
                   (hashlib.sha256(token.encode()).digest(), uid, now + SESSION_TTL))
        response.set_cookie(cookie, token, path="/", secure=bool(origin), httponly=True,
                            samesite="strict", max_age=SESSION_TTL)

    def current(db, request, required=True):
        user = db.execute(
            "SELECT u.* FROM users u JOIN sessions s ON u.id=s.user_id "
            "WHERE s.token=? AND s.expires>?", (digest(request), int(time()))
        ).fetchone()
        expected = request.headers.get("X-Huiben-User")
        if required and not user:
            raise HTTPException(401, "登录已失效，请重新登录。")
        if user and expected and unquote(expected) != user["username"]:
            raise HTTPException(401, "当前账号已变更，请刷新页面。")
        return user

    @app.get("/api/health")
    def health():
        with database(path) as db:
            db.execute("SELECT version, payload FROM vaults LIMIT 0")
        return {"version": "1.4.1", "commit": os.getenv("HUIBEN_COMMIT", "local")}

    @app.get("/api/me")
    def me(request: Request):
        with database(path) as db:
            user = current(db, request, required=False)
            if not user:
                return {"user": None}
            revision = db.execute("SELECT version FROM vaults WHERE user_id=?", (user["id"],)).fetchone()
            return {"user": public_user(user), "version": revision["version"]}

    @app.post("/api/register")
    def register(request: Request, response: Response, entry: Login = Depends(body(Login))):
        key = username_key(entry.username)
        check_password(entry.password)
        throttle.check(request, "register")
        salt = secrets.token_bytes(16)
        password_hash = derive(entry.password, salt)
        with database(path) as db:
            cursor = db.execute(
                "INSERT INTO users(username, lookup, name, salt, digest) "
                "VALUES(?,?,?,?,?) ON CONFLICT(lookup) DO NOTHING",
                (entry.username, key, entry.username, salt, password_hash)
            )
            if not cursor.rowcount:
                raise HTTPException(409, "这个用户名已注册，请换一个或直接登录。")
            uid = cursor.lastrowid
            db.execute("INSERT INTO vaults(user_id) VALUES(?)", (uid,))
            signin(db, request, response, uid)
            return {"user": {"username": entry.username, "name": entry.username}}

    @app.post("/api/login")
    def login(request: Request, response: Response, entry: Login = Depends(body(Login))):
        key = username_key(entry.username)
        throttle.check(request, "login")
        with database(path) as db:
            user = db.execute("SELECT * FROM users WHERE lookup=?", (key,)).fetchone()
            if not verify(user, entry.password):
                raise HTTPException(401, "用户名或密码错误。")
            db.execute("BEGIN IMMEDIATE")
            if not db.execute("SELECT 1 FROM users WHERE id=? AND digest=?",
                              (user["id"], user["digest"])).fetchone():
                raise HTTPException(401, "账号有变更，请重新登录。")
            signin(db, request, response, user["id"])
            return {"user": public_user(user)}

    @app.post("/api/logout")
    def logout(request: Request, response: Response):
        with database(path) as db:
            current(db, request, required=False)
            signout(db, request, response)
        return {}

    @app.post("/api/profile")
    def profile(request: Request, entry: Profile = Depends(body(Profile))):
        name = entry.name.strip()
        if not 1 <= len(name) <= 32 or any(ord(c) < 32 for c in name):
            raise HTTPException(422, "昵称需为 1 至 32 个字符。")
        with database(path) as db:
            db.execute("BEGIN IMMEDIATE")
            user = current(db, request)
            db.execute("UPDATE users SET name=? WHERE id=?", (name, user["id"]))
            return {"user": {"username": user["username"], "name": name}}

    @app.post("/api/password")
    def password(request: Request, response: Response, entry: Password = Depends(body(Password))):
        check_password(entry.password)
        with database(path) as db:
            user = current(db, request)
            throttle.check(request, "sensitive")
            if not verify(user, entry.oldPassword):
                raise HTTPException(403, "原密码不正确。")
            salt = secrets.token_bytes(16)
            password_hash = derive(entry.password, salt)
            db.execute("BEGIN IMMEDIATE")
            current(db, request)
            uid = user["id"]
            db.execute("UPDATE users SET salt=?, digest=? WHERE id=?", (salt, password_hash, uid))
            db.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
            signin(db, request, response, uid)
        return {}

    @app.post("/api/delete")
    def delete(request: Request, response: Response, entry: Confirm = Depends(body(Confirm))):
        with database(path) as db:
            user = current(db, request)
            throttle.check(request, "sensitive")
            if not verify(user, entry.password):
                raise HTTPException(403, "密码不正确。")
            db.execute("BEGIN IMMEDIATE")
            current(db, request)
            db.execute("DELETE FROM users WHERE id=?", (user["id"],))
            signout(db, request, response)
        return {}

    @app.get("/api/vault")
    def load(request: Request):
        with database(path) as db:
            db.execute("BEGIN")
            uid = current(db, request)["id"]
            vault = db.execute("SELECT * FROM vaults WHERE user_id=?", (uid,)).fetchone()
            # The payload has already been validated at save time.
            result = '{"version":%d,"data":%s}' % (vault["version"], vault["payload"] or "null")
            return Response(result, media_type="application/json")

    @app.put("/api/vault")
    def save(request: Request, entry: Vault = Depends(body(Vault))):
        validate_dates(entry.data, request.headers.get("X-Huiben-Timezone"))
        if entry.version < 0 or entry.version >= 2**63 - 1:
            raise HTTPException(422, "数据版本无效，请刷新后再试。")
        try:
            payload = json.dumps(entry.data, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        except ValueError:
            raise HTTPException(422, "数据格式无效。") from None
        if len(payload.encode()) > MAX_VAULT_BYTES:
            raise HTTPException(413, "数据超过 16 MB，请减少图片大小或数量。")
        with database(path) as db:
            db.execute("BEGIN IMMEDIATE")
            uid = current(db, request)["id"]
            updated = db.execute(
                "UPDATE vaults SET payload=?,version=version+1 WHERE user_id=? AND version=?",
                (payload, uid, entry.version)
            )
            if not updated.rowcount:
                raise HTTPException(409, "数据已在其他页面更新，请刷新后重试。")
            return {"version": entry.version + 1}

    app.mount("/", StaticFiles(directory=STATIC, html=True), name="static")
    return app


app = create_app()

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=PORT, proxy_headers=bool(os.getenv("HUIBEN_ORIGIN")),
                forwarded_allow_ips="127.0.0.1")

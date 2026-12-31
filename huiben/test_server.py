"""Run python3 -m unittest -v test_server in huiben; never touches real accounts."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest

from fastapi.testclient import TestClient

if __package__:
    from .server import create_app, MAX_VAULT_BYTES
else:
    from server import create_app, MAX_VAULT_BYTES


LOCAL = "http://127.0.0.1:5198"
ACCOUNT = {"username": "小明_1", "password": "testing-1-secret"}
SAMPLE = {"items": [{"name": "手机", "purchase": 2356.12, "id": "a"}]}


class ServerTests(unittest.TestCase):
    def test_revision_and_health(self):
        c = self.client
        health = c.get("/api/health").json()
        self.assertEqual(set(health), {"version", "commit"})
        self.assertEqual(health["version"], "1.4.1")
        self.register()
        self.assertEqual(c.get("/api/me").json()["version"], 0)
        self.assertEqual(c.put("/api/vault", json={"version":0, "data":SAMPLE}).status_code, 200)
        self.assertEqual(c.get("/api/me").json()["version"], 1)

    def test_icon_cache_only(self):
        c = self.client
        self.assertEqual(c.get("/icons/watch.png").headers["cache-control"], "private, max-age=86400")
        for url in ["/", "/app.js", "/icons/missing.png"]:
            self.assertEqual(c.get(url).headers["cache-control"], "no-cache")
        self.register()
        for url in ["/api/me", "/api/vault", "/api/health"]:
            self.assertEqual(c.get(url).headers["cache-control"], "no-store")

    def test_disposal_dates(self):
        from datetime import datetime, timedelta
        from zoneinfo import ZoneInfo
        self.register()
        version = 0
        for zone in ["Asia/Shanghai", "America/New_York", "Pacific/Kiritimati"]:
            today = datetime.now(ZoneInfo(zone)).date()
            def day(n):
                return (today + timedelta(days=n)).isoformat()
            for offset, expense, expected in [(-4,None,422),(1,None,422),(-2,0,422),
                                               (-3,None,200),(-2,-2,200),(0,0,200)]:
                item = dict(id="sample", status="sold", date=day(-3), endDate=day(offset),
                            expenses=[] if expense is None else [{"date":day(expense),"amount":100}])
                response = self.client.put("/api/vault", headers={"X-Huiben-Timezone":zone},
                    json={"version":version,"data":{"items":[item]}})
                self.assertEqual(response.status_code, expected, response.text)
                version += int(expected == 200)
                self.assertEqual(self.client.get("/api/vault").json()["version"], version)

    def setUp(self):
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        self.path = Path(self.stack.enter_context(TemporaryDirectory()))
        self.app = create_app(self.path, port=5198, origin="")
        self.client = self.stack.enter_context(TestClient(self.app, base_url=LOCAL))

    def register(self, client=None, **overrides):
        client = client or self.client
        response = client.post("/api/register", json={**ACCOUNT, **overrides})
        self.assertEqual(response.status_code, 200, response.text)
        return response

    def test_validation_and_request_limits(self):
        c = self.client
        self.assertEqual(c.get("/api/me").json(), {"user": None})
        for change in ({"username": "a"}, {"username": "x%20"}, {"username": "x" * 33},
                       {"password": "short"}, {"password": "X" * 129}, {"email": "ignored"}):
            with self.subTest(change=change):
                result = c.post("/api/register", json={**ACCOUNT, **change})
                self.assertEqual(result.status_code, 422)
                self.assertIn("error", result.json())
                self.assertNotIn(ACCOUNT["password"], result.text)
        self.assertEqual(c.post("/api/register", content="{}").status_code, 415)
        self.assertEqual(c.get("/api/me", headers={"Host": "bad.test"}).status_code, 403)
        for headers in ({"Origin": "https://bad.test"}, {"Sec-Fetch-Site": "cross-site"}):
            self.assertEqual(c.post("/api/register", json=ACCOUNT, headers=headers).status_code, 403)
        self.assertEqual(c.post("/api/register", json={**ACCOUNT, "password": "x" * 9000}).status_code, 413)
        self.assertEqual(c.put("/api/vault", json={"version": 0, "data": {"image": "x" * MAX_VAULT_BYTES}}).status_code, 413)
        self.assertEqual(c.get("/server.py").status_code, 404)
        self.assertEqual(c.get("/huiben.sqlite3").status_code, 404)
        self.assertEqual(c.get("/api/vault").status_code, 401)
        self.assertEqual(c.put("/api/vault", json={"version": 0, "data": {}}).status_code, 401)

    def test_isolation_and_persistence(self):
        c = self.client
        signup = self.register()
        self.assertEqual(signup.json(), {"user": {"name": ACCOUNT["username"], "username": ACCOUNT["username"]}})
        self.assertIn("HttpOnly", signup.headers["set-cookie"])
        self.assertIn("SameSite=strict", signup.headers["set-cookie"])
        self.assertEqual(c.get("/api/vault").json(), {"version": 0, "data": None})
        self.assertEqual(c.get("/api/vault").headers["cache-control"], "no-store")
        self.assertEqual(c.put("/api/vault", json={"version": 0, "data": SAMPLE}).json(), {"version": 1})
        self.assertEqual(c.post("/api/logout", json={}).json(), {})
        self.assertEqual(c.get("/api/vault").status_code, 401)
        self.register(username="User-X.1")
        self.assertEqual(c.post("/api/register", json={**ACCOUNT, "username": "USER-x.1"}).status_code, 409)
        self.assertEqual(c.get("/api/vault").json()["data"], None)
        stale = {"X-Huiben-User": "%E5%B0%8F%E6%98%8E_1"}
        self.assertEqual(c.put("/api/vault", headers=stale, json={"version": 0, "data": SAMPLE}).status_code, 401)
        self.assertEqual(c.get("/api/vault").json()["data"], None)
        with TestClient(create_app(self.path, port=5198, origin=""), base_url=LOCAL) as restarted:
            self.assertEqual(restarted.post("/api/login", json=ACCOUNT).status_code, 200)
            self.assertEqual(restarted.get("/api/vault", headers=stale).json(), {"version": 1, "data": SAMPLE})
            bad = {**ACCOUNT, "password": "abcdefg123"}
            self.assertEqual(restarted.post("/api/login", json=bad).status_code, 401)
        self.assertEqual(c.get("/api/vault").json()["data"], None)
        self.assertEqual(c.post("/api/login", json={**ACCOUNT, "username": "user-x.1"}).json()["user"]["name"], "User-X.1")

    def test_concurrent_writers(self):
        self.register()
        with TestClient(self.app, base_url=LOCAL) as device:
            device.post("/api/login", json=ACCOUNT).raise_for_status()
            with ThreadPoolExecutor(2) as pool:
                results = [pool.submit(client.put, "/api/vault", json={"version": 0, "data": {"v": i}})
                           for i, client in enumerate([self.client, device])]
                statuses = [r.result().status_code for r in results]
            self.assertEqual(sorted(statuses), [200, 409])
            self.assertEqual(device.get("/api/vault").json(), {"version": 1, "data": {"v": statuses.index(200)}})

    def test_password_change_and_deletion(self):
        c = self.client
        self.register()
        self.assertEqual(c.post("/api/profile", json={"name": "  "}).status_code, 422)
        self.assertEqual(c.post("/api/profile", json={"name": "昵称"}).json()["user"]["name"], "昵称")
        new_password = "second-password!"
        with TestClient(self.app, base_url=LOCAL) as device:
            device.post("/api/login", json=ACCOUNT).raise_for_status()
            self.assertEqual(device.get("/api/me").json()["user"]["name"], "昵称")
            self.assertEqual(c.post("/api/password", json={"oldPassword": "123456789", "password": new_password}).status_code, 403)
            c.post("/api/password", json={"oldPassword": ACCOUNT["password"], "password": new_password}).raise_for_status()
            self.assertEqual(device.get("/api/me").json(), {"user": None})
            self.assertEqual(device.post("/api/login", json=ACCOUNT).status_code, 401)
            device.post("/api/login", json={**ACCOUNT, "password": new_password}).raise_for_status()
            c.put("/api/vault", json={"version": 0, "data": SAMPLE}).raise_for_status()
            self.assertEqual(c.post("/api/delete", json={"password": ACCOUNT["password"]}).status_code, 403)
            c.post("/api/delete", json={"password": new_password}).raise_for_status()
            self.assertEqual(c.get("/api/me").json(), {"user": None})
            self.assertEqual(device.get("/api/vault").status_code, 401)
            with sqlite3.connect(self.path / "huiben.sqlite3") as db:
                for table in ["users", "sessions", "vaults"]:
                    self.assertEqual(db.execute(f"SELECT count(*) FROM {table}").fetchone()[0], 0)

    def test_session_expiry_and_throttling(self):
        c = self.client
        self.register()
        with sqlite3.connect(self.path / "huiben.sqlite3") as db:
            db.execute("UPDATE sessions SET expires=0")
        self.assertEqual(c.get("/api/me").json(), {"user": None})
        for _ in range(25):
            self.assertEqual(c.post("/api/login", json={**ACCOUNT, "password": "x"}).status_code, 422)
        self.assertEqual(c.post("/api/login", json=ACCOUNT).status_code, 429)

    def test_https_mode(self):
        origin = "https://shiii.cn"
        with TestClient(create_app(self.path, origin=origin), base_url=origin) as c:
            self.assertEqual(c.get("/api/me", headers={"host": "localhost:5198"}).status_code, 403)
            c.headers["Origin"] = origin
            cookie = self.register(c).headers["set-cookie"]
            self.assertIn("__Host-huiben", cookie)
            self.assertIn("Secure", cookie)
            self.assertEqual(c.get("/api/vault").status_code, 200)
            c.post("/api/logout", json={}).raise_for_status()
            self.assertEqual(c.get("/api/me").json()["user"], None)


if __name__ == "__main__":
    unittest.main()

#!/usr/bin/python3.11 -I
"""Locally installed publisher. Never run repository scripts as root."""
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import time
from urllib.request import Request, urlopen

BASE = Path('/opt/shiii-asset')
STATE = Path('/var/lib/shiii-publish')
DB = Path('/var/lib/shiii-asset/huiben.sqlite3')
UNIT = Path('/etc/systemd/system/shiii-asset.service')
DROP = UNIT.with_name(UNIT.name + '.d') / 'release.conf'
REPO = 'https://github.com/KeanouShi/shiii-website.git'
V1 = '9ee728a1b241c01d738ed744b09364b23e6c4646'
SERVICE = 'shiii-asset'


def run(*args):
    return subprocess.check_output(args, timeout=100).decode().strip()


def git(*args):
    return run('git', '--git-dir=' + str(STATE/'repo'), '-c', 'http.version=HTTP/1.1', *args)


def fetch():
    if not (STATE/'repo/HEAD').exists():
        run('git', 'init', '--bare', STATE/'repo')
    git('fetch', '--no-tags', '--prune', REPO,
        'refs/heads/deploy/production:refs/heads/production',
        'refs/heads/main:refs/heads/main', 'refs/tags/v*:refs/tags/v*')
    sha = git('rev-parse', 'refs/heads/production^{commit}')
    git('merge-base', '--is-ancestor', sha, 'refs/heads/main')
    return sha


def verify(sha, old):
    git('merge-base', '--is-ancestor', old, sha)
    v = json.loads(git('show', sha+':huiben/package.json'))['version']
    if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', v):
        raise ValueError('Invalid version')
    if git('rev-parse', 'refs/tags/v'+v+'^{commit}') != sha:
        raise ValueError('Tag mismatch')
    if git('rev-parse', sha+':huiben/requirements.txt') != git('rev-parse', V1+':huiben/requirements.txt'):
        raise ValueError('Dependency change requires manual review')
    return v


def stage(sha, version):
    dest = BASE/'releases'/sha
    dest.parent.mkdir(mode=0o755, exist_ok=True)
    dest.parent.chmod(0o755)
    if dest.exists():
        if (dest/'version').read_text() != version:
            raise ValueError('Release conflict')
        return
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        path = Path(tmp)
        for line in git('ls-tree','-r',sha+':huiben','server.py','static').splitlines():
            meta, name = line.split('\t', 1)
            if not re.fullmatch(r'100(644|755) blob [a-f0-9]{40}',meta) or not re.fullmatch(
                    r'server\.py|static/(?:[\w-]+/)*[\w.-]+\.(?:html|css|js|png|svg|webp)', name):
                raise ValueError('Unexpected release file')
            target = path/name
            target.parent.mkdir(parents=True,exist_ok=True)
            with target.open('xb') as out:
                subprocess.run(['git','--git-dir='+str(STATE/'repo'),'cat-file','blob',meta.split()[-1]],
                               stdout=out,check=True)
            target.chmod(0o644)
        for child in (path/'static').rglob('*'):
            if child.is_dir():
                child.chmod(0o755)
        (path/'static').chmod(0o755)
        shutil.copytree(BASE/'venv',path/'venv',symlinks=True)
        (path/'version').write_text(version)
        path.chmod(0o755)
        path.rename(dest)


def backup():
    if not DB.is_file() or DB.is_symlink():
        raise ValueError('Expected existing database')
    file = STATE/f'{time.time_ns()}.sqlite3'
    # Keep WAL sidecars under the application's uid. Only the parent opens the backup file.
    code = """import sqlite3,sys,tempfile,shutil
with tempfile.TemporaryDirectory() as directory:
    name=directory+'/backup'
    s=sqlite3.connect(sys.argv[1],uri=True)
    d=sqlite3.connect(name)
    s.backup(d)
    d.close()
    with open(name,'rb') as f:
        shutil.copyfileobj(f,sys.stdout.buffer)"""
    with file.open('xb') as out:
        subprocess.run(['runuser','-u',SERVICE,'--','/usr/bin/python3.11','-I','-c',code,
                        DB.as_uri()+'?mode=ro'],stdout=out,check=True,timeout=90)
    with sqlite3.connect(file) as db:
        if db.execute('PRAGMA quick_check').fetchone()!=('ok',):
            raise ValueError('Backup invalid')
        db.execute('SELECT version FROM vaults LIMIT 0')


def activate(sha):
    if sha == V1:
        DROP.unlink(missing_ok=True)
    else:
        path = BASE/'releases'/sha
        DROP.parent.mkdir(exist_ok=True)
        tmp = DROP.with_suffix('.tmp')
        tmp.write_text(f'[Service]\nWorkingDirectory={path}\nEnvironment=HUIBEN_COMMIT={sha}\n'
                       f'ExecStart=\nExecStart={path}/venv/bin/python {path}/server.py\n')
        tmp.replace(DROP)
    run('systemctl','daemon-reload')
    run('systemctl','restart',SERVICE)


def get(endpoint):
    req = Request('http://127.0.0.1:5198/api/'+endpoint,headers={'Host':'asset.shiii.cn'})
    with urlopen(req, timeout=2) as response:
        return json.load(response)


def healthy(sha):
    for _ in range(12):
        try:
            if get('me') == {'user':None}:
                if sha == V1:
                    return not DROP.exists()
                version = (BASE/'releases'/sha/'version').read_text()
                if get('health') == {'version':version,'commit':sha}:
                    return True
        except (OSError,ValueError):
            pass
        time.sleep(1)
    return False


def save(state):
    tmp = STATE/'state.tmp'
    tmp.write_text(json.dumps(state)+'\n')
    tmp.replace(STATE/'state.json')


def publish(rollback=False):
    state = json.loads((STATE/'state.json').read_text())
    old = state['active']
    if state.get('pending'):
        activate(old)
        if not healthy(old):
            raise RuntimeError('Recovery failed')
        del state['pending']
        save(state)
        return
    sha = state['previous'] if rollback else fetch()
    if old == sha or (not rollback and sha in state['failed']):
        return
    if not healthy(old):
        raise RuntimeError('Check active service first')
    if not rollback:
        version = verify(sha, old)
        state['failed'].append(sha)
        save(state)
        stage(sha, version)
    backup()
    state['pending'] = sha
    save(state)
    try:
        activate(sha)
        if not healthy(sha):
            raise RuntimeError('Candidate health failed')
    except Exception:
        activate(old)
        if not healthy(old):
            raise RuntimeError('Recovery failed')
        del state['pending']
        save(state)
        raise
    if rollback:
        state['failed'].append(old)
    state['failed'] = [x for x in state['failed'] if x != sha]
    del state['pending']
    state.update(active=sha, previous=old)
    save(state)


def install():
    if not (STATE/'state.json').exists():
        if DROP.exists() or run('systemctl','show',SERVICE,'-p','WorkingDirectory','--value') != str(BASE/'1.0.0') or not healthy(V1):
            raise RuntimeError('Expected original V1 unit')
        shutil.copy2(UNIT, STATE/'v1.service')
        (STATE/'runtime.lock').write_text(run(BASE/'venv/bin/python','-I','-m','pip','freeze')+'\n')
        save(dict(active=V1,failed=[]))
    UNIT.with_name('shiii-publish.service').write_text("""[Unit]
Description=Check approved asset release
After=network-online.target
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/shiii-publish
TimeoutStartSec=6min
""")
    UNIT.with_name('shiii-publish.timer').write_text("""[Timer]
OnBootSec=5min
OnUnitInactiveSec=5min
[Install]
WantedBy=timers.target
""")
    run('systemctl','daemon-reload')
    run('systemctl','enable','--now','shiii-publish.timer')


if __name__ == '__main__':
    os.umask(0o077)
    STATE.mkdir(mode=0o700,exist_ok=True)
    with (STATE/'lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
        if sys.argv[1:] == ['--install']:
            install()
        elif sys.argv[1:] not in ([],['--rollback']):
            sys.exit('Expected --install, --rollback or no arguments')
        publish(sys.argv[1:] == ['--rollback'])

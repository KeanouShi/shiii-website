import json
import sqlite3
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from ops import publish as pub


class Publisher(unittest.TestCase):
    def setUp(self):
        def use(ctx):
            self.addCleanup(ctx.__exit__,None,None,None)
            return ctx.__enter__()
        self.root = Path(use(TemporaryDirectory()))
        use(patch.object(pub,'STATE',self.root))
        for name in ('fetch','healthy','verify','stage','backup','activate'):
            setattr(self,name,use(patch.object(pub,name)))
        pub.save(dict(active=pub.V1,failed=[]))
        self.fetch.return_value = 'new'
        self.healthy.return_value = True

    def state(self):
        return json.loads((self.root/'state.json').read_text())

    def test_same_and_offline(self):
        self.fetch.return_value = pub.V1
        pub.publish()
        self.fetch.side_effect = OSError
        with self.assertRaises(OSError):
            pub.publish()
        self.activate.assert_not_called()
        self.stage.assert_not_called()

    def test_unhealthy(self):
        self.healthy.side_effect = [True, False, True]
        with self.assertRaises(RuntimeError):
            pub.publish()
        pub.publish()
        self.assertEqual(self.state()['active'],pub.V1)
        self.assertEqual([x.args[0] for x in self.activate.call_args_list],['new',pub.V1])
        self.stage.assert_called_once()
        self.backup.assert_called_once()

    def test_rollback(self):
        pub.publish()
        pub.publish()
        self.activate.assert_called_once_with('new')
        pub.publish(True)
        pub.publish()
        self.assertEqual(self.state()['active'],pub.V1)
        self.assertEqual(self.activate.call_count,2)

    def test_backup_failure(self):
        self.backup.side_effect = OSError
        with self.assertRaises(OSError):
            pub.publish()
        self.activate.assert_not_called()

    def test_backup_includes_committed_wal_records(self):
        # Substitute only the Linux uid switch. Run the real backup in a subprocess.
        source = self.root/'fixture.db'
        call = subprocess.run
        def isolated(command, **kwargs):
            return call([sys.executable, *command[command.index('-I'):]], **kwargs)
        db = sqlite3.connect(source)
        self.addCleanup(db.close)
        db.execute('PRAGMA journal_mode=WAL')
        with patch.object(pub, 'DB', source), patch.object(subprocess, 'run', isolated):
            db.execute('CREATE TABLE vaults(version INTEGER, payload TEXT)')
            db.execute("INSERT INTO vaults VALUES(5, 'fixture')")
            db.commit()
            real_backup()
            snapshot, = self.root.glob('*.sqlite3')
            saved = sqlite3.connect(snapshot)
            self.addCleanup(saved.close)
            self.assertEqual(saved.execute('SELECT * FROM vaults').fetchall(), [(5,'fixture')])

    def test_local_release(self):
        def git(*args):
            return subprocess.check_output(['git',*args],cwd=self.root).decode().strip()
        # Exercise real Git without copying the working tree or accessing the network.
        git('init','-q','-b','main')
        app=self.root/'huiben'
        (app/'static').mkdir(parents=True)
        (app/'server.py').write_text('pass')
        (app/'static/index.html').write_text('ok')
        (app/'requirements.txt').touch()
        (app/'package.json').write_text('{"version":"1.1.0"}')
        git('add','huiben')
        git('-c','user.name=test','-c','user.email=test@example.invalid','commit','-qm','test')
        git('branch','deploy/production')
        sha=git('rev-parse','HEAD')
        (self.root/'venv').mkdir()
        with patch.multiple(pub,REPO=str(self.root),BASE=self.root,V1=sha):
            self.assertEqual(real_fetch(),sha)
            with self.assertRaises(subprocess.CalledProcessError):
                real_verify(sha,sha)
            git('tag','v1.1.0')
            real_fetch()
            real_stage(sha,real_verify(sha,sha))
            self.assertEqual((self.root/'releases'/sha/'static/index.html').read_text(),'ok')


real_fetch,real_verify,real_stage=pub.fetch,pub.verify,pub.stage
real_backup=pub.backup

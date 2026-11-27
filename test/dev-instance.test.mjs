// scripts/dev-instance.sh: the data update approval of the dev instance.
// 2026-11-27: after Timon 0.1.9 → 0.1.10, `start` died on PackagedCliUpdatePendingError, whose
// advice (`timon update apply` / `approve`) targets the main Timon. `start` now stops before the
// daemon with code 75, and `approve` writes the dev instance's own update-approval.json.
// Everything runs against a fake packaged runtime and a fake HOME: the real ~/.timon is never read.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'dev-instance.sh');
const INSTALLED = '0.1.10';
const skip = process.platform === 'win32' && 'POSIX shell script';

let root, home, app, cliLog;

before(() => {
  if (skip) return;
  root = mkdtempSync(join(tmpdir(), 'mission-tags-dev-'));
  home = join(root, 'home');
  mkdirSync(join(home, '.timon'), { recursive: true });
  // <app>/Contents/cli/timon → <app>/Contents/Resources/{node/node,orchestrator}, like the package.
  app = join(root, 'Timon.app', 'Contents');
  cliLog = join(root, 'timon-cli-calls');
  mkdirSync(join(app, 'cli'), { recursive: true });
  writeFileSync(join(app, 'cli', 'timon'), `#!/bin/sh\necho "$*" >> "${cliLog}"\nexit 99\n`);
  chmodSync(join(app, 'cli', 'timon'), 0o755);
  mkdirSync(join(app, 'Resources', 'node'), { recursive: true });
  symlinkSync(process.execPath, join(app, 'Resources', 'node', 'node'));
  const orch = join(app, 'Resources', 'orchestrator');
  mkdirSync(join(orch, 'dist'), { recursive: true });
  writeFileSync(join(orch, 'package.json'), JSON.stringify({ name: 'orchestrator', version: INSTALLED }));
  // The fake daemon records that it started, and in which home, then exits.
  writeFileSync(join(orch, 'dist', 'index.js'),
    'require("node:fs").writeFileSync(require("node:path").join(process.env.TIMON_HOME, "daemon-started"), process.env.TIMON_HOME);\n');
});

after(() => { if (root) rmSync(root, { recursive: true, force: true }); });

function devHome(name, { dataVersion = '0.1.0', db = true } = {}) {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'timon.config.json'), '{}\n');
  if (dataVersion !== null) writeFileSync(join(dir, 'data-version'), `${dataVersion}\n`);
  if (db) writeFileSync(join(dir, 'timon.db'), '');
  return dir;
}

function run(cmd, dir) {
  const r = spawnSync('sh', [SCRIPT, cmd], {
    encoding: 'utf8',
    env: { HOME: home, PATH: `${join(app, 'cli')}:/usr/bin:/bin`, MISSION_TAGS_DEV_HOME: dir },
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

const approval = (dir) => join(dir, 'update-approval.json');

test('start stops with 75 before the daemon when the update is not approved, and writes nothing', { skip }, () => {
  const dir = devHome('pending');
  const files = readdirSync(dir).sort();
  const r = run('start', dir);
  assert.equal(r.status, 75, r.err);
  assert.match(r.err, /Timon 0\.1\.10 is installed/);
  assert.match(r.err, /last used by Timon 0\.1\.0/);
  assert.match(r.err, /backups\/pre-0\.1\.10\//);
  assert.match(r.err, /sh .*dev-instance\.sh approve/);
  assert.deepEqual(readdirSync(dir).sort(), files);
  assert.equal(existsSync(cliLog), false, 'the timon CLI is never called');
});

test('approve shows both versions and writes the approval; start then runs the daemon', { skip }, () => {
  const dir = devHome('approve');
  const t0 = Date.now();
  const r = run('approve', dir);
  assert.equal(r.status, 0, r.err);
  assert.match(r.out, /installed Timon: +0\.1\.10/);
  assert.match(r.out, /dev data version: 0\.1\.0/);
  const written = JSON.parse(readFileSync(approval(dir), 'utf8'));
  assert.equal(written.version, INSTALLED);
  assert.ok(written.approvedAt >= t0 && written.approvedAt <= Date.now());
  assert.deepEqual(Object.keys(written).sort(), ['approvedAt', 'version']);

  const again = run('approve', dir);
  assert.equal(again.status, 0);
  assert.match(again.out, /already approved/);
  assert.equal(JSON.parse(readFileSync(approval(dir), 'utf8')).approvedAt, written.approvedAt);

  const s = run('start', dir);
  assert.equal(s.status, 0, s.err);
  assert.equal(readFileSync(join(dir, 'daemon-started'), 'utf8'), dir);
  assert.equal(existsSync(cliLog), false, 'the timon CLI is never called');
});

test('an approval for another version does not count', { skip }, () => {
  const dir = devHome('stale');
  writeFileSync(approval(dir), JSON.stringify({ version: '0.1.9', approvedAt: 1 }));
  assert.equal(run('start', dir).status, 75);
});

test('approve writes nothing when the installed Timon is not newer', { skip }, () => {
  for (const [name, version] of [['same', INSTALLED], ['newer-data', '0.2.0']]) {
    const dir = devHome(name, { dataVersion: version });
    const r = run('approve', dir);
    assert.equal(r.status, 0, r.err);
    assert.match(r.out, /nothing to approve/);
    assert.equal(existsSync(approval(dir)), false);
    assert.equal(run('start', dir).status, 0, `${name}: start needs no approval`);
  }
});

test('no timon.db: nothing to approve, start goes on', { skip }, () => {
  const dir = devHome('fresh', { db: false, dataVersion: null });
  const r = run('approve', dir);
  assert.equal(r.status, 0);
  assert.match(r.out, /nothing to approve/);
  assert.equal(existsSync(approval(dir)), false);
  assert.equal(run('start', dir).status, 0);
});

test('a timon.db without data-version is an earlier Timon: start stops, approve approves', { skip }, () => {
  const dir = devHome('legacy', { dataVersion: null });
  const s = run('start', dir);
  assert.equal(s.status, 75);
  assert.match(s.err, /an earlier Timon/);
  assert.equal(run('approve', dir).status, 0);
  assert.equal(JSON.parse(readFileSync(approval(dir), 'utf8')).version, INSTALLED);
});

test('the main Timon home is refused, also through a link or "..", before anything is written', { skip }, () => {
  const main = join(home, '.timon');
  writeFileSync(join(main, 'timon.db'), '');
  writeFileSync(join(main, 'data-version'), '0.1.0\n');
  writeFileSync(join(main, 'timon.config.json'), '{}\n');
  const link = join(root, 'link-to-main');
  symlinkSync(main, link);
  for (const dir of [main, `${main}/`, join(main, 'sub'), link, join(link, 'sub'), `${root}/x/../home/.timon`]) {
    for (const cmd of ['approve', 'start', 'init']) {
      const r = run(cmd, dir);
      assert.equal(r.status, 64, `${cmd} ${dir}: ${r.err}`);
      assert.match(r.err, /refused/);
    }
  }
  assert.equal(existsSync(join(main, 'update-approval.json')), false);
  assert.equal(existsSync(join(main, 'daemon-started')), false);
  assert.equal(existsSync(join(main, 'sub')), false);
  assert.equal(existsSync(join(root, 'x')), false);
  assert.equal(existsSync(cliLog), false);
});

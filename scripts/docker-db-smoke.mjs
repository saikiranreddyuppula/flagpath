// Usage: node scripts/docker-db-smoke.mjs LOCAL_IMAGE postgres|mysql
// Requires the official database image locally. Never publishes a port.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const [image, kind] = process.argv.slice(2);
if (!image || image.startsWith('-') || !['postgres', 'mysql'].includes(kind))
  throw Error('Usage: node scripts/docker-db-smoke.mjs IMAGE postgres|mysql');
const pg = kind === 'postgres';
const key = 'fpdb-' + kind + '-' + randomBytes(6).toString('hex');
const label = 'flagpath.test=' + key;
const secret = () => randomBytes(20).toString('hex');
const pass = secret(),
  root = secret(),
  rotated = secret() + 'aB1!';
const expected = readdirSync(new URL('../backend/migrations/' + kind + '/', import.meta.url)).filter(
  (name) => name.endsWith('.sql'),
).length;
const secrets = [pass, root, rotated];
const sanitize = (s) =>
  secrets
    .filter(Boolean)
    .reduce((out, s) => out.replaceAll(s, '[filtered]'), s)
    .replace(/(postgres|mysql):\/\/[^\s]+/g, '[database]')
    .replace(/\b[A-Za-z0-9_.-]{55,}/g, '[filtered]');
function docker(args, env = {}, input, check = true) {
  const r = spawnSync('docker', args, {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 30000,
    input,
  });
  if (r.status !== 0 && check)
    throw Error(
      'docker ' +
        args[0] +
        ' failed: ' +
        sanitize(r.stderr || r.error?.code || 'no output').slice(0, 350),
    );
  return r.status === 0 ? r.stdout.trim() : null;
}
function info(s) {
  console.log(kind, s);
}
let net, db, app, volume, token;
function query(sql, check = true) {
  return docker(
    [
      'exec',
      db,
      ...(pg
        ? ['psql', '-U', 'flagpath', '-d', 'flagpath', '-Atc', sql]
        : [
            'sh',
            '-c',
            'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql -uflagpath --protocol=TCP -h127.0.0.1 -N -B flagpath -e "$1"',
            'sh',
            sql,
          ]),
    ],
    {},
    undefined,
    check,
  );
}
function validate(ok, what) {
  if (!ok) throw Error(what);
}
async function ready(fn, desc, seconds) {
  const deadline = Date.now() + seconds * 1000;
  do {
    if (fn()) return;
    await sleep(800);
  } while (Date.now() < deadline);
  throw Error('timeout: ' + desc);
}
async function boot() {
  const env = {
    DATABASE_URL: kind + '://flagpath:' + pass + '@store:' + (pg ? 5432 : 3306) + '/flagpath',
  };
  app = docker(
    [
      'run',
      '-d',
      '--pull=never',
      '--label',
      label,
      '--network',
      net,
      '--read-only',
      '--tmpfs',
      '/tmp',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges=true',
      '--mount',
      'type=volume,source=' + volume + ',target=/data',
      '-e',
      'DATABASE_URL',
      '--health-interval=2s',
      '--health-start-period=15s',
      image,
    ],
    env,
  );
  await ready(
    () => {
      const status = docker(['inspect', '-f', '{{.State.Running}} {{.State.Health.Status}}', app]);
      validate(status.startsWith('true'), 'startup failed');
      return status === 'true healthy';
    },
    'health',
    45,
  );
  validate(
    query('SELECT COUNT(*) FROM _sqlx_migrations WHERE success') === String(expected),
    'migration count',
  );
  info('healthy with ' + expected + ' migrations');
}
function api(path, body) {
  // Generated credentials stay in this process and the isolated test container.
  const args = [
    'exec',
    '-i',
    app,
    'curl',
    '-sS',
    '--max-time',
    '6',
    '--noproxy',
    '*',
    '-K',
    '-',
    '-w',
    '\n%{http_code}',
    'http://127.0.0.1:8080/api/v1/' + path,
  ];
  let cfg = 'header = "Content-Type: application/json"\n';
  if (token) cfg += 'header = "Authorization: Bearer ' + token + '"\n';
  if (body) cfg += 'data = ' + JSON.stringify(JSON.stringify(body)) + '\n';
  const response = docker(args, {}, cfg);
  const status = response.slice(-3);
  validate(status[0] === '2', path + ' returned HTTP ' + status);
  try {
    return JSON.parse(response.slice(0, -3).trim() || '{}');
  } catch {
    throw Error('invalid response to ' + path);
  }
}
function login(password) {
  token = null;
  token = api('auth/login', { email: 'admin@flagpath.local', password }).token;
  validate(token, 'login');
  secrets.push(token);
}
function stop() {
  docker(['stop', '-t', '12', app]);
  validate(docker(['inspect', '-f', '{{.State.ExitCode}}', app]) === '0', 'graceful stop');
  docker(['rm', '-v', app]);
  app = null;
}
try {
  net = docker(['network', 'create', '--internal', '--label', label, key]);
  volume = docker(['volume', 'create', '--label', label]);
  const env = pg
    ? { POSTGRES_PASSWORD: pass, POSTGRES_USER: 'flagpath', POSTGRES_DB: 'flagpath' }
    : {
        MYSQL_ROOT_PASSWORD: root,
        MYSQL_USER: 'flagpath',
        MYSQL_PASSWORD: pass,
        MYSQL_DATABASE: 'flagpath',
      };
  db = docker(
    [
      'run',
      '-d',
      '--pull=never',
      '--label',
      label,
      '--network',
      net,
      '--network-alias',
      'store',
      ...Object.keys(env).flatMap((k) => ['-e', k]),
      pg ? 'postgres:16-alpine' : 'mysql:8.4',
    ],
    env,
  );
  await ready(
    () =>
      pg
        ? docker(
            ['exec', db, 'pg_isready', '-h', '127.0.0.1', '-U', 'flagpath', '-d', 'flagpath'],
            {},
            undefined,
            false,
          )
        : query('SELECT 1', false) === '1',
    'database',
    80,
  );
  info(
    'running ' +
      query('SELECT VERSION()')
        .split(' ')
        .slice(0, pg ? 2 : 1)
        .join(' '),
  );
  await boot();
  const initial = docker(['exec', app, 'cat', '/data/bootstrap-password']);
  secrets.push(initial);
  login(initial);
  api('auth/change-password', { current: initial, new: rotated });
  docker(['exec', app, 'rm', '/data/bootstrap-password']);
  login(rotated);
  info('first login and password change passed');
  const project = api('projects', { key: 'verify', name: 'Verify' });
  const path = 'projects/' + project.id + '/';
  const prod = api(path + 'environments').items.find((e) => e.key === 'prod');
  const flag = api(path + 'flags', {
    key: 'checkout-v2',
    kind: 'bool',
    name: 'Checkout v2',
    variants: { off: false, on: true },
    default_variant: 'off',
  });
  validate(flag.states.prod.enabled === false, 'initial flag');
  const uri = 'flags/' + flag.id;
  api(uri + '/toggle', { environment_id: prod.id, enabled: true });
  const read = () => {
    const value = api(uri);
    validate(
      value.key === flag.key &&
        value.id === flag.id &&
        value.states.prod.enabled === true &&
        value.states.dev.enabled === false,
      'read after write',
    );
    validate(
      api(path + 'flags?search=checkout').items.some(
        (item) => item.id === flag.id && item.states.prod.enabled === true,
      ),
      'flag search',
    );
    validate(query('SELECT COUNT(*) FROM flags') === '1', 'DB row count');
  };
  read();
  info('project, flag write, toggle and read passed');
  stop();
  await boot();
  docker(['exec', app, 'test', '!', '-e', '/data/bootstrap-password']);
  login(rotated);
  read();
  stop();
  info('PASS: persisted after clean app replacement');
} catch (e) {
  process.exitCode = 1;
  info(sanitize(e.message));
  if (db)
    info(
      'migration rows: ' +
        (query('SELECT COUNT(*) FROM _sqlx_migrations WHERE success', false) ?? 'not available'),
    );
} finally {
  for (const c of [app, db]) if (c) docker(['rm', '-fv', c], {}, undefined, false);
  if (volume) docker(['volume', 'rm', volume], {}, undefined, false);
  if (net) docker(['network', 'rm', net], {}, undefined, false);
  for (const type of [
    ['ps', '-aq'],
    ['volume', 'ls', '-q'],
    ['network', 'ls', '-q'],
  ])
    validate(!docker([...type, '--filter', 'label=' + label]), 'cleanup failed ' + key);
  info('clean teardown');
}

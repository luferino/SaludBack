import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const entry = new URL('src/index.ts', root);
const { scripts } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const toModule = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const mocks = {
  pg: toModule('export default { Pool: class {} };'),
  './config.js': toModule('export default { port: 3000, databaseUrl: "unused" };'),
  './app.js': toModule(`export function createApp() {
    return { listen(port, ...options) {
      if (typeof options.at(-1) !== 'function') throw new Error('Missing listener callback');
      console.log(JSON.stringify([port, ...options.slice(0, -1)]));
      options.at(-1)();
    } };
  }`),
};
const bootstrap = toModule(`
  import { registerHooks } from 'node:module';
  const mocks = ${JSON.stringify(mocks)};
  registerHooks({ resolve(specifier, context, nextResolve) {
    if (context.parentURL !== ${JSON.stringify(entry.href)}) return nextResolve(specifier, context);
    if (!Object.hasOwn(mocks, specifier)) throw new Error('Unexpected startup import: ' + specifier);
    return { shortCircuit: true, url: mocks[specifier] };
  } });
`);

function assertStartup(script, envFile, expectedListenArguments) {
  const [runner, env, target, ...args] = script.split(/\s+/);
  assert.deepEqual([runner, env, target], ['tsx', `--env-file=${envFile}`, 'src/index.ts']);
  // Exercise the actual entrypoint and its CLI arguments, not a real listener or database.
  const result = spawnSync(process.execPath, ['--import', bootstrap, fileURLToPath(entry), ...args], {
    cwd: fileURLToPath(root),
    encoding: 'utf8',
    env: { NODE_NO_WARNINGS: '1', ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }) },
    timeout: 5_000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout, `${JSON.stringify(expectedListenArguments)}\nServer is running on port 3000\n`);
}

test('QA startup passes the IPv4 loopback host to the HTTP listener', () => {
  assertStartup(scripts.qa, '.env.qa', [3000, '127.0.0.1']);
});

test('ordinary startup calls the HTTP listener without a host override', () => {
  assertStartup(scripts.dev, '.env', [3000]);
});

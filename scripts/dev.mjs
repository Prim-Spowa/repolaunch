// Mode développement : serveur Angular (rechargement à chaud) + Electron pointant dessus.
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { assertNodeVersion, npmInUi } from './npm-ui.mjs';

const DEV_URL = 'http://localhost:4200';
const isWin = process.platform === 'win32';
const run = (cmd, args, env = {}) =>
  spawn(cmd, args, { stdio: 'inherit', shell: isWin, env: { ...process.env, ...env } });

function waitForServer(url, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = request(url, { method: 'HEAD' }, () => resolve());
      req.on('error', () => (Date.now() > deadline ? reject(new Error('Serveur Angular injoignable')) : setTimeout(attempt, 500)));
      req.end();
    };
    attempt();
  });
}

assertNodeVersion();
const ui = npmInUi(['start', '--', '--port', '4200']);
const buildMain = run('node', ['scripts/build-electron.mjs']);
await new Promise((r) => buildMain.on('exit', r));
await waitForServer(DEV_URL);
const electron = run(isWin ? 'npx.cmd' : 'npx', ['electron', '.'], { REPOLAUNCH_DEV_URL: DEV_URL });
electron.on('exit', () => {
  ui.kill();
  process.exit(0);
});

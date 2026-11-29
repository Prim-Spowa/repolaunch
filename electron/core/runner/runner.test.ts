import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { LogLine } from '../../../shared/types';
import { LineSplitter, LogBuffer, detectLocalUrl, detectPortConflict, stripAnsi } from './logs';
import { ProcessManager, type ExitEvent } from './processManager';

const node = JSON.stringify(process.execPath);
const opts = { cwd: process.cwd(), env: process.env };

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  // Sous Linux, un processus tué mais pas encore « récolté » (zombie) répond encore au signal 0.
  try {
    return !/\) Z /.test(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  } catch {
    return true;
  }
}

function waitFor<T>(pm: ProcessManager, event: string, pred: (e: T) => boolean): Promise<T> {
  return new Promise((resolve) => {
    const h = (e: T) => {
      if (pred(e)) {
        pm.off(event, h);
        resolve(e);
      }
    };
    pm.on(event, h);
  });
}

describe('logs', () => {
  it('retire les codes ANSI', () => {
    expect(stripAnsi('\u001b[32m✓ ready\u001b[0m')).toBe('✓ ready');
  });

  it('découpe les lignes entre morceaux, y compris \\r', () => {
    const lines: string[] = [];
    const s = new LineSplitter((l) => lines.push(l));
    s.push('ab');
    s.push('c\nde\r\nf\rg');
    s.flush();
    expect(lines).toEqual(['abc', 'de', 'f', 'g']);
  });

  it('borne le tampon', () => {
    const b = new LogBuffer(3);
    for (let i = 0; i < 5; i++) b.push({ projectId: 'p', channel: 'c', stream: 'stdout', text: String(i) });
    expect(b.lines().map((l) => l.text)).toEqual(['2', '3', '4']);
  });

  it.each([
    ['  ▲ Next.js 15 - Local:        http://localhost:3000', 'http://localhost:3000'],
    ['┃ Local    \u001b[36mhttp://localhost:4321/\u001b[0m', 'http://localhost:4321/'],
    ['Server running at http://0.0.0.0:8080.', 'http://localhost:8080'],
    ['VITE ready → http://127.0.0.1:5173/app', 'http://127.0.0.1:5173/app'],
    ['voir https://github.com/x', null],
  ])('détecte l’URL locale dans %j', (line, url) => {
    expect(detectLocalUrl(line)).toBe(url);
  });

  it('reconnaît un conflit de port', () => {
    expect(detectPortConflict('Error: listen EADDRINUSE: address already in use :::3000')).toContain('3000');
    expect(detectPortConflict('Port 4321 is already in use')).toContain('4321');
    expect(detectPortConflict('ready')).toBeNull();
  });
});

describe('ProcessManager', () => {
  it('exécute une étape jusqu’au bout et en garde les journaux', async () => {
    const pm = new ProcessManager();
    const code = await pm.runStep('p1', 'préparation', `${node} -e "console.log('salut'); console.error('oups'); process.exit(3)"`, opts);
    expect(code).toBe(3);
    const lines = pm.getLogs('p1')['préparation']!;
    expect(lines.map((l) => [l.stream, l.text])).toEqual(
      expect.arrayContaining([
        ['stdout', 'salut'],
        ['stderr', 'oups'],
      ]),
    );
    expect(pm.isRunning('p1')).toBe(false);
  });

  it('Stop tue le service ET ses sous-processus (US-18)', async () => {
    const pm = new ProcessManager();
    const script = `const c=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});console.log('CHILD '+c.pid);setInterval(()=>{},1000)`;
    const childLine = waitFor<LogLine>(pm, 'line', (l) => l.text.startsWith('CHILD '));
    pm.startService('p2', 'dev', `${node} -e ${JSON.stringify(script)}`, opts);
    const grandChild = Number((await childLine).text.split(' ')[1]);
    expect(isAlive(grandChild)).toBe(true);
    expect(pm.isRunning('p2')).toBe(true);
    const exit = waitFor<ExitEvent>(pm, 'exit', (e) => e.projectId === 'p2');
    await pm.stop('p2');
    expect((await exit).stopped).toBe(true);
    await new Promise((r) => setTimeout(r, 200));
    expect(isAlive(grandChild)).toBe(false);
    expect(pm.isRunning('p2')).toBe(false);
  });

  it('fait tourner deux projets en parallèle, chacun avec ses journaux (US-19)', async () => {
    const pm = new ProcessManager();
    const keep = (msg: string) => `${node} -e "console.log('${msg}'); setInterval(()=>{},1000)"`;
    const a = waitFor<LogLine>(pm, 'line', (l) => l.text === 'A');
    const b = waitFor<LogLine>(pm, 'line', (l) => l.text === 'B');
    pm.startService('a', 'dev', keep('A'), opts);
    pm.startService('b', 'dev', keep('B'), opts);
    await Promise.all([a, b]);
    expect(pm.isRunning('a') && pm.isRunning('b')).toBe(true);
    await pm.stop('a');
    expect(pm.isRunning('a')).toBe(false);
    expect(pm.isRunning('b')).toBe(true);
    expect(pm.getLogs('a')['dev']!.some((l) => l.text === 'A')).toBe(true);
    expect(pm.getLogs('a')['dev']!.some((l) => l.text === 'B')).toBe(false);
    await pm.stopAll();
    expect(pm.isRunning('b')).toBe(false);
  });

  it('signale une commande introuvable', async () => {
    const pm = new ProcessManager();
    const code = await pm.runStep('p3', 'x', 'commande-qui-n-existe-pas-rl', opts);
    expect(code).not.toBe(0);
  });

  it('efface les journaux d’une console', async () => {
    const pm = new ProcessManager();
    pm.system('p4', 'dev', 'x');
    pm.clearLogs('p4', 'dev');
    expect(pm.getLogs('p4')['dev']).toEqual([]);
  });
});

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRemoteWithCommit, fakeTokens, git, tempDir } from '../../../test/helpers';
import { NodeCommandExecutor } from '../exec';
import { GitRunner, sameRepoUrl } from './gitRunner';
import { Redactor } from './redact';

const exec = new NodeCommandExecutor();

async function readAllConfig(dir: string): Promise<string> {
  return readFile(join(dir, '.git', 'config'), 'utf8');
}

describe('GitRunner', () => {
  it('renvoie la version de git', async () => {
    expect(await new GitRunner(exec, null).version()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('clone un dépôt sans écrire le jeton ni l’en-tête dans .git/config', async () => {
    const { remote, root } = await createRemoteWithCommit();
    const tokens = fakeTokens();
    const dest = join(root, 'clone');
    await new GitRunner(exec, tokens).clone(remote, dest);
    expect(await readdir(dest)).toContain('README.md');
    const config = await readAllConfig(dest);
    expect(config).not.toContain(tokens.token);
    expect(config).not.toContain('extraheader');
    expect(config).not.toContain(Buffer.from(`x-access-token:${tokens.token}`).toString('base64'));
  });

  it('ne refait rien si le dépôt est déjà cloné au même endroit', async () => {
    const { remote, root } = await createRemoteWithCommit();
    const dest = join(root, 'clone');
    const runner = new GitRunner(exec, fakeTokens());
    await runner.clone(remote, dest);
    await expect(runner.clone(remote, dest)).resolves.toBeUndefined();
  });

  it('refuse un dossier non vide qui n’est pas un clone', async () => {
    const root = await tempDir();
    const dest = join(root, 'x');
    await mkdir(dest);
    await writeFile(join(dest, 'f.txt'), 'x');
    await expect(new GitRunner(exec, null).clone('https://github.com/a/b.git', dest)).rejects.toMatchObject({ code: 'CLONE_CONFLICT' });
  });

  it('refuse un dossier qui contient un autre dépôt', async () => {
    const a = await createRemoteWithCommit();
    const b = await createRemoteWithCommit();
    const dest = join(a.root, 'clone');
    const runner = new GitRunner(exec, null);
    await runner.clone(a.remote, dest);
    await expect(runner.clone(b.remote, dest)).rejects.toMatchObject({ code: 'CLONE_CONFLICT' });
  });

  it('refuse une URL de clone contenant des identifiants', async () => {
    await expect(new GitRunner(exec, null).clone('https://user:pass@github.com/a/b.git', '/tmp/nope')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('transmet le jeton uniquement via un en-tête HTTP éphémère', async () => {
    const received: (string | undefined)[] = [];
    const server = createServer((req, res) => {
      received.push(req.headers.authorization);
      res.statusCode = 404;
      res.end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    const tokens = fakeTokens();
    const runner = new GitRunner(exec, tokens, { authUrlPrefix: `http://127.0.0.1:${port}/` });
    try {
      const err = await runner.run(['ls-remote', `http://127.0.0.1:${port}/a/b.git`], undefined, { auth: true }).catch((e) => e);
      expect(err.code).toBe('GIT');
      expect(err.message).not.toContain(tokens.token);
    } finally {
      server.close();
    }
    const expected = `basic ${Buffer.from(`x-access-token:${tokens.token}`).toString('base64')}`;
    expect(received[0]?.toLowerCase()).toBe(expected.toLowerCase());
  });

  it('masque le jeton dans les sorties et les erreurs', async () => {
    const tokens = fakeTokens();
    const fake = {
      async run() {
        return { code: 128, stdout: '', stderr: `fatal: bad token ${tokens.token}` };
      },
    };
    const err = await new GitRunner(fake, tokens).run(['fetch'], '/tmp', { auth: true }).catch((e) => e);
    expect(err.message).not.toContain(tokens.token);
    expect(err.message).toContain('***');
  });

  it('pull fast-forward récupère les nouveaux commits', async () => {
    const { remote, root, work } = await createRemoteWithCommit();
    const dest = join(root, 'clone');
    const runner = new GitRunner(exec, null);
    await runner.clone(remote, dest);
    await writeFile(join(work, 'new.txt'), 'x');
    git(work, 'add', '.');
    git(work, 'commit', '-m', 'new');
    git(work, 'push');
    await runner.pullFastForward(dest);
    expect(await readdir(dest)).toContain('new.txt');
    expect(await runner.upstreamSha(dest)).toBe(git(work, 'rev-parse', 'HEAD').trim());
  });
});

describe('Redactor', () => {
  it('masque le jeton brut, sa forme base64 et les jetons GitHub reconnaissables', () => {
    const r = new Redactor();
    r.add('ghu_abcdefghijklmnopqrstuvwxyz');
    const b64 = Buffer.from('x-access-token:ghu_abcdefghijklmnopqrstuvwxyz').toString('base64');
    expect(r.redact(`a ghu_abcdefghijklmnopqrstuvwxyz b ${b64} c ghp_ZZZZZZZZZZZZZZZZZZZZZZZZ`)).toBe('a *** b *** c ***');
  });

  it('ignore les secrets trop courts (évite de masquer des mots courants)', () => {
    const r = new Redactor();
    r.add('abc');
    expect(r.redact('abc')).toBe('abc');
  });
});

describe('sameRepoUrl', () => {
  it('ignore .git, la casse et la barre finale', () => {
    expect(sameRepoUrl('https://github.com/Prim-Spowa/Voxtrait.git', 'https://github.com/prim-spowa/voxtrait/')).toBe(true);
    expect(sameRepoUrl('https://github.com/a/b', 'https://github.com/a/c')).toBe(false);
  });
});

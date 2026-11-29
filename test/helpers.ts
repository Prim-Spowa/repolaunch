import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { devNull } from 'node:os';

/** Exécute git de façon synchrone dans les tests (identité factice, pas de config globale). */
export function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: devNull, // isole les tests de la config git de la machine
    },
  });
}

export async function tempDir(prefix = 'rl-'): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix));
}

/**
 * Crée un dépôt « distant » nu et un dépôt de travail qui y pousse, avec un premier commit.
 * Renvoie { remote, work } : `remote` est utilisable comme URL de clone (chemin local).
 */
export async function createRemoteWithCommit(): Promise<{ remote: string; work: string; root: string }> {
  const root = await tempDir('rl-git-');
  const remote = join(root, 'remote.git');
  const work = join(root, 'work');
  git(root, 'init', '--bare', '--initial-branch=main', remote);
  git(root, 'clone', remote, work);
  git(work, 'checkout', '-B', 'main');
  await writeFile(join(work, 'README.md'), '# test\n');
  git(work, 'add', '.');
  git(work, 'commit', '-m', 'init');
  git(work, 'push', '-u', 'origin', 'main');
  return { remote, work, root };
}

/** Ajoute un commit dans `work` et le pousse. */
export async function pushCommit(work: string, file: string, content: string): Promise<void> {
  await writeFile(join(work, file), content);
  git(work, 'add', '.');
  git(work, 'commit', '-m', `edit ${file}`);
  git(work, 'push');
}

/** Faux fournisseur de jeton. */
export function fakeTokens(token = 'ghu_TESTTOKEN1234567890abcdef') {
  return {
    token,
    invalidated: false,
    async getValidToken() {
      return token;
    },
    async invalidate() {
      this.invalidated = true;
    },
  };
}

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tempDir } from './helpers';

/**
 * Faux dépôts reproduisant la structure des dépôts réels du compte Prim-Spowa
 * (relevé du 29/11/2026). Portfolio est privé : sa structure est une hypothèse (site Astro).
 */
export const FIXTURES: Record<string, Record<string, string | object>> = {
  FlakeRadar: {
    'package.json': {
      name: 'flakeradar',
      bin: { flakeradar: 'dist/cli.js' },
      scripts: { build: 'tsc', test: 'tsc && node --test dist/*.test.js', start: 'node dist/cli.js' },
      devDependencies: { typescript: '^5', '@types/node': '^22' },
      engines: { node: '>=20' },
    },
    'package-lock.json': '{}',
    'action.yml': 'name: FlakeRadar',
  },
  Runic: {
    'project.godot': 'config_version=5\n\n[application]\n\nconfig/features=PackedStringArray("4.7")\n',
    // Un package.json ne doit pas faire passer un jeu Godot pour un site web.
    'package.json': { name: 'runic', scripts: { start: 'node x.mjs' } },
  },
  PRAtlas: {
    'package.json': {
      name: 'pratlas',
      bin: { pratlas: 'dist/cli.js' },
      scripts: { build: 'tsc', test: 'tsc && node --test dist/*.test.js', start: 'node dist/cli.js' },
      engines: { node: '>=20' },
    },
    'package-lock.json': '{}',
    'action.yml': 'name: PRAtlas',
  },
  'mcp-gen': {
    'package.json': {
      name: 'mcp-gen',
      bin: { 'mcp-gen': 'dist/cli.js' },
      scripts: { build: 'tsc -p tsconfig.json', dev: 'tsx src/cli.ts', test: 'vitest run' },
      engines: { node: '>=20' },
    },
    'package-lock.json': '{}',
  },
  specreview: {
    'package.json': {
      name: 'specreview',
      bin: { specreview: 'dist/src/cli.js' },
      scripts: { build: 'tsc -p tsconfig.json', test: 'npm run build && cd dist && node --test' },
      engines: { node: '>=20' },
    },
    'package-lock.json': '{}',
  },
  'testpilot-local': {
    'package.json': {
      name: 'testpilot-local',
      bin: { testpilot: 'dist/cli.js' },
      scripts: { build: 'tsc -p tsconfig.json', dev: 'tsc --watch', test: 'vitest run', start: 'node dist/cli.js' },
      engines: { node: '>=20' },
    },
    'package-lock.json': '{}',
  },
  tokenscope: {
    'package.json': {
      name: 'tokenscope',
      bin: { tokenscope: 'dist/src/cli.js' },
      scripts: { build: 'tsc -p .', test: 'npm run build && node --test' },
      engines: { node: '>=22' },
    },
    'package-lock.json': '{}',
  },
  agentgate: {
    'package.json': {
      name: 'agentgate',
      scripts: { build: 'esbuild src/main.ts --bundle', lint: 'tsc --noEmit', test: 'vitest run', all: 'npm run lint' },
      engines: { node: '>=20' },
    },
    'package-lock.json': '{}',
    'action.yml': 'name: agentgate',
  },
  Voxtrait: {
    'package.json': {
      name: 'voxtrait',
      scripts: {
        dev: 'next dev',
        build: 'next build',
        start: 'next start',
        test: 'vitest run',
        'dev:setup': 'prisma migrate dev && prisma db seed && node scripts/dev-setup-check.mjs',
        worker: 'tsx scripts/worker.ts',
      },
      dependencies: { next: '^15', react: '^19', '@prisma/client': '^6' },
      devDependencies: { prisma: '^6' },
    },
    'package-lock.json': '{}',
    'docker-compose.yml': 'services:\n  postgres:\n    image: postgres:16\n',
    '.env.example': 'DATABASE_URL=postgresql://fandub:fandub@localhost:5432/fandub\n',
  },
  Portfolio: {
    'package.json': { name: 'portfolio', scripts: { dev: 'astro dev', build: 'astro build' }, dependencies: { astro: '^5' } },
    'package-lock.json': '{}',
  },
  PixTech: {
    'ProjectSettings/ProjectVersion.txt': 'm_EditorVersion: 2020.3.32f1\nm_EditorVersionWithRevision: 2020.3.32f1 (12f8b0834f07)\n',
    'Assets/.keep': '',
    'Library/PackageCache/com.unity.2d.sprite@1.0.0/package.json': { name: 'com.unity.2d.sprite' },
  },
  Inconnu: {
    'README.md': '# Projet sans type reconnu',
    'main.py': 'print("hello")',
  },
};

/** Crée le faux dépôt `name` dans un dossier temporaire et renvoie son chemin. */
export async function createFixture(name: keyof typeof FIXTURES & string, root?: string): Promise<string> {
  const base = root ?? (await tempDir('rl-fx-'));
  const dir = join(base, name);
  for (const [rel, content] of Object.entries(FIXTURES[name]!)) {
    const file = join(dir, rel);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
  await mkdir(dir, { recursive: true });
  return dir;
}

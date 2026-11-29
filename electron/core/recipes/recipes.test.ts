import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFixture } from '../../../test/fixtures';
import { tempDir } from '../../../test/helpers';
import { mkdir, writeFile } from 'node:fs/promises';
import { detectPackageManager, installCommand, loadProjectContext, nodeRange } from './context';
import { binEntries, cliTerminalScript } from './nodeRecipes';
import { encodePowerShell, psQuote } from './powershell';
import { customPlan, detectRecipe, detectedTypeLabel, resolvePlan } from './registry';
import { planHash, toPlanView } from './types';

async function ctxOf(name: Parameters<typeof createFixture>[0]) {
  return loadProjectContext(await createFixture(name));
}

describe('détection des 10 dépôts actuels (US-13)', () => {
  it.each([
    ['FlakeRadar', 'node-cli', 'CLI Node'],
    ['PRAtlas', 'node-cli', 'CLI Node'],
    ['mcp-gen', 'node-cli', 'CLI Node'],
    ['specreview', 'node-cli', 'CLI Node'],
    ['testpilot-local', 'node-cli', 'CLI Node'],
    ['tokenscope', 'node-cli', 'CLI Node'],
    ['agentgate', 'node-lib', 'GitHub Action Node'],
    ['Voxtrait', 'node-docker', 'Web Node + Docker (Next.js)'],
    ['Portfolio', 'node-web', 'Web Node (Astro)'],
    ['PixTech', 'unity', 'Unity 2020.3.32f1'],
    ['Inconnu', 'unsupported', 'Non supporté'],
  ] as const)('%s → %s', async (name, recipeId, label) => {
    const ctx = await ctxOf(name);
    expect(detectRecipe(ctx).id).toBe(recipeId);
    expect(detectedTypeLabel(ctx)).toBe(label);
  });
});

describe('plans Node', () => {
  it('CLI : installation + build, puis terminal avec la commande prête (FlakeRadar)', async () => {
    const ctx = await ctxOf('FlakeRadar');
    const plan = resolvePlan(ctx);
    expect(plan.steps.map((s) => (s.type === 'shell' ? s.command : s.type))).toEqual(['npm ci', 'npm run build']);
    expect(plan.prerequisites).toEqual([
      { id: 'git', reason: expect.any(String) },
      { id: 'node', range: '>=20', reason: expect.any(String) },
    ]);
    expect(plan.processes).toHaveLength(1);
    expect(plan.processes[0]!.kind).toBe('terminal');
    const script = plan.processes[0]!.command;
    expect(script).toContain(`Set-Location -LiteralPath ${psQuote(ctx.dir)}`);
    expect(script).toContain(`function global:flakeradar { node ${psQuote(join(ctx.dir, 'dist/cli.js'))} @args }`);
    expect(script.trim().endsWith('flakeradar --help')).toBe(true);
    expect(script).not.toMatch(/npm (link|install -g)/);
    expect(plan.openUrl).toBeNull();
  });

  it('CLI : chemin bin dans dist/src (specreview) et Node >=22 (tokenscope)', async () => {
    expect(cliTerminalScript(await ctxOf('specreview'))).toContain(join('dist', 'src', 'cli.js'));
    expect(resolvePlan(await ctxOf('tokenscope')).prerequisites[1]!.range).toBe('>=22');
  });

  it('Action : installation, build et tests, puis terminal (agentgate)', async () => {
    const plan = resolvePlan(await ctxOf('agentgate'));
    expect(plan.steps.map((s) => s.label)).toEqual(['Installation des dépendances', 'Compilation', 'Tests']);
    expect(plan.processes[0]!.kind).toBe('terminal');
  });

  it('Web : installation puis serveur de dev, navigateur automatique (Portfolio)', async () => {
    const plan = resolvePlan(await ctxOf('Portfolio'));
    expect(plan.steps.map((s) => s.id)).toEqual(['install']);
    expect(plan.processes).toEqual([{ name: 'dev', command: 'npm run dev', kind: 'service' }]);
    expect(plan.openUrl).toBe('auto');
  });

  it('Docker : .env, Docker, compose --wait, installation, setup unique, app + worker (Voxtrait)', async () => {
    const plan = resolvePlan(await ctxOf('Voxtrait'));
    expect(plan.steps.map((s) => s.id)).toEqual(['env', 'docker-daemon', 'compose-up', 'install', 'setup']);
    const setup = plan.steps.find((s) => s.id === 'setup');
    expect(setup).toMatchObject({ command: 'npm run dev:setup', once: true });
    expect(plan.steps.find((s) => s.id === 'compose-up')).toMatchObject({ command: 'docker compose up -d --wait' });
    expect(plan.processes.map((p) => p.name)).toEqual(['dev', 'worker']);
    expect(plan.prerequisites.map((p) => p.id)).toEqual(['git', 'node', 'docker']);
    expect(plan.openUrl).toBe('auto');
  });

  it('Unity et projet inconnu : non supportés avec explication', async () => {
    const unity = resolvePlan(await ctxOf('PixTech'));
    expect(unity.supported).toBe(false);
    expect(unity.unsupportedReason).toContain('2020.3.32f1');
    expect(resolvePlan(await ctxOf('Inconnu')).supported).toBe(false);
  });
});

describe('outils de recette', () => {
  it('gestionnaire de paquets d’après le fichier de verrouillage', async () => {
    const dir = await tempDir();
    await writeFile(join(dir, 'package.json'), '{"name":"x"}');
    expect(installCommand(loadProjectContext(dir))).toBe('npm install');
    await writeFile(join(dir, 'pnpm-lock.yaml'), '');
    expect(detectPackageManager(loadProjectContext(dir))).toBe('pnpm');
    expect(installCommand(loadProjectContext(dir))).toBe('pnpm install --frozen-lockfile');
  });

  it('lit la version de Node dans .nvmrc comme un minimum', async () => {
    const dir = await tempDir();
    await writeFile(join(dir, 'package.json'), '{}');
    await writeFile(join(dir, '.nvmrc'), 'v20.11\n');
    expect(nodeRange(loadProjectContext(dir))).toBe('>=20.11.0');
  });

  it('bin sous forme de chaîne : nom du paquet sans portée', async () => {
    const dir = await tempDir();
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: '@scope/outil', bin: 'cli.js' }));
    expect(binEntries(loadProjectContext(dir))).toEqual([['outil', 'cli.js']]);
  });

  it('ignore un nom de commande dangereux pour PowerShell', async () => {
    const dir = await tempDir();
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'x', bin: { 'a;rm': 'x.js', ok: 'y.js' } }));
    const script = cliTerminalScript(loadProjectContext(dir));
    expect(script).not.toContain('a;rm');
    expect(script).toContain('function global:ok');
  });

  it('échappe les apostrophes des chemins PowerShell', async () => {
    const root = await tempDir();
    const dir = join(root, "l'outil");
    await mkdir(dir);
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'x', bin: { x: 'a.js' } }));
    expect(cliTerminalScript(loadProjectContext(dir))).toContain(`'${root}${sep}l''outil'`);
    expect(psQuote("a'b")).toBe("'a''b'");
  });

  it('encode un script PowerShell en UTF-16LE base64', () => {
    expect(Buffer.from(encodePowerShell('é'), 'base64').toString('utf16le')).toBe('é');
  });

  it('package.json illisible traité comme absent', async () => {
    const dir = await tempDir();
    await writeFile(join(dir, 'package.json'), '{oops');
    expect(loadProjectContext(dir).pkg).toBeNull();
  });
});

describe('plan : affichage et empreinte (US-14)', () => {
  it('l’empreinte est stable et change si une commande change', async () => {
    const ctx = await ctxOf('Portfolio');
    const a = resolvePlan(ctx);
    expect(planHash(a)).toBe(planHash(resolvePlan(ctx)));
    const b = { ...a, processes: [{ ...a.processes[0]!, command: 'npm run start' }] };
    expect(planHash(b)).not.toBe(planHash(a));
    expect(planHash({ ...a, notes: ['autre note'] })).toBe(planHash(a));
  });

  it('vue lisible des étapes', async () => {
    const view = toPlanView(resolvePlan(await ctxOf('Voxtrait')));
    expect(view.steps[0]).toMatchObject({ id: 'env', command: expect.stringContaining('.env.example') });
    expect(view.steps.find((s) => s.id === 'setup')!.once).toBe(true);
  });
});

describe('commandes personnalisées (US-34)', () => {
  it('sont prioritaires sur la détection', async () => {
    const ctx = await ctxOf('Inconnu');
    const custom = { prepare: ['pip install -r requirements.txt'], run: [{ name: 'app', command: 'python main.py' }] };
    const plan = resolvePlan(ctx, custom);
    expect(plan).toMatchObject({ recipeId: 'custom', supported: true, openUrl: 'auto' });
    expect(plan.steps[0]).toMatchObject({ type: 'shell', command: 'pip install -r requirements.txt' });
    expect(detectedTypeLabel(ctx, custom)).toBe('Commandes personnalisées');
    expect(customPlan({ ...custom, openUrl: 'http://localhost:8000' }).openUrl).toBe('http://localhost:8000');
  });
});

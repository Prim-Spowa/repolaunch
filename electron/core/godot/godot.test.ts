import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFixture } from '../../../test/fixtures';
import { tempDir } from '../../../test/helpers';
import { loadProjectContext } from '../recipes/context';
import { godotCommand, godotVersion } from '../recipes/godotRecipe';
import { resolvePlan } from '../recipes/registry';
import { GodotInstaller, matchesVersion, pickTag } from './godotInstaller';

const EXE = 'Godot_v4.7.2-stable_win64.exe';
const ZIP = Buffer.from('fausse archive');
const HASH = createHash('sha512').update(ZIP).digest('hex');

async function installer(opts: { sum?: string } = {}) {
  const cacheDir = await tempDir();
  const urls: string[] = [];
  const godot = new GodotInstaller({
    cacheDir,
    platform: 'win32',
    arch: 'x64',
    exec: {
      run: async (_file, _args, o) => {
        await writeFile(join(o!.cwd!, EXE), 'exe'); // simule la décompression
        return { code: 0, stdout: '', stderr: '' };
      },
    },
    http: async (url) => {
      urls.push(url);
      if (url.includes('api.github.com')) return new Response(JSON.stringify([{ tag_name: '4.8-rc1' }, { tag_name: '4.7-stable' }, { tag_name: '4.7.2-stable' }]));
      if (url.endsWith('SHA512-SUMS.txt')) return new Response(`${opts.sum ?? HASH}  ${EXE}.zip\n`);
      return new Response(ZIP);
    },
  });
  return { godot, cacheDir, urls };
}

describe('recette Godot (US-49)', () => {
  it('reconnaît un jeu Godot, même avec un package.json', async () => {
    const plan = resolvePlan(loadProjectContext(await createFixture('Runic')));
    expect(plan).toMatchObject({ recipeId: 'godot', recipeLabel: 'Godot 4.7', supported: true, openUrl: null });
    expect(plan.steps.map((s) => s.type)).toEqual(['ensureGodot', 'shell']);
    expect(plan.processes).toEqual([{ name: 'jeu', command: godotCommand('--path .'), kind: 'service' }]);
  });

  it('.godot-version est prioritaire sur config/features', async () => {
    const dir = await createFixture('Runic');
    await writeFile(join(dir, '.godot-version'), '4.7.2\n');
    expect(godotVersion(loadProjectContext(dir))).toBe('4.7.2');
  });

  it('refuse un projet C# ou sans version', async () => {
    const dir = await createFixture('Runic');
    await writeFile(join(dir, 'project.godot'), 'config/features=PackedStringArray("4.7", "C#")');
    expect(resolvePlan(loadProjectContext(dir)).supported).toBe(false);
    await writeFile(join(dir, 'project.godot'), 'config_version=5');
    expect(resolvePlan(loadProjectContext(dir)).supported).toBe(false);
  });

  it('écrit la variable selon le shell', () => {
    expect(godotCommand('--path .', 'win32')).toBe('"%GODOT_BIN%" --path .');
    expect(godotCommand('--path .', 'linux')).toBe('"$GODOT_BIN" --path .');
  });
});

describe('installation de Godot', () => {
  it('choisit la version stable la plus récente de la série', () => {
    expect(pickTag(['4.7-stable', '4.7.2-stable', '4.7.3-rc1', '4.8-stable'], '4.7')).toBe('4.7.2-stable');
    expect(matchesVersion('4.7', '4.7.0')).toBe(true);
    expect(matchesVersion('4.70.1', '4.7')).toBe(false);
  });

  it('télécharge, vérifie, puis réutilise la copie sans réseau', async () => {
    const { godot, cacheDir, urls } = await installer();
    const path = await godot.ensure('4.7', () => undefined);
    expect(path).toBe(join(cacheDir, '4.7.2-stable', EXE));
    const calls = urls.length;
    expect(await godot.ensure('4.7', () => undefined)).toBe(path);
    expect(urls).toHaveLength(calls);
  });

  it('rejette une empreinte incorrecte', async () => {
    const { godot } = await installer({ sum: 'abc' });
    await expect(godot.ensure('4.7.2', () => undefined)).rejects.toThrow(/Empreinte/);
  });
});

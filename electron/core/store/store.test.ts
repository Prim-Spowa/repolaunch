import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { JsonStore } from './jsonStore';
import { ProjectStore } from './projectStore';
import { SettingsStore, defaultCloneDir } from './settingsStore';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'rl-store-'));
});

describe('JsonStore', () => {
  it('renvoie les valeurs par défaut si le fichier est absent', async () => {
    const s = new JsonStore(join(dir, 'a.json'), () => ({ n: 1 }));
    expect(await s.read()).toEqual({ n: 1 });
  });

  it('persiste et relit les valeurs', async () => {
    const file = join(dir, 'a.json');
    await new JsonStore(file, () => ({ n: 1 })).write({ n: 2 });
    expect(await new JsonStore(file, () => ({ n: 1 })).read()).toEqual({ n: 2 });
  });

  it('ne laisse aucun fichier temporaire (écriture atomique)', async () => {
    const s = new JsonStore(join(dir, 'a.json'), () => ({ n: 1 }));
    await s.write({ n: 3 });
    expect((await readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('sauvegarde un fichier corrompu et repart des valeurs par défaut', async () => {
    const file = join(dir, 'a.json');
    await writeFile(file, '{pas du json');
    const s = new JsonStore(file, () => ({ n: 1 }));
    expect(await s.read()).toEqual({ n: 1 });
    expect((await readdir(dir)).some((f) => f.startsWith('a.json.corrupt-'))).toBe(true);
  });

  it('sérialise les mises à jour concurrentes', async () => {
    const s = new JsonStore(join(dir, 'c.json'), () => ({ n: 0 }));
    await Promise.all(Array.from({ length: 20 }, () => s.update((v) => ({ n: v.n + 1 }))));
    expect((await s.read()).n).toBe(20);
  });

  it('isole le cache des mutations externes', async () => {
    const s = new JsonStore(join(dir, 'd.json'), () => ({ list: [1] }));
    const v = await s.read();
    v.list.push(2);
    expect((await s.read()).list).toEqual([1]);
  });
});

describe('SettingsStore', () => {
  it('propose %USERPROFILE%\\RepoLaunch\\projets par défaut', async () => {
    const s = new SettingsStore(join(dir, 'settings.json'));
    expect((await s.get()).cloneDir).toBe(defaultCloneDir());
    expect(defaultCloneDir('C:\\Users\\ali')).toContain('RepoLaunch');
  });

  it('change et conserve le dossier de clonage', async () => {
    const file = join(dir, 'settings.json');
    await new SettingsStore(file).setCloneDir(join(dir, 'mes projets'));
    expect((await new SettingsStore(file).get()).cloneDir).toBe(join(dir, 'mes projets'));
  });

  it('refuse un chemin relatif', async () => {
    await expect(new SettingsStore(join(dir, 's.json')).setCloneDir('relatif')).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('valide le Client ID de la GitHub App', async () => {
    const s = new SettingsStore(join(dir, 's.json'));
    await expect(s.setGithubClientId('nimporte quoi')).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect((await s.setGithubClientId(' Iv23liAbCdEf123456 ')).githubClientId).toBe('Iv23liAbCdEf123456');
  });
});

describe('ProjectStore', () => {
  it('fusionne les patchs et supprime les clés à undefined', async () => {
    const file = join(dir, 'projects.json');
    const p = new ProjectStore(file);
    await p.patch('a/b', { planHash: 'h1', setupDone: true });
    await p.patch('a/b', { planHash: undefined, localPath: 'C:\\x' });
    expect(await p.get('a/b')).toEqual({ setupDone: true, localPath: 'C:\\x' });
    expect(JSON.parse(await readFile(file, 'utf8')).projects['a/b'].planHash).toBeUndefined();
    expect(await p.get('inconnu')).toEqual({});
  });
});

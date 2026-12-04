import { describe, expect, it, vi } from 'vitest';
import type { SelfUpdateEvent } from '../../../shared/types';
import { SelfUpdater, type UpdateEngine } from './selfUpdater';

function setup(opts: { packaged?: boolean; found?: string | null; checkFails?: boolean; downloadFails?: boolean } = {}) {
  const events: SelfUpdateEvent[] = [];
  let progress: (p: number) => void = () => undefined;
  const calls: string[] = [];
  const engine: UpdateEngine = {
    checkForUpdates: async () => {
      calls.push('check');
      if (opts.checkFails) throw new Error('net::ERR_INTERNET_DISCONNECTED\nstack…');
      return opts.found === null ? null : { updateInfo: { version: opts.found ?? '0.6.0' } };
    },
    downloadUpdate: async () => {
      calls.push('download');
      progress(42.4);
      if (opts.downloadFails) throw new Error('404');
    },
    onProgress: (cb) => ((progress = cb), () => calls.push('unsubscribe')),
    quitAndInstall: vi.fn(() => void calls.push('install')),
  };
  const up = new SelfUpdater({ engine, isPackaged: opts.packaged ?? true, currentVersion: '0.5.0', emit: (e) => void events.push(e) });
  return { up, events, calls, engine };
}

describe('SelfUpdater (US-51)', () => {
  it('cherche, télécharge, puis installe et relance, avec la progression', async () => {
    const { up, events, calls } = setup();
    await up.install();
    expect(calls).toEqual(['check', 'download', 'install', 'unsubscribe']);
    expect(events.map((e) => e.state)).toEqual(['checking', 'downloading', 'downloading', 'installing']);
    expect(events[1]).toMatchObject({ percent: 0, version: '0.6.0' });
    expect(events[2]).toMatchObject({ percent: 42 });
    expect(events.at(-1)).toMatchObject({ state: 'installing', version: '0.6.0' });
  });

  it('refuse hors application installée, sans rien télécharger', async () => {
    const { up, calls } = setup({ packaged: false });
    await expect(up.install()).rejects.toMatchObject({ code: 'UNSUPPORTED' });
    expect(calls).toEqual([]);
  });

  it('aucune Release plus récente : erreur claire, pas d’installation', async () => {
    for (const found of [null, '0.5.0']) {
      const { up, engine, events } = setup({ found });
      await expect(up.install()).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(engine.quitAndInstall).not.toHaveBeenCalled();
      expect(events.at(-1)!.state).toBe('error');
    }
  });

  it('panne réseau à la recherche ou au téléchargement : n’installe pas, et on peut réessayer', async () => {
    const a = setup({ checkFails: true });
    await expect(a.up.install()).rejects.toMatchObject({ code: 'NETWORK', message: expect.stringContaining('ERR_INTERNET_DISCONNECTED') });
    expect(a.events.at(-1)).toMatchObject({ state: 'error' });
    const b = setup({ downloadFails: true });
    await expect(b.up.install()).rejects.toMatchObject({ code: 'NETWORK' });
    expect(b.engine.quitAndInstall).not.toHaveBeenCalled();
    await expect(b.up.install()).rejects.toMatchObject({ code: 'NETWORK' }); // pas bloqué en « déjà en cours »
  });

  it('refuse une seconde demande pendant la première', async () => {
    const { up } = setup();
    const first = up.install();
    await expect(up.install()).rejects.toMatchObject({ code: 'ALREADY_RUNNING' });
    await first;
  });
});

import { describe, expect, it, vi } from 'vitest';
import { INVOKE_CHANNELS } from '../../shared/ipc-contract';
import type { PromptRequest } from '../../shared/types';
import { AppError } from '../core/errors';
import { createHandlers, invokeSafely, type HandlerDeps } from './handlers';
import { LogBatcher } from './logBatcher';
import { PromptBroker } from './promptBroker';

describe('PromptBroker', () => {
  it('attend la réponse de l’utilisateur', async () => {
    const sent: PromptRequest[] = [];
    const b = new PromptBroker((r) => (sent.push(r), true));
    const answer = b.ask({ kind: 'confirmPlan', projectId: 'p', plan: {} as never });
    expect(sent[0]).toMatchObject({ kind: 'confirmPlan', id: expect.any(String) });
    b.respond(sent[0]!.id, true);
    expect(await answer).toBe(true);
    expect(b.pendingCount).toBe(0);
  });

  it('répond non si la demande ne peut pas être affichée', async () => {
    expect(await new PromptBroker(() => false).ask({ kind: 'confirmPlan', projectId: 'p', plan: {} as never })).toBe(false);
  });

  it('rejectAll répond non à toutes les demandes', async () => {
    const b = new PromptBroker(() => true);
    const a = b.ask({ kind: 'confirmPlan', projectId: 'p', plan: {} as never });
    b.rejectAll();
    expect(await a).toBe(false);
  });

  it('ignore une réponse inconnue et toute valeur non booléenne vraie', async () => {
    const sent: PromptRequest[] = [];
    const b = new PromptBroker((r) => (sent.push(r), true));
    const a = b.ask({ kind: 'confirmPlan', projectId: 'p', plan: {} as never });
    b.respond('inconnu', true);
    b.respond(sent[0]!.id, 'oui' as never);
    expect(await a).toBe(false);
  });
});

describe('LogBatcher', () => {
  it('regroupe les lignes', async () => {
    const batches: number[] = [];
    const b = new LogBatcher((l) => batches.push(l.length), 20);
    for (let i = 0; i < 5; i++) b.push({ projectId: 'p', channel: 'c', stream: 'stdout', text: String(i) });
    await new Promise((r) => setTimeout(r, 50));
    expect(batches).toEqual([5]);
  });
});

describe('handlers IPC', () => {
  function deps(): HandlerDeps {
    return {
      auth: { state: vi.fn(async () => ({ state: 'signedOut' })), start: vi.fn(), cancel: vi.fn(), logout: vi.fn() } as never,
      projects: {
        launch: vi.fn(async () => undefined),
        checkOne: vi.fn(async () => ({})),
        setCustom: vi.fn(async (_id, c) => c),
        list: vi.fn(async () => []),
      } as never,
      pm: { getLogs: vi.fn(() => ({})), clearLogs: vi.fn() } as never,
      settings: { setNotifications: vi.fn(async () => ({})), setGithubClientId: vi.fn(async () => ({ githubClientId: 'Iv1' })) } as never,
      prompts: new PromptBroker(() => true),
      pickFolder: async () => null,
      openExternal: vi.fn(),
    };
  }

  it('couvre exactement les canaux du contrat', () => {
    expect(Object.keys(createHandlers(deps())).sort()).toEqual([...INVOKE_CHANNELS].sort());
  });

  it('valide les arguments venant du renderer', async () => {
    const h = createHandlers(deps());
    expect(await invokeSafely(h['projects.launch'], [42])).toEqual({ ok: false, error: { code: 'INVALID_INPUT', message: 'Projet invalide.' } });
    expect(await invokeSafely(h['settings.setNotifications'], ['oui'])).toMatchObject({ ok: false, error: { code: 'INVALID_INPUT' } });
    expect(await invokeSafely(h['projects.launch'], ['Prim-Spowa/x'])).toEqual({ ok: true, value: undefined });
  });

  it('self.update délègue au SelfUpdater, ou signale qu’il est indisponible', async () => {
    const d = deps();
    expect(await invokeSafely(createHandlers(d)['self.update'], [])).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED' } });
    const install = vi.fn(async () => undefined);
    d.selfUpdater = { install } as never;
    expect(await invokeSafely(createHandlers(d)['self.update'], [])).toEqual({ ok: true, value: undefined });
    expect(install).toHaveBeenCalledOnce();
  });

  it('conserve le code des erreurs métier', async () => {
    const res = await invokeSafely(async () => {
      throw new AppError('PULL_REFUSED', 'non');
    }, []);
    expect(res).toEqual({ ok: false, error: { code: 'PULL_REFUSED', message: 'non' } });
    expect(await invokeSafely(undefined, [])).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
  });

  it('sélecteurs de dossiers par projet : annulé → false, choisi → enregistré', async () => {
    const d = deps();
    const setClonePath = vi.fn(async () => undefined);
    const setWorkdir = vi.fn(async () => 'frontend');
    Object.assign(d.projects, {
      pathsOf: async () => ({ targetPath: '/p/A', localPath: '/p/A', runDir: '/p/A' }),
      setClonePath,
      setWorkdir,
    });
    let answer: string | null = null;
    d.pickFolder = async (opts) => {
      expect(opts?.defaultPath).toBe('/p/A');
      return answer;
    };
    const h = createHandlers(d);
    expect(await h['projects.pickClonePath']!('a/b')).toBe(false);
    answer = '/d/A';
    expect(await h['projects.pickClonePath']!('a/b')).toBe(true);
    expect(setClonePath).toHaveBeenCalledWith('a/b', '/d/A');
    answer = '/p/A/frontend';
    expect(await h['projects.pickWorkdir']!('a/b')).toBe(true);
    expect(setWorkdir).toHaveBeenCalledWith('a/b', '/p/A/frontend');
  });

  it('route check vers checkOne et pickCloneDir annulé → null', async () => {
    const d = deps();
    const h = createHandlers(d);
    await h['projects.check']!('a/b');
    expect(d.projects.checkOne).toHaveBeenCalledWith('a/b');
    expect(await h['settings.pickCloneDir']!()).toBeNull();
  });
});

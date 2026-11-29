import { describe, expect, it, vi } from 'vitest';
import { AppError, toErrorShape } from '../errors';
import { DeviceFlow, type HttpClient, type TokenSet } from './deviceFlow';
import { TokenService, type SecretStore } from './tokenService';

/** Faux client HTTP : renvoie les réponses JSON dans l'ordre et enregistre les requêtes. */
function fakeHttp(responses: unknown[]) {
  const calls: { url: string; body: Record<string, string> }[] = [];
  const http: HttpClient = async (url, init) => {
    calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next), { status: 200 });
  };
  return { http, calls };
}

const CODE = {
  deviceCode: 'dc',
  userCode: 'ABCD-1234',
  verificationUri: 'https://github.com/login/device',
  expiresIn: 900,
  interval: 5,
};

function memoryStore(initial: string | null = null): SecretStore & { value: string | null } {
  return {
    value: initial,
    async load() {
      return this.value;
    },
    async save(s) {
      this.value = s;
    },
    async clear() {
      this.value = null;
    },
  };
}

describe('DeviceFlow', () => {
  it('exige un Client ID', () => {
    expect(() => new DeviceFlow('', fakeHttp([]).http)).toThrowError(AppError);
  });

  it('demande un code avec le seul Client ID (aucun secret)', async () => {
    const { http, calls } = fakeHttp([
      { device_code: 'dc', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 },
    ]);
    const code = await new DeviceFlow('Iv23abc', http).requestCode();
    expect(code.userCode).toBe('ABCD-1234');
    expect(calls[0]!.body).toEqual({ client_id: 'Iv23abc' });
  });

  it('signale un Device Flow non activé', async () => {
    const { http } = fakeHttp([{ error: 'device_flow_disabled', error_description: 'Device Flow must be enabled' }]);
    await expect(new DeviceFlow('Iv23abc', http).requestCode()).rejects.toMatchObject({ code: 'AUTH_CONFIG' });
  });

  it('attend authorization_pending puis renvoie les jetons avec expiration', async () => {
    const sleeps: number[] = [];
    const { http, calls } = fakeHttp([
      { error: 'authorization_pending' },
      { access_token: 'ghu_x', refresh_token: 'ghr_y', expires_in: 28800, refresh_token_expires_in: 15897600 },
    ]);
    const flow = new DeviceFlow('Iv23abc', http, async (ms) => void sleeps.push(ms), () => 1000);
    const t = await flow.poll(CODE);
    expect(t).toEqual({ accessToken: 'ghu_x', refreshToken: 'ghr_y', expiresAt: 1000 + 28800_000, refreshExpiresAt: 1000 + 15897600_000 });
    expect(sleeps).toEqual([5000, 5000]);
    expect(calls[0]!.body['grant_type']).toBe('urn:ietf:params:oauth:grant-type:device_code');
    expect(calls[0]!.body).not.toHaveProperty('client_secret');
  });

  it('ralentit sur slow_down (+5 s ou intervalle fourni)', async () => {
    const sleeps: number[] = [];
    const { http } = fakeHttp([{ error: 'slow_down' }, { error: 'slow_down', interval: 20 }, { access_token: 't' }]);
    await new DeviceFlow('Iv23abc', http, async (ms) => void sleeps.push(ms)).poll(CODE);
    expect(sleeps).toEqual([5000, 10000, 20000]);
  });

  it.each([
    ['expired_token', 'AUTH_EXPIRED'],
    ['access_denied', 'AUTH_DENIED'],
    ['incorrect_client_credentials', 'GITHUB_API'],
  ])('traduit %s en %s', async (error, code) => {
    const { http } = fakeHttp([{ error }]);
    await expect(new DeviceFlow('Iv23abc', http, async () => undefined).poll(CODE)).rejects.toMatchObject({ code });
  });

  it("s'arrête quand le délai du code est dépassé", async () => {
    let t = 0;
    const { http } = fakeHttp([]);
    const flow = new DeviceFlow('Iv23abc', http, async () => void (t += 1_000_000), () => t);
    await expect(flow.poll(CODE)).rejects.toMatchObject({ code: 'AUTH_EXPIRED' });
  });

  it("s'arrête si la connexion est annulée", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const { http } = fakeHttp([]);
    await expect(new DeviceFlow('Iv23abc', http, async () => undefined).poll(CODE, ctrl.signal)).rejects.toMatchObject({ code: 'CANCELLED' });
  });

  it('traduit une panne réseau', async () => {
    const { http } = fakeHttp([new TypeError('fetch failed')]);
    await expect(new DeviceFlow('Iv23abc', http).requestCode()).rejects.toMatchObject({ code: 'NETWORK' });
  });

  it('rafraîchit sans client_secret', async () => {
    const { http, calls } = fakeHttp([{ access_token: 'new', refresh_token: 'r2', expires_in: 28800 }]);
    const t = await new DeviceFlow('Iv23abc', http, undefined, () => 0).refresh('r1');
    expect(t.accessToken).toBe('new');
    expect(calls[0]!.body).toEqual({ client_id: 'Iv23abc', grant_type: 'refresh_token', refresh_token: 'r1' });
  });
});

describe('TokenService', () => {
  const H = 3_600_000;

  it('signale AUTH_REQUIRED sans session', async () => {
    const svc = new TokenService(memoryStore(), () => null);
    expect(await svc.hasSession()).toBe(false);
    await expect(svc.getValidToken()).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
  });

  it('persiste la session et la relit au redémarrage', async () => {
    const store = memoryStore();
    await new TokenService(store, () => null).setTokens({ accessToken: 'a', expiresAt: 10 * H });
    const reopened = new TokenService(store, () => null, () => 0);
    expect(await reopened.getValidToken()).toBe('a');
  });

  it('rafraîchit automatiquement à moins de 5 min de l’expiration', async () => {
    const store = memoryStore();
    const refresh = vi.fn(async (): Promise<TokenSet> => ({ accessToken: 'b', refreshToken: 'r2', expiresAt: 20 * H }));
    const svc = new TokenService(store, () => ({ refresh }), () => 8 * H);
    await svc.setTokens({ accessToken: 'a', refreshToken: 'r1', expiresAt: 8 * H + 60_000, refreshExpiresAt: 100 * H });
    const [x, y] = await Promise.all([svc.getValidToken(), svc.getValidToken()]);
    expect([x, y]).toEqual(['b', 'b']);
    expect(refresh).toHaveBeenCalledTimes(1); // pas de double rafraîchissement
    expect(JSON.parse(store.value!).accessToken).toBe('b');
  });

  it('demande une reconnexion si le rafraîchissement échoue', async () => {
    const store = memoryStore();
    const svc = new TokenService(store, () => ({ refresh: async () => { throw new AppError('AUTH_REQUIRED', 'x'); } }), () => 8 * H);
    await svc.setTokens({ accessToken: 'a', refreshToken: 'r1', expiresAt: 8 * H });
    await expect(svc.getValidToken()).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    expect(store.value).toBeNull();
  });

  it('garde la session en cas de panne réseau pendant le rafraîchissement', async () => {
    const store = memoryStore();
    const svc = new TokenService(store, () => ({ refresh: async () => { throw new AppError('NETWORK', 'x'); } }), () => 8 * H);
    await svc.setTokens({ accessToken: 'a', refreshToken: 'r1', expiresAt: 8 * H });
    await expect(svc.getValidToken()).rejects.toMatchObject({ code: 'NETWORK' });
    expect(store.value).not.toBeNull();
  });

  it('demande une reconnexion si le jeton de rafraîchissement a expiré', async () => {
    const svc = new TokenService(memoryStore(), () => ({ refresh: vi.fn() }), () => 8 * H);
    await svc.setTokens({ accessToken: 'a', refreshToken: 'r', expiresAt: 8 * H, refreshExpiresAt: 7 * H });
    await expect(svc.getValidToken()).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
  });

  it('ignore un contenu stocké illisible', async () => {
    expect(await new TokenService(memoryStore('{oops'), () => null).hasSession()).toBe(false);
  });

  it('invalidate efface la session', async () => {
    const store = memoryStore();
    const svc = new TokenService(store, () => null);
    await svc.setTokens({ accessToken: 'a' });
    await svc.invalidate();
    expect(store.value).toBeNull();
  });

  it('ne divulgue jamais le jeton dans les erreurs sérialisées', async () => {
    const svc = new TokenService(memoryStore(JSON.stringify({ accessToken: 'ghu_SECRET', refreshToken: 'ghr_SECRET', expiresAt: 0 })), () => ({ refresh: async () => { throw new Error('boom'); } }), () => H);
    const err = await svc.getValidToken().catch((e) => e);
    expect(JSON.stringify(toErrorShape(err))).not.toContain('SECRET');
  });
});

import { AppError } from '../errors';

/** Sous-ensemble de `fetch` utilisé : injectable pour les tests. */
export type HttpClient = (url: string, init?: RequestInit) => Promise<Response>;

export interface DeviceCode {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  /** Durée de validité du code, en secondes. */
  expiresIn: number;
  /** Intervalle minimal entre deux interrogations, en secondes. */
  interval: number;
}

/** Jetons d'une session GitHub. Le jeton d'accès d'une GitHub App expire après 8 h. */
export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  /** Horodatage (ms) d'expiration du jeton d'accès ; absent = n'expire pas. */
  expiresAt?: number;
  /** Horodatage (ms) d'expiration du jeton de rafraîchissement. */
  refreshExpiresAt?: number;
}

const DEVICE_CODE_URL = 'https://github.com/login/device/code';
const ACCESS_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_token_expires_in?: number;
  error?: string;
  error_description?: string;
  interval?: number;
}

/**
 * Device Flow OAuth d'une GitHub App (US-01).
 * Aucun secret n'est nécessaire : GitHub n'exige pas le `client_secret` pour un jeton issu du
 * Device Flow, ni pour son rafraîchissement. Seul le Client ID (public) est utilisé.
 */
export class DeviceFlow {
  constructor(
    private readonly clientId: string,
    private readonly http: HttpClient,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
    private readonly now: () => number = Date.now,
  ) {
    if (!clientId) {
      throw new AppError('AUTH_CONFIG', 'Client ID de la GitHub App non configuré (voir Paramètres).');
    }
  }

  async requestCode(): Promise<DeviceCode> {
    const data = await this.post<{
      device_code?: string;
      user_code?: string;
      verification_uri?: string;
      expires_in?: number;
      interval?: number;
      error?: string;
      error_description?: string;
    }>(DEVICE_CODE_URL, { client_id: this.clientId });
    if (data.error || !data.device_code || !data.user_code || !data.verification_uri) {
      throw new AppError(
        'AUTH_CONFIG',
        `GitHub a refusé la demande de code${data.error_description ? ` : ${data.error_description}` : ''}. ` +
          'Vérifie le Client ID et que « Enable Device Flow » est coché dans ta GitHub App.',
      );
    }
    return {
      deviceCode: data.device_code,
      userCode: data.user_code,
      verificationUri: data.verification_uri,
      expiresIn: data.expires_in ?? 900,
      interval: data.interval ?? 5,
    };
  }

  /**
   * Interroge GitHub jusqu'à autorisation, refus, expiration ou annulation.
   * Respecte `interval` et `slow_down` (+5 s ou valeur renvoyée par GitHub).
   */
  async poll(code: DeviceCode, signal?: AbortSignal): Promise<TokenSet> {
    let interval = code.interval;
    const deadline = this.now() + code.expiresIn * 1000;
    for (;;) {
      await this.sleep(interval * 1000);
      if (signal?.aborted) throw new AppError('CANCELLED', 'Connexion annulée.');
      if (this.now() > deadline) throw new AppError('AUTH_EXPIRED', 'Le code a expiré. Recommence la connexion.');

      const data = await this.post<TokenResponse>(ACCESS_TOKEN_URL, {
        client_id: this.clientId,
        device_code: code.deviceCode,
        grant_type: DEVICE_GRANT,
      });
      if (data.access_token) return this.toTokenSet(data);
      switch (data.error) {
        case 'authorization_pending':
          continue;
        case 'slow_down':
          interval = data.interval ?? interval + 5;
          continue;
        case 'expired_token':
          throw new AppError('AUTH_EXPIRED', 'Le code a expiré. Recommence la connexion.');
        case 'access_denied':
          throw new AppError('AUTH_DENIED', "L'autorisation a été refusée sur GitHub.");
        default:
          throw new AppError('GITHUB_API', `Erreur GitHub pendant la connexion : ${data.error ?? 'réponse inattendue'}.`);
      }
    }
  }

  async refresh(refreshToken: string): Promise<TokenSet> {
    const data = await this.post<TokenResponse>(ACCESS_TOKEN_URL, {
      client_id: this.clientId,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    });
    if (!data.access_token) {
      throw new AppError('AUTH_REQUIRED', 'Session GitHub expirée : reconnecte-toi.');
    }
    return this.toTokenSet(data);
  }

  private toTokenSet(data: TokenResponse): TokenSet {
    const t = this.now();
    return {
      accessToken: data.access_token!,
      refreshToken: data.refresh_token,
      expiresAt: data.expires_in ? t + data.expires_in * 1000 : undefined,
      refreshExpiresAt: data.refresh_token_expires_in ? t + data.refresh_token_expires_in * 1000 : undefined,
    };
  }

  private async post<T>(url: string, body: Record<string, string>): Promise<T> {
    let res: Response;
    try {
      res = await this.http(url, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch {
      throw new AppError('NETWORK', 'Impossible de joindre GitHub. Vérifie ta connexion internet.');
    }
    // GitHub répond 200 avec un champ `error` pour les états du Device Flow.
    try {
      return (await res.json()) as T;
    } catch {
      throw new AppError('GITHUB_API', `Réponse GitHub illisible (HTTP ${res.status}).`);
    }
  }
}

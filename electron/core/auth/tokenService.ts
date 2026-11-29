import { AppError } from '../errors';
import type { TokenSet } from './deviceFlow';

/**
 * Stockage persistant et chiffré d'une chaîne secrète.
 * Implémentation Electron : `safeStorage` (DPAPI sous Windows) → voir `electronSecretStore.ts`.
 */
export interface SecretStore {
  load(): Promise<string | null>;
  save(secret: string): Promise<void>;
  clear(): Promise<void>;
}

/** Fournit un jeton valide aux modules qui appellent GitHub (API, git). */
export interface TokenProvider {
  getValidToken(): Promise<string>;
  /** À appeler sur réponse 401 : la session est invalide. */
  invalidate(): Promise<void>;
}

export interface Refresher {
  refresh(refreshToken: string): Promise<TokenSet>;
}

/** Marge avant expiration au-delà de laquelle on rafraîchit par anticipation. */
const REFRESH_MARGIN_MS = 5 * 60_000;

/**
 * Gère la session GitHub (US-02) : persistance chiffrée, rafraîchissement automatique,
 * invalidation. Les jetons ne quittent jamais le processus principal.
 */
export class TokenService implements TokenProvider {
  private tokens: TokenSet | null | undefined; // undefined = pas encore chargé
  private refreshing: Promise<TokenSet> | null = null;

  constructor(
    private readonly store: SecretStore,
    private readonly refresher: () => Refresher | null,
    private readonly now: () => number = Date.now,
  ) {}

  async hasSession(): Promise<boolean> {
    return (await this.load()) !== null;
  }

  async setTokens(tokens: TokenSet): Promise<void> {
    this.tokens = tokens;
    await this.store.save(JSON.stringify(tokens));
  }

  async clear(): Promise<void> {
    this.tokens = null;
    await this.store.clear();
  }

  async invalidate(): Promise<void> {
    await this.clear();
  }

  async getValidToken(): Promise<string> {
    const tokens = await this.load();
    if (!tokens) throw new AppError('AUTH_REQUIRED', 'Connecte-toi à GitHub.');
    if (tokens.expiresAt === undefined || tokens.expiresAt - this.now() > REFRESH_MARGIN_MS) {
      return tokens.accessToken;
    }
    const refreshable =
      tokens.refreshToken && (!tokens.refreshExpiresAt || tokens.refreshExpiresAt > this.now());
    const refresher = this.refresher();
    if (!refreshable || !refresher) {
      await this.clear();
      throw new AppError('AUTH_REQUIRED', 'Session GitHub expirée : reconnecte-toi.');
    }
    // Un seul rafraîchissement à la fois, même si plusieurs appels arrivent en parallèle.
    this.refreshing ??= refresher.refresh(tokens.refreshToken!).finally(() => {
      this.refreshing = null;
    });
    try {
      const next = await this.refreshing;
      await this.setTokens(next);
      return next.accessToken;
    } catch (err) {
      // Panne réseau : on garde la session, le rafraîchissement sera retenté plus tard.
      if (err instanceof AppError && err.code === 'NETWORK') throw err;
      await this.clear();
      throw new AppError('AUTH_REQUIRED', 'Session GitHub expirée : reconnecte-toi.');
    }
  }

  private async load(): Promise<TokenSet | null> {
    if (this.tokens !== undefined) return this.tokens;
    const raw = await this.store.load();
    if (!raw) {
      this.tokens = null;
      return null;
    }
    try {
      const parsed = JSON.parse(raw) as TokenSet;
      this.tokens = typeof parsed.accessToken === 'string' ? parsed : null;
    } catch {
      this.tokens = null;
    }
    return this.tokens;
  }
}

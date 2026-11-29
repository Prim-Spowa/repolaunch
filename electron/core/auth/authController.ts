import type { AuthState } from '../../../shared/types';
import { AppError, toErrorShape } from '../errors';
import type { GitHubUser } from '../github/githubClient';
import type { SettingsStore } from '../store/settingsStore';
import { DeviceFlow, type HttpClient } from './deviceFlow';
import type { TokenService } from './tokenService';

export interface AuthControllerDeps {
  settings: SettingsStore;
  tokens: TokenService;
  http: HttpClient;
  getUser(): Promise<GitHubUser>;
  /** Ouvre la page de validation GitHub dans le navigateur. */
  openExternal(url: string): void;
  emit(state: AuthState): void;
  emitError(error: { code: string; message: string }): void;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Orchestration de la connexion GitHub (US-01, US-02) pour l'UI :
 * démarrage du Device Flow, attente en arrière-plan, annulation, déconnexion.
 */
export class AuthController {
  private pending: { abort: AbortController; state: AuthState } | null = null;
  private user: GitHubUser | null = null;

  constructor(private readonly d: AuthControllerDeps) {}

  /** Fabrique utilisée par TokenService pour rafraîchir le jeton. */
  async deviceFlow(): Promise<DeviceFlow> {
    const { githubClientId } = await this.d.settings.get();
    return new DeviceFlow(githubClientId, this.d.http, this.d.sleep);
  }

  async state(): Promise<AuthState> {
    if (this.pending) return this.pending.state;
    if (!(await this.d.tokens.hasSession())) return this.signedOut();
    try {
      this.user ??= await this.d.getUser();
      return { state: 'signedIn', login: this.user.login, name: this.user.name, avatarUrl: this.user.avatarUrl };
    } catch (err) {
      if (err instanceof AppError && err.code === 'AUTH_REQUIRED') return this.signedOut();
      // Hors ligne ou GitHub indisponible : la session reste valide, on ne renvoie pas à la connexion.
      return { state: 'signedIn', login: 'hors ligne', name: null, avatarUrl: null };
    }
  }

  /** Demande un code, ouvre la page GitHub et attend l'autorisation en arrière-plan. */
  async start(): Promise<AuthState> {
    this.cancel();
    const flow = await this.deviceFlow();
    const code = await flow.requestCode();
    const abort = new AbortController();
    const state: AuthState = {
      state: 'pending',
      userCode: code.userCode,
      verificationUri: code.verificationUri,
      expiresAt: new Date(Date.now() + code.expiresIn * 1000).toISOString(),
    };
    this.pending = { abort, state };
    this.d.openExternal(code.verificationUri);
    void flow
      .poll(code, abort.signal)
      .then(async (tokens) => {
        if (abort.signal.aborted) return;
        await this.d.tokens.setTokens(tokens);
        this.pending = null;
        this.user = null;
        this.d.emit(await this.state());
      })
      .catch(async (err) => {
        if (this.pending?.abort !== abort) return; // une nouvelle tentative a remplacé celle-ci
        this.pending = null;
        if (!(err instanceof AppError && err.code === 'CANCELLED')) this.d.emitError(toErrorShape(err));
        this.d.emit(await this.signedOut());
      });
    return state;
  }

  cancel(): void {
    if (!this.pending) return;
    this.pending.abort.abort();
    this.pending = null;
  }

  async logout(): Promise<AuthState> {
    this.cancel();
    this.user = null;
    await this.d.tokens.clear();
    const s = await this.signedOut();
    this.d.emit(s);
    return s;
  }

  private async signedOut(): Promise<AuthState> {
    return { state: 'signedOut', clientIdConfigured: !!(await this.d.settings.get()).githubClientId };
  }
}

import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { TokenProvider } from '../auth/tokenService';
import { AppError } from '../errors';
import type { CommandExecutor, ExecResult } from '../exec';
import { Redactor } from './redact';

export interface GitRunnerOptions {
  /** Préfixe d'URL auquel l'en-tête d'authentification s'applique. */
  authUrlPrefix?: string;
  /** Environnement de base (permet d'injecter le PATH rafraîchi après une installation). */
  env?: () => NodeJS.ProcessEnv;
}

/**
 * Exécute `git` avec une authentification ÉPHÉMÈRE (US-12, ST-04).
 *
 * Le jeton est transmis via les variables `GIT_CONFIG_COUNT/KEY_n/VALUE_n` (Git ≥ 2.31) sous
 * forme d'en-tête `http.<url>.extraheader`. Conséquences :
 * - il n'apparaît ni dans l'URL du dépôt, ni dans `.git/config`, ni dans la ligne de commande ;
 * - il n'existe que pendant l'exécution de la commande ;
 * - toutes les sorties passent par le `Redactor`.
 */
export class GitRunner {
  readonly redactor = new Redactor();
  private readonly authUrlPrefix: string;
  private readonly baseEnv: () => NodeJS.ProcessEnv;

  constructor(
    private readonly exec: CommandExecutor,
    private readonly tokens: TokenProvider | null,
    opts: GitRunnerOptions = {},
  ) {
    this.authUrlPrefix = opts.authUrlPrefix ?? 'https://github.com/';
    this.baseEnv = opts.env ?? (() => process.env);
  }

  /** Exécute git ; lève une `AppError('GIT')` (sortie masquée) si le code de sortie ≠ 0. */
  async run(args: string[], cwd?: string, opts: { auth?: boolean } = {}): Promise<ExecResult> {
    const env: NodeJS.ProcessEnv = {
      ...this.baseEnv(),
      GIT_TERMINAL_PROMPT: '0', // jamais de demande interactive d'identifiants
      GCM_INTERACTIVE: 'never',
    };
    if (opts.auth && this.tokens) {
      const token = await this.tokens.getValidToken();
      this.redactor.add(token);
      const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
      env['GIT_CONFIG_COUNT'] = '2';
      env['GIT_CONFIG_KEY_0'] = `http.${this.authUrlPrefix}.extraheader`;
      env['GIT_CONFIG_VALUE_0'] = `AUTHORIZATION: basic ${basic}`;
      // Neutralise le gestionnaire d'identifiants Windows pour cette commande.
      env['GIT_CONFIG_KEY_1'] = 'credential.helper';
      env['GIT_CONFIG_VALUE_1'] = '';
    }
    const res = await this.exec.run('git', args, { cwd, env });
    const out = { code: res.code, stdout: this.redactor.redact(res.stdout), stderr: this.redactor.redact(res.stderr) };
    if (out.code !== 0) {
      const detail = (out.stderr || out.stdout).trim().split('\n').slice(-3).join(' ');
      throw new AppError('GIT', `git ${args[0]} a échoué : ${detail || `code ${out.code}`}`);
    }
    return out;
  }

  /** Version de Git installée (ex. « 2.43.0 »), ou null si absent. */
  async version(): Promise<string | null> {
    const res = await this.exec.run('git', ['--version'], { env: this.baseEnv() });
    if (res.code !== 0) return null;
    return /(\d+\.\d+\.\d+)/.exec(res.stdout)?.[1] ?? null;
  }

  /**
   * Clone `cloneUrl` (sans identifiants) dans `dest`.
   * Refuse si `dest` existe déjà, n'est pas vide et n'est pas un clone de ce dépôt.
   */
  async clone(cloneUrl: string, dest: string): Promise<void> {
    if (/\/\/[^/]*@/.test(cloneUrl)) {
      throw new AppError('INVALID_INPUT', "L'URL de clone ne doit pas contenir d'identifiants.");
    }
    if (existsSync(dest)) {
      if (existsSync(join(dest, '.git'))) {
        const remote = (await this.run(['remote', 'get-url', 'origin'], dest)).stdout.trim();
        if (sameRepoUrl(remote, cloneUrl)) return; // déjà cloné : rien à faire
        throw new AppError('CLONE_CONFLICT', `Le dossier ${dest} contient un autre dépôt (${remote}).`);
      }
      if ((await readdir(dest)).length > 0) {
        throw new AppError('CLONE_CONFLICT', `Le dossier ${dest} existe déjà et n'est pas vide.`);
      }
    }
    await this.run(['clone', '--progress', cloneUrl, dest], undefined, { auth: true });
  }

  async fetch(dir: string): Promise<void> {
    await this.run(['fetch', '--quiet', '--prune', 'origin'], dir, { auth: true });
  }

  async statusPorcelain(dir: string): Promise<string> {
    return (await this.run(['status', '--porcelain=v2', '--branch'], dir)).stdout;
  }

  /** SHA de la branche amont (`@{u}`), ou null si pas d'amont. */
  async upstreamSha(dir: string): Promise<string | null> {
    try {
      return (await this.run(['rev-parse', '@{u}'], dir)).stdout.trim() || null;
    } catch {
      return null;
    }
  }

  async pullFastForward(dir: string): Promise<void> {
    await this.run(['pull', '--ff-only', '--quiet'], dir, { auth: true });
  }
}

/** Compare deux URL de dépôt en ignorant `.git` final, la casse et les barres obliques. */
export function sameRepoUrl(a: string, b: string): boolean {
  const norm = (u: string) => u.trim().replace(/\/+$/, '').replace(/\.git$/i, '').toLowerCase();
  return norm(a) === norm(b);
}

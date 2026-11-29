import { homedir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import type { Settings } from '../../../shared/types';
import { AppError } from '../errors';
import { JsonStore } from './jsonStore';

/** Dossier de clonage par défaut (US-36) : %USERPROFILE%\RepoLaunch\projets. */
export function defaultCloneDir(home = homedir()): string {
  return join(home, 'RepoLaunch', 'projets');
}

export function defaultSettings(): Settings {
  return {
    cloneDir: defaultCloneDir(),
    notifications: true,
    // Le Client ID peut aussi être fourni par variable d'environnement (pratique en dev).
    githubClientId: process.env['REPOLAUNCH_CLIENT_ID'] ?? '',
    portfolioRepo: '',
    portfolioFile: '',
  };
}

const CLIENT_ID_PATTERN = /^(Iv[0-9a-z.]+|[0-9a-f]{20})$/i;

export class SettingsStore {
  private readonly store: JsonStore<Settings>;

  constructor(filePath: string) {
    this.store = new JsonStore<Settings>(filePath, defaultSettings);
  }

  get(): Promise<Settings> {
    return this.store.read();
  }

  async setCloneDir(dir: string): Promise<Settings> {
    if (typeof dir !== 'string' || !isAbsolute(dir)) {
      throw new AppError('INVALID_INPUT', 'Le dossier de clonage doit être un chemin absolu.');
    }
    return this.store.update((s) => ({ ...s, cloneDir: dir }));
  }

  async setNotifications(enabled: boolean): Promise<Settings> {
    return this.store.update((s) => ({ ...s, notifications: Boolean(enabled) }));
  }

  /** Dépôt et fichier du portfolio (US-40) ; chaînes vides = détection automatique. */
  async setPortfolio(repo: string, file: string): Promise<Settings> {
    const r = String(repo ?? '').trim();
    const f = String(file ?? '').trim().replace(/\\/g, '/');
    if (r && !/^[\w.-]+\/[\w.-]+$/.test(r)) throw new AppError('INVALID_INPUT', 'Dépôt du portfolio invalide.');
    if (f && (isAbsolute(f) || /^[a-zA-Z]:/.test(f) || f.split('/').includes('..') || !f.toLowerCase().endsWith('.json'))) {
      throw new AppError('INVALID_INPUT', 'Le fichier des projets doit être un chemin .json relatif au dépôt (ex. src/data/projects.json).');
    }
    return this.store.update((s) => ({ ...s, portfolioRepo: r, portfolioFile: f }));
  }

  async setGithubClientId(clientId: string): Promise<Settings> {
    const trimmed = String(clientId ?? '').trim();
    if (!CLIENT_ID_PATTERN.test(trimmed)) {
      throw new AppError(
        'INVALID_INPUT',
        'Client ID invalide : il se trouve dans les paramètres de ta GitHub App (ex. « Iv23li… »).',
      );
    }
    return this.store.update((s) => ({ ...s, githubClientId: trimmed }));
  }
}

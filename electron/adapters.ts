/**
 * Adaptateurs Electron/Windows des interfaces du cœur. Volontairement courts : toute la logique
 * testable vit dans `core/`. Ce fichier n'est vérifiable que dans Electron (sous Windows).
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Notification, safeStorage, shell, type BrowserWindow } from 'electron';
import type { SecretStore } from './core/auth/tokenService';
import type { Notifier } from './core/projectService';
import type { UpdateEngine } from './core/update/selfUpdater';

/**
 * Jetons chiffrés par `safeStorage` (DPAPI sous Windows : déchiffrables uniquement par ta session).
 * Si le chiffrement n'est pas disponible, rien n'est écrit sur le disque : la session reste en
 * mémoire et il faudra se reconnecter au prochain démarrage.
 */
export class SafeStorageSecretStore implements SecretStore {
  private memory: string | null = null;

  constructor(private readonly filePath: string) {}

  async load(): Promise<string | null> {
    if (this.memory) return this.memory;
    if (!(await safeStorage.isAsyncEncryptionAvailable()) || !existsSync(this.filePath)) return null;
    try {
      const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(await readFile(this.filePath));
      // Clé de chiffrement renouvelée par le système : on réenregistre avec la nouvelle.
      if (shouldReEncrypt) await this.save(result);
      return result;
    } catch {
      return null; // fichier d'une autre session Windows ou corrompu
    }
  }

  async save(secret: string): Promise<void> {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) {
      this.memory = secret;
      return;
    }
    await mkdir(dirname(this.filePath), { recursive: true });
    await writeFile(this.filePath, await safeStorage.encryptStringAsync(secret), { mode: 0o600 });
  }

  async clear(): Promise<void> {
    this.memory = null;
    await rm(this.filePath, { force: true });
  }
}

export class ElectronNotifier implements Notifier {
  constructor(private readonly window: () => BrowserWindow | null) {}

  notify(title: string, body: string): void {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title, body });
    n.on('click', () => {
      const w = this.window();
      if (!w) return;
      if (w.isMinimized()) w.restore();
      w.show();
      w.focus();
    });
    n.show();
  }
}

/** N'ouvre que des URL http(s) : jamais de `file:`, `javascript:` ou protocole personnalisé. */
export function openExternalSafe(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  if (parsed.protocol === 'http:' || parsed.protocol === 'https:') void shell.openExternal(parsed.toString());
}

/** Moteur de mise à jour réel : electron-updater lit `latest.yml` dans les Releases GitHub (configuré dans package.json). */
export function createElectronUpdateEngine(): UpdateEngine {
  // Chargé à la demande : inutile (et indisponible) tant qu'on ne met pas à jour.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { autoUpdater } = require('electron-updater') as typeof import('electron-updater');
  autoUpdater.autoDownload = false; // on ne télécharge qu'après le clic
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  autoUpdater.allowDowngrade = false;
  return {
    checkForUpdates: async () => {
      const r = await autoUpdater.checkForUpdates();
      return r ? { updateInfo: { version: r.updateInfo.version } } : null;
    },
    downloadUpdate: () => autoUpdater.downloadUpdate(),
    onProgress: (cb) => {
      const listener = (p: { percent: number }) => cb(p.percent);
      autoUpdater.on('download-progress', listener);
      return () => void autoUpdater.removeListener('download-progress', listener);
    },
    // silencieux (pas d'assistant) et relance automatique après l'installation
    quitAndInstall: () => autoUpdater.quitAndInstall(true, true),
  };
}

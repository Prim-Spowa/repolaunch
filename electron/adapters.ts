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

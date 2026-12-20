import type { SelfUpdateEvent } from '../../../shared/types';
import { AppError } from '../errors';

/** Ce que SelfUpdater attend du moteur de mise à jour (electron-updater en production, faux en test). */
export interface UpdateEngine {
  checkForUpdates(): Promise<{ updateInfo: { version: string } } | null>;
  downloadUpdate(): Promise<unknown>;
  onProgress(cb: (percent: number) => void): () => void;
  /** Ferme l'application, lance l'installateur en silence et relance RepoLaunch. */
  quitAndInstall(): void;
}

export interface SelfUpdaterDeps {
  engine: UpdateEngine;
  /** Faux en développement (`npm start`) : seul l'exécutable installé peut se mettre à jour. */
  isPackaged: boolean;
  currentVersion: string;
  emit(event: SelfUpdateEvent): void;
}

const NO_RELEASE =
  "La nouvelle version n'est pas encore publiée dans les Releases GitHub de RepoLaunch (le workflow « Release » la publie quelques minutes après la mise en ligne de la version).";

/**
 * Mise à jour de RepoLaunch par un bouton (US-51) : télécharge la dernière version publiée sur
 * GitHub (Releases), puis ferme l'application, installe et relance.
 * Une seule mise à jour à la fois ; l'installation ne démarre qu'une fois le fichier complet reçu.
 */
export class SelfUpdater {
  private running = false;

  constructor(private readonly d: SelfUpdaterDeps) {}

  async install(): Promise<void> {
    if (!this.d.isPackaged) {
      throw new AppError('UNSUPPORTED', "La mise à jour automatique ne fonctionne que dans l'application installée (RepoLaunch-Setup.exe), pas en mode développement.");
    }
    if (this.running) throw new AppError('ALREADY_RUNNING', 'Une mise à jour est déjà en cours.');
    this.running = true;
    const stopProgress = this.d.engine.onProgress((percent) => this.d.emit({ state: 'downloading', percent: Math.round(percent) }));
    try {
      this.d.emit({ state: 'checking' });
      let found: Awaited<ReturnType<UpdateEngine['checkForUpdates']>>;
      try {
        found = await this.d.engine.checkForUpdates();
      } catch (err) {
        // Dépôt sans Release (ou sans latest.yml) : ce n'est pas une panne réseau.
        if (/no published versions|latest\.yml|cannot find|HttpError: 404/i.test(errText(err))) throw new AppError('NOT_FOUND', NO_RELEASE);
        throw new AppError('NETWORK', `Impossible de chercher la mise à jour : ${errText(err)}`);
      }
      if (!found || found.updateInfo.version === this.d.currentVersion) {
        throw new AppError('NOT_FOUND', NO_RELEASE);
      }
      this.d.emit({ state: 'downloading', percent: 0, version: found.updateInfo.version });
      try {
        await this.d.engine.downloadUpdate();
      } catch (err) {
        throw new AppError('NETWORK', `Téléchargement impossible : ${errText(err)}`);
      }
      this.d.emit({ state: 'installing', version: found.updateInfo.version });
      this.d.engine.quitAndInstall();
    } catch (err) {
      this.running = false;
      this.d.emit({ state: 'error', message: err instanceof Error ? err.message : String(err) });
      throw err;
    } finally {
      stopProgress();
    }
  }
}

function errText(err: unknown): string {
  return err instanceof Error ? err.message.split('\n')[0]! : String(err);
}

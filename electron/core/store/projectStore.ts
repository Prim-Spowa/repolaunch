import type { CustomCommands, ProjectKind } from '../../../shared/types';
import { JsonStore } from './jsonStore';

/** État local mémorisé par projet (clé : `owner/name`). */
export interface ProjectState {
  /** Emplacement du clone (conservé même si le dossier de clonage change, US-36). */
  localPath?: string;
  /** Hash du dernier plan confirmé (US-14). */
  planHash?: string;
  /** Mise en place unique (`dev:setup`) déjà réussie (ST-11). */
  setupDone?: boolean;
  /** SHA distant vu à la dernière vérification (ST-10). */
  lastRemoteSha?: string;
  /** Commandes personnalisées (US-34). */
  custom?: CustomCommands;
  /** Sous-dossier de lancement, relatif au clone (US-42). Absent = racine. */
  workdir?: string;
  /** Afficher dans le portfolio (US-38). */
  inPortfolio?: boolean;
  /** Types détectés à distance pour un dépôt non cloné (US-47), valables pour le `pushedAt` mémorisé. */
  kinds?: ProjectKind[];
  kindsAt?: string;
}

interface ProjectsFile {
  projects: Record<string, ProjectState>;
}

export class ProjectStore {
  private readonly store: JsonStore<ProjectsFile>;

  constructor(filePath: string) {
    this.store = new JsonStore<ProjectsFile>(filePath, () => ({ projects: {} }));
  }

  async all(): Promise<Record<string, ProjectState>> {
    return (await this.store.read()).projects;
  }

  async get(id: string): Promise<ProjectState> {
    return (await this.all())[id] ?? {};
  }

  async patch(id: string, patch: Partial<ProjectState>): Promise<ProjectState> {
    const file = await this.store.update((f) => {
      const next: ProjectState = { ...(f.projects[id] ?? {}), ...patch };
      // `undefined` explicite = suppression de la clé.
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined) delete (next as Record<string, unknown>)[k];
      }
      f.projects[id] = next;
    });
    return file.projects[id] ?? {};
  }
}

import type { ProjectStatus } from '../../../shared/types';
import { AppError } from '../errors';
import type { GitRunner } from '../git/gitRunner';
import { parseStatus } from './statusParser';

export interface CheckResult {
  status: ProjectStatus;
  /** SHA de la branche distante après fetch (null si pas d'amont). */
  remoteSha: string | null;
}

export interface CheckTarget {
  id: string;
  localPath: string;
}

/** Nouveautés à notifier : projets dont le SHA distant a changé depuis la dernière vérification ET en retard. */
export function newsSince(
  previous: Record<string, string | undefined>,
  results: Record<string, CheckResult>,
): string[] {
  return Object.entries(results)
    .filter(([id, r]) => {
      const before = previous[id];
      // Première vérification d'un projet : pas de référence → pas de notification.
      return !!before && !!r.remoteSha && r.remoteSha !== before && r.status.behind > 0;
    })
    .map(([id]) => id);
}

/** Exécute `fn` sur chaque élément avec au plus `limit` tâches simultanées. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  });
  await Promise.all(workers);
  return out;
}

/**
 * Vérifie l'état de mise à jour des projets clonés (US-30, US-31, ST-09).
 * Ne touche ni aux fichiers ni aux processus : `fetch` ne modifie que les références distantes.
 */
export class UpdateChecker {
  constructor(private readonly git: GitRunner) {}

  async check(localPath: string): Promise<CheckResult> {
    let fetchError: string | undefined;
    try {
      await this.git.fetch(localPath);
    } catch (err) {
      // Hors ligne ou accès refusé : on calcule quand même le statut local.
      fetchError = err instanceof Error ? err.message : String(err);
    }
    const status = parseStatus(await this.git.statusPorcelain(localPath));
    if (fetchError) status.error = `Vérification distante impossible : ${fetchError}`;
    return { status, remoteSha: await this.git.upstreamSha(localPath) };
  }

  async checkAll(targets: CheckTarget[], onResult?: (id: string, r: CheckResult) => void, concurrency = 4): Promise<Record<string, CheckResult>> {
    const results: Record<string, CheckResult> = {};
    await mapLimit(targets, concurrency, async (t) => {
      try {
        const r = await this.check(t.localPath);
        results[t.id] = r;
        onResult?.(t.id, r);
      } catch {
        // Dossier supprimé ou dépôt corrompu : ignoré, le projet apparaîtra comme non cloné.
      }
    });
    return results;
  }

  /**
   * Mise à jour manuelle (US-33) : uniquement en avance rapide, jamais de fusion forcée.
   * Refusée en cas de modifications locales ou de branches divergentes.
   */
  async pull(localPath: string): Promise<CheckResult> {
    const before = parseStatus(await this.git.statusPorcelain(localPath));
    if (before.dirty) {
      throw new AppError('PULL_REFUSED', 'Mise à jour refusée : des fichiers sont modifiés localement. Commite ou annule tes modifications, puis réessaie.');
    }
    if (!before.upstream) {
      throw new AppError('PULL_REFUSED', "Mise à jour impossible : la branche locale n'a pas de branche distante.");
    }
    if (before.ahead > 0 && before.behind > 0) {
      throw new AppError('PULL_REFUSED', 'Mise à jour refusée : la branche a divergé (commits locaux et distants). Résous la situation avec Git.');
    }
    await this.git.pullFastForward(localPath);
    return this.check(localPath);
  }
}

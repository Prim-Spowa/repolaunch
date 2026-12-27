import type { ProjectKind, ProjectStatus, RunState, SelfUpdateInfo } from './types';

/** Fonctions de présentation partagées par le main et l'interface (aucune dépendance). */

/** Libellé court en français, ex. « En retard de 2 commits · Modifications locales ». */
export function describeStatus(s: ProjectStatus): string {
  const plural = (n: number) => (n > 1 ? 's' : '');
  return s.flags
    .map((f) => {
      switch (f) {
        case 'upToDate':
          return 'À jour';
        case 'behind':
          return `En retard de ${s.behind} commit${plural(s.behind)}`;
        case 'ahead':
          return `${s.ahead} commit${plural(s.ahead)} non poussé${plural(s.ahead)}`;
        case 'diverged':
          return `Divergé (${s.behind} en retard, ${s.ahead} en avance)`;
        case 'dirty':
          return 'Modifications locales';
        case 'noUpstream':
          return 'Pas de branche distante';
      }
    })
    .join(' · ');
}

/** Tonalité visuelle d'un statut : sert à colorer le badge. */
export function statusTone(s: ProjectStatus | null): 'ok' | 'warn' | 'danger' | 'muted' {
  if (!s) return 'muted';
  if (s.flags.includes('diverged')) return 'danger';
  if (s.flags.includes('behind') || s.flags.includes('dirty') || s.flags.includes('ahead')) return 'warn';
  if (s.flags.includes('upToDate')) return 'ok';
  return 'muted';
}

export function runStateLabel(s: RunState): string {
  switch (s) {
    case 'preparing':
      return 'En préparation';
    case 'running':
      return 'En cours';
    case 'failed':
      return 'Échec';
    default:
      return 'Arrêté';
  }
}

/** Date relative en français : « il y a 3 jours », « il y a 2 ans ». */
export function relativeDate(iso: string | null, now = Date.now()): string {
  if (!iso) return '—';
  const diff = Math.max(0, now - new Date(iso).getTime()) / 1000;
  const units: [number, string, string][] = [
    [60, 'seconde', 'secondes'],
    [60, 'minute', 'minutes'],
    [24, 'heure', 'heures'],
    [30, 'jour', 'jours'],
    [12, 'mois', 'mois'],
    [Number.POSITIVE_INFINITY, 'an', 'ans'],
  ];
  let value = diff;
  for (const [size, one, many] of units) {
    if (value < size) {
      const n = Math.floor(value);
      if (one === 'seconde') return "à l'instant";
      return `il y a ${n} ${n > 1 ? many : one}`;
    }
    value /= size;
  }
  return '—';
}

/** Normalise pour la recherche : minuscules, accents retirés, espaces compactés. */
export function normalizeSearch(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Recherche de projets (US-09) : tous les mots de la requête doivent apparaître dans le nom,
 * la description, le langage ou le type détecté.
 */
export function matchesSearch(
  p: { name: string; description: string | null; language: string | null; detectedType: string | null },
  query: string,
): boolean {
  const words = normalizeSearch(query).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalizeSearch([p.name, p.description, p.language, p.detectedType].filter(Boolean).join(' '));
  return words.every((w) => haystack.includes(w));
}

export const KIND_LABELS: Record<ProjectKind, string> = { web: 'Web', cli: 'CLI', action: 'GitHub Action' };

/** Libellé de la version de RepoLaunch (US-48), ex. « Version 0.3.0 · 0.4.0 disponible ». */
export function describeSelfUpdate(u: SelfUpdateInfo): string {
  switch (u.state) {
    case 'upToDate':
      return `Version ${u.installed} · à jour`;
    case 'behind':
      return `Version ${u.installed} · ${u.latest} disponible`;
    case 'ahead':
      return `Version ${u.installed} · plus récente que GitHub (${u.latest})`;
    default:
      return `Version ${u.installed} · vérification impossible`;
  }
}

export function selfUpdateTone(u: SelfUpdateInfo | null): 'ok' | 'warn' | 'danger' | 'muted' {
  if (!u) return 'muted';
  return u.state === 'upToDate' ? 'ok' : u.state === 'behind' ? 'warn' : 'muted';
}

/** Dépôts qui ont un logo embarqué dans l'application (`ui/public/logos/<nom en minuscules>.svg`). */
export const LOGO_NAMES: ReadonlySet<string> = new Set([
  'agentgate', 'claudios', 'crauto', 'feuvert', 'flakeradar', 'mcp-gen', 'optic', 'portfolio', 'pratlas', 'repolaunch',
  'runic', 'secu-echo', 'skillbench', 'specreview', 'testpilot-local', 'tokenscope', 'vigiescripts', 'voxtrait',
]);

/** Chemin (relatif à l'application) du logo d'un dépôt, ou `null` s'il n'en a pas. */
export function logoPath(repoName: string): string | null {
  const key = repoName.toLowerCase();
  return LOGO_NAMES.has(key) ? `logos/${key}.svg` : null;
}

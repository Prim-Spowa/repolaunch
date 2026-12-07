import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { PortfolioPreview, RepoSummary } from '../../../shared/types';
import { AppError } from '../errors';

/**
 * Mise à jour du fichier des projets du Portfolio (US-39), au format de
 * `Prim-Spowa/Portfolio` : `src/data/projects.json` =
 *   [{ id, titre, description?, technologies?, lien?, categorie? }]
 *
 * Règles de fusion :
 * - projet coché absent du fichier → ajouté (à la fin, du plus récent au plus ancien) ;
 * - projet coché déjà présent → les champs existants sont CONSERVÉS (ils ont pu être retouchés à
 *   la main) ; seuls les champs manquants sont complétés depuis GitHub ;
 * - projet du compte décoché mais présent dans le fichier → retiré ;
 * - entrée qui ne correspond à aucun dépôt du compte (projet hors GitHub, saisie manuelle) → conservée.
 */

export interface PortfolioEntry {
  id: string;
  titre: string;
  description?: string;
  technologies?: string[];
  lien?: string;
  /** Chemin du logo sur le site (ex. `/logos/flakeradar.svg`), copié depuis `assets/logo.svg` du dépôt. */
  logo?: string;
  [key: string]: unknown;
}

/** Emplacements essayés, dans l'ordre, quand aucun fichier n'est configuré. */
export const PORTFOLIO_FILE_CANDIDATES = [
  'src/data/projects.json',
  'src/data/projets.json',
  'data/projects.json',
  'src/content/projects.json',
  'public/projects.json',
  'projects.json',
];

export function detectPortfolioFile(root: string): string | null {
  return PORTFOLIO_FILE_CANDIDATES.find((rel) => existsSync(join(root, rel))) ?? null;
}

/** Identifiant stable d'un projet : nom du dépôt en minuscules, séparateurs normalisés. */
export function slugify(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url.trim()) return null;
  return url.trim().replace(/\.git$/i, '').replace(/\/+$/, '').toLowerCase();
}

/** Entrée générée à partir d'un dépôt. Un dépôt privé n'expose son lien que via `homepage`. */
export function entryFromRepo(repo: RepoSummary, logo?: string): PortfolioEntry {
  const technologies = [...new Set([repo.language, ...repo.topics].filter((t): t is string => !!t && t.trim().length > 0))];
  const lien = repo.homepage?.trim() || (repo.private ? undefined : repo.htmlUrl);
  return {
    id: slugify(repo.name),
    titre: repo.name,
    ...(repo.description ? { description: repo.description } : {}),
    ...(technologies.length ? { technologies } : {}),
    ...(lien ? { lien } : {}),
    ...(logo ? { logo } : {}),
  };
}

/** Dossier des logos dans le dépôt du Portfolio, et chemin public correspondant. */
export const PORTFOLIO_LOGO_DIR = 'public/logos';
export const logoUrl = (repoName: string): string => `/logos/${slugify(repoName)}.svg`;
export const logoFile = (repoName: string): string => `${PORTFOLIO_LOGO_DIR}/${slugify(repoName)}.svg`;

/** Un logo SVG est accepté s'il est petit et ne contient aucun script (il sera servi par le site). */
export function isSafeSvg(text: string | null | undefined): text is string {
  return !!text && text.length <= 50_000 && /<svg[\s>]/i.test(text) && !/<script|\son\w+\s*=|javascript:|<foreignObject/i.test(text);
}

function matches(entry: Record<string, unknown>, repo: RepoSummary): boolean {
  if (entry['id'] === slugify(repo.name)) return true;
  const lien = normUrl(entry['lien']);
  return !!lien && (lien === normUrl(repo.htmlUrl) || lien === normUrl(repo.homepage));
}

function isEntryObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Calcule le nouveau contenu et l'aperçu.
 * @param existing contenu actuel du fichier (doit être une liste)
 * @param selected dépôts cochés « Afficher dans le portfolio »
 * @param accountRepos tous les dépôts du compte (pour savoir ce qui peut être retiré)
 * @param logos identifiants des dépôts dont le logo (`assets/logo.svg`) a été récupéré
 */
export function mergePortfolio(
  existing: unknown,
  selected: RepoSummary[],
  accountRepos: RepoSummary[],
  logos: ReadonlySet<string> = new Set(),
): { entries: unknown[]; preview: Omit<PortfolioPreview, 'file' | 'portfolioRepo'> } {
  if (!Array.isArray(existing)) {
    throw new AppError('INVALID_INPUT', "Le fichier des projets du portfolio n'est pas une liste JSON : il n'a pas été modifié.");
  }
  const preview = { added: [] as string[], updated: [] as { titre: string; fields: string[] }[], removed: [] as string[], kept: [] as string[] };
  const selectedIds = new Set(selected.map((r) => r.id));
  const handled = new Set<string>();
  const entries: unknown[] = [];

  for (const item of existing) {
    if (!isEntryObject(item)) {
      entries.push(item); // élément inattendu : on n'y touche pas
      continue;
    }
    const repo = accountRepos.find((r) => matches(item, r));
    const label = String(item['titre'] ?? item['id'] ?? '?');
    if (!repo) {
      entries.push(item);
      preview.kept.push(label);
      continue;
    }
    if (handled.has(repo.id)) {
      entries.push(item); // doublon déjà traité : conservé tel quel
      continue;
    }
    handled.add(repo.id);
    if (!selectedIds.has(repo.id)) {
      preview.removed.push(label);
      continue;
    }
    const generated = entryFromRepo(repo, logos.has(repo.id) ? logoUrl(repo.name) : undefined);
    const filled: string[] = [];
    const next: Record<string, unknown> = { ...item };
    for (const [key, value] of Object.entries(generated)) {
      if (next[key] === undefined || next[key] === null || next[key] === '') {
        next[key] = value;
        filled.push(key);
      }
    }
    entries.push(next);
    if (filled.length) preview.updated.push({ titre: label, fields: filled });
  }

  const additions = selected
    .filter((r) => !handled.has(r.id))
    .sort((a, b) => (b.pushedAt ?? '').localeCompare(a.pushedAt ?? ''));
  for (const repo of additions) {
    const entry = entryFromRepo(repo, logos.has(repo.id) ? logoUrl(repo.name) : undefined);
    entries.push(entry);
    preview.added.push(entry.titre);
  }
  return { entries, preview };
}

export interface JsonFormat {
  indent: string;
  eol: '\n' | '\r\n';
  finalNewline: boolean;
}

/** Repère l'indentation et les fins de ligne du fichier existant pour les conserver. */
export function detectFormat(text: string): JsonFormat {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const indentLine = text.split(/\r?\n/).find((l) => /^[\t ]+\S/.test(l));
  const indent = indentLine ? /^[\t ]+/.exec(indentLine)![0] : '\t';
  return { indent, eol, finalNewline: /\r?\n$/.test(text) };
}

/**
 * Sérialise en JSON avec l'indentation donnée ; les listes de valeurs simples
 * (ex. `technologies`) restent sur une ligne, comme dans le fichier d'origine.
 */
export function formatJson(value: unknown, fmt: JsonFormat): string {
  const render = (v: unknown, depth: number): string => {
    const pad = fmt.indent.repeat(depth);
    const inner = fmt.indent.repeat(depth + 1);
    if (Array.isArray(v)) {
      if (v.length === 0) return '[]';
      if (v.every((x) => x === null || typeof x !== 'object')) return `[${v.map((x) => JSON.stringify(x)).join(', ')}]`;
      return `[\n${v.map((x) => inner + render(x, depth + 1)).join(',\n')}\n${pad}]`;
    }
    if (isEntryObject(v)) {
      const keys = Object.keys(v).filter((k) => v[k] !== undefined);
      if (keys.length === 0) return '{}';
      return `{\n${keys.map((k) => `${inner}${JSON.stringify(k)}: ${render(v[k], depth + 1)}`).join(',\n')}\n${pad}}`;
    }
    return JSON.stringify(v);
  };
  const out = render(value, 0).replace(/\n/g, fmt.eol);
  return fmt.finalNewline ? out + fmt.eol : out;
}

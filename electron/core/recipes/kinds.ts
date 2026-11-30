import type { ProjectKind } from '../../../shared/types';
import type { PackageJson } from './types';

/** Ce que la classification lit d'un projet : fonctionne sur un clone local comme sur un listing GitHub. */
export interface KindSource {
  pkg: PackageJson | null;
  exists(rel: string): boolean;
}

const WEB_DEPS = ['next', 'astro', '@11ty/eleventy', '@angular/core', 'nuxt', '@sveltejs/kit', '@remix-run/dev', 'react-scripts', 'vite', 'react', 'vue', 'svelte'];
const WEB_TOPICS = new Set(['website', 'web', 'webapp', 'web-app', 'frontend', 'spa', 'nextjs', 'angular', 'react', 'vue', 'astro']);
const CLI_TOPICS = new Set(['cli', 'command-line', 'terminal']);
const ACTION_TOPICS = new Set(['github-action', 'github-actions', 'action']);

const ORDER: ProjectKind[] = ['web', 'cli', 'action'];

function hasBin(pkg: PackageJson | null): boolean {
  const bin = pkg?.bin;
  if (!bin) return false;
  return typeof bin === 'string' ? bin.trim() !== '' : Object.values(bin).some((p) => typeof p === 'string');
}

function hasDep(pkg: PackageJson | null, dep: string): boolean {
  return Boolean(pkg?.dependencies?.[dep] ?? pkg?.devDependencies?.[dep]);
}

/**
 * Types d'un projet, d'après ses fichiers : un même dépôt peut en cumuler plusieurs
 * (ex. un outil en ligne de commande qui est aussi une GitHub Action).
 * - action : `action.yml` / `action.yaml` à la racine ;
 * - cli : champ `bin` du package.json ;
 * - web : script `dev`/`start`, framework web, ou `index.html` — sauf pour un outil en ligne de commande.
 */
export function classifyFiles(src: KindSource): ProjectKind[] {
  const kinds = new Set<ProjectKind>();
  if (src.exists('action.yml') || src.exists('action.yaml')) kinds.add('action');
  const cli = hasBin(src.pkg);
  if (cli) kinds.add('cli');
  const scripts = src.pkg?.scripts ?? {};
  const web =
    !cli && (typeof scripts['dev'] === 'string' || typeof scripts['start'] === 'string' || WEB_DEPS.some((d) => hasDep(src.pkg, d)) || src.exists('index.html'));
  if (web) kinds.add('web');
  return sorted(kinds);
}

/** Types déduits des sujets (topics) et du langage du dépôt GitHub : seul indice disponible sans lire les fichiers. */
export function classifyMetadata(repo: { topics: string[]; language: string | null }): ProjectKind[] {
  const kinds = new Set<ProjectKind>();
  for (const raw of repo.topics) {
    const t = raw.toLowerCase();
    if (WEB_TOPICS.has(t)) kinds.add('web');
    if (CLI_TOPICS.has(t)) kinds.add('cli');
    if (ACTION_TOPICS.has(t)) kinds.add('action');
  }
  if (repo.language === 'HTML' || repo.language === 'Vue' || repo.language === 'Svelte' || repo.language === 'Astro') kinds.add('web');
  return sorted(kinds);
}

export function mergeKinds(...lists: ProjectKind[][]): ProjectKind[] {
  return sorted(new Set(lists.flat()));
}

function sorted(kinds: Set<ProjectKind>): ProjectKind[] {
  return ORDER.filter((k) => kinds.has(k));
}

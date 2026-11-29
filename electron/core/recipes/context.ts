import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import semver from 'semver';
import type { PackageJson, ProjectContext } from './types';

/** Construit le contexte d'un projet cloné. Un package.json illisible est traité comme absent. */
export function loadProjectContext(dir: string, name = basename(dir)): ProjectContext {
  const readText = (rel: string): string | null => {
    try {
      return readFileSync(join(dir, rel), 'utf8');
    } catch {
      return null;
    }
  };
  let pkg: PackageJson | null = null;
  const raw = readText('package.json');
  if (raw) {
    try {
      pkg = JSON.parse(raw) as PackageJson;
    } catch {
      pkg = null;
    }
  }
  return { dir, name, pkg, readText, exists: (rel) => existsSync(join(dir, rel)) };
}

export type PackageManager = 'npm' | 'pnpm' | 'yarn';

/** Gestionnaire de paquets d'après le fichier de verrouillage (puis le champ `packageManager`). */
export function detectPackageManager(ctx: ProjectContext): PackageManager {
  if (ctx.exists('pnpm-lock.yaml')) return 'pnpm';
  if (ctx.exists('yarn.lock')) return 'yarn';
  if (ctx.exists('package-lock.json')) return 'npm';
  const field = ctx.pkg?.packageManager ?? '';
  if (field.startsWith('pnpm')) return 'pnpm';
  if (field.startsWith('yarn')) return 'yarn';
  return 'npm';
}

export function installCommand(ctx: ProjectContext): string {
  switch (detectPackageManager(ctx)) {
    case 'pnpm':
      return 'pnpm install --frozen-lockfile';
    case 'yarn':
      return 'yarn install --frozen-lockfile';
    default:
      // `npm ci` est reproductible mais exige un package-lock.json.
      return ctx.exists('package-lock.json') ? 'npm ci' : 'npm install';
  }
}

export function runScriptCommand(ctx: ProjectContext, script: string): string {
  const pm = detectPackageManager(ctx);
  return pm === 'yarn' ? `yarn run ${script}` : `${pm} run ${script}`;
}

export function hasScript(ctx: ProjectContext, script: string): boolean {
  return typeof ctx.pkg?.scripts?.[script] === 'string';
}

export function hasDependency(ctx: ProjectContext, dep: string): boolean {
  return Boolean(ctx.pkg?.dependencies?.[dep] ?? ctx.pkg?.devDependencies?.[dep]);
}

/**
 * Plage de versions de Node demandée : `engines.node`, sinon `.nvmrc` (interprété comme un
 * minimum, ex. « 20 » → « >=20.0.0 », pour que la LTS installée convienne), sinon aucune.
 */
export function nodeRange(ctx: ProjectContext): string | undefined {
  const engines = ctx.pkg?.engines?.node;
  if (engines && semver.validRange(engines)) return engines;
  const nvmrc = ctx.readText('.nvmrc')?.trim();
  if (nvmrc) {
    const v = semver.coerce(nvmrc);
    if (v) return `>=${v.version}`;
  }
  return undefined;
}

/** Notes communes aux recettes Node. */
export function packageManagerNotes(ctx: ProjectContext): string[] {
  const pm = detectPackageManager(ctx);
  return pm === 'npm' ? [] : [`Ce projet utilise ${pm} : il doit être disponible (commande « corepack enable »).`];
}

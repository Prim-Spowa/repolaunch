import type { ProjectContext } from './recipes/types';
import { AppError } from './errors';

/** Nom npm de l'application (package.json racine). */
export const SELF_PACKAGE_NAME = 'repolaunch';

export const SELF_LAUNCH_MESSAGE = "C'est RepoLaunch lui-même : l'application est déjà en cours d'utilisation, elle ne peut pas se relancer.";

/** Le dépôt porte le nom de l'application (insensible à la casse). */
export function isSelfRepoName(repoName: string): boolean {
  return repoName.trim().toLowerCase() === SELF_PACKAGE_NAME;
}

/** Le clone contient RepoLaunch, même sous un autre nom de dépôt (fork ou renommage). */
export function isSelfProject(ctx: ProjectContext | null): boolean {
  const pkg = ctx?.pkg;
  return !!pkg && pkg.name === SELF_PACKAGE_NAME && pkg.productName === 'RepoLaunch';
}

/** Lève SELF_LAUNCH si le projet est RepoLaunch (US-43). */
export function assertNotSelf(repoName: string, ctx: ProjectContext | null): void {
  if (isSelfRepoName(repoName) || isSelfProject(ctx)) throw new AppError('SELF_LAUNCH', SELF_LAUNCH_MESSAGE);
}

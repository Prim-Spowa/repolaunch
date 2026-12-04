import { createHash } from 'node:crypto';
import type { PlanView, PrereqRequirement } from '../../../shared/types';

export interface PackageJson {
  name?: string;
  productName?: string;
  bin?: string | Record<string, string>;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  engines?: { node?: string };
  packageManager?: string;
}

/** Ce qu'une recette sait d'un projet cloné (lecture seule, synchrone). */
export interface ProjectContext {
  dir: string;
  /** Nom d'affichage du projet (nom du dépôt). */
  name: string;
  pkg: PackageJson | null;
  exists(rel: string): boolean;
  readText(rel: string): string | null;
}

/** Étape de préparation. `shell` passe par le shell (npm.cmd sous Windows l'exige). */
export type PlanStep =
  | { type: 'shell'; id: string; label: string; command: string; /** jouée au premier lancement seulement */ once?: boolean }
  | { type: 'copyFile'; id: string; label: string; from: string; to: string }
  | { type: 'ensureDocker'; id: string; label: string }
  | { type: 'ensureGodot'; id: string; label: string; version: string };

/**
 * Processus de lancement :
 * - `service` : processus suivi (logs dans l'application, arrêté par Stop) ;
 * - `terminal` : fenêtre PowerShell indépendante, `command` est le script PowerShell exécuté.
 */
export interface LaunchProcess {
  name: string;
  command: string;
  kind: 'service' | 'terminal';
}

export interface Plan {
  recipeId: string;
  recipeLabel: string;
  supported: boolean;
  unsupportedReason?: string;
  prerequisites: PrereqRequirement[];
  steps: PlanStep[];
  processes: LaunchProcess[];
  /** `auto` = première URL locale repérée dans les logs ; chaîne = URL fixe ; null = rien. */
  openUrl: 'auto' | string | null;
  notes: string[];
}

export interface Recipe {
  id: string;
  /** Libellé court du type, affiché dans la liste (US-08). */
  label: string;
  detect(ctx: ProjectContext): boolean;
  plan(ctx: ProjectContext): Plan;
}

export function describeStep(step: PlanStep): string {
  switch (step.type) {
    case 'shell':
      return step.command;
    case 'copyFile':
      return `copier ${step.from} → ${step.to} (si ${step.to} est absent)`;
    case 'ensureGodot':
      return `installer Godot ${step.version} s’il est absent (téléchargement officiel, environ 80 Mo)`;
    case 'ensureDocker':
      return 'vérifier que Docker Desktop tourne (le démarrer sinon)';
  }
}

export function toPlanView(plan: Plan): PlanView {
  return {
    recipeId: plan.recipeId,
    recipeLabel: plan.recipeLabel,
    supported: plan.supported,
    unsupportedReason: plan.unsupportedReason,
    prerequisites: plan.prerequisites,
    steps: plan.steps.map((s) => ({ id: s.id, label: s.label, command: describeStep(s), once: s.type === 'shell' && !!s.once })),
    processes: plan.processes.map((p) => ({ name: p.name, command: p.command, kind: p.kind })),
    openUrl: plan.openUrl,
    notes: plan.notes,
  };
}

/**
 * Empreinte du plan (US-14) : la confirmation n'est redemandée que si ce qui sera exécuté change.
 * Les notes (texte informatif) sont exclues.
 */
export function planHash(plan: Plan): string {
  const { notes: _notes, ...rest } = plan;
  return createHash('sha256').update(JSON.stringify(rest)).digest('hex');
}

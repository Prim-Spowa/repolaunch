import type { CustomCommands } from '../../../shared/types';
import { godotRecipe } from './godotRecipe';
import { nodeCliRecipe, nodeDockerRecipe, nodeLibRecipe, nodeWebRecipe } from './nodeRecipes';
import type { Plan, ProjectContext, Recipe } from './types';

/** Projet Unity : reconnu (US-13) mais ouverture automatique hors MVP (US-26). */
export const unityRecipe: Recipe = {
  id: 'unity',
  label: 'Unity',
  detect: (ctx) => ctx.exists('ProjectSettings/ProjectVersion.txt'),
  plan(ctx) {
    const version = /m_EditorVersion:\s*(\S+)/.exec(ctx.readText('ProjectSettings/ProjectVersion.txt') ?? '')?.[1];
    return {
      recipeId: this.id,
      recipeLabel: version ? `Unity ${version}` : this.label,
      supported: false,
      unsupportedReason:
        `Projet Unity${version ? ` ${version}` : ''} détecté : l'ouverture automatique arrivera dans une prochaine version. ` +
        'Tu peux définir des commandes personnalisées en attendant.',
      prerequisites: [],
      steps: [],
      processes: [],
      openUrl: null,
      notes: [],
    };
  },
};

/** Aucun type reconnu (US-34 : l'UI propose alors les commandes personnalisées). */
export const unsupportedRecipe: Recipe = {
  id: 'unsupported',
  label: 'Non supporté',
  detect: () => true,
  plan() {
    return {
      recipeId: this.id,
      recipeLabel: this.label,
      supported: false,
      unsupportedReason: 'Type de projet non supporté. Définis tes commandes de préparation et de lancement.',
      prerequisites: [],
      steps: [],
      processes: [],
      openUrl: null,
      notes: [],
    };
  },
};

/** Plan construit à partir des commandes personnalisées (US-34), prioritaire sur la détection. */
export function customPlan(custom: CustomCommands): Plan {
  return {
    recipeId: 'custom',
    recipeLabel: 'Commandes personnalisées',
    supported: true,
    prerequisites: [{ id: 'git', reason: 'Cloner et mettre à jour le projet.' }],
    steps: custom.prepare.map((command, i) => ({ type: 'shell' as const, id: `custom-${i}`, label: `Préparation ${i + 1}`, command })),
    processes: custom.run.map((p) => ({ name: p.name, command: p.command, kind: 'service' as const })),
    openUrl: custom.openUrl ?? 'auto',
    notes: ['Commandes définies par toi.'],
  };
}

/** Ordre de priorité : la première recette qui reconnaît le projet s'applique. */
export const RECIPES: readonly Recipe[] = [godotRecipe, nodeDockerRecipe, nodeCliRecipe, nodeWebRecipe, nodeLibRecipe, unityRecipe, unsupportedRecipe];

export function detectRecipe(ctx: ProjectContext, recipes: readonly Recipe[] = RECIPES): Recipe {
  return recipes.find((r) => r.detect(ctx)) ?? unsupportedRecipe;
}

export function resolvePlan(ctx: ProjectContext, custom?: CustomCommands): Plan {
  if (custom && custom.run.length > 0) return customPlan(custom);
  return detectRecipe(ctx).plan(ctx);
}

/** Libellé du type pour la liste des projets (US-08). */
export function detectedTypeLabel(ctx: ProjectContext, custom?: CustomCommands): string {
  return resolvePlan(ctx, custom).recipeLabel;
}

import type { Plan, ProjectContext, Recipe } from './types';

/** Version de Godot voulue : `.godot-version` (ex. « 4.7.2 »), sinon `config/features` (ex. « 4.7 »). */
export function godotVersion(ctx: ProjectContext): string | null {
  const pinned = ctx.readText('.godot-version')?.trim();
  if (pinned && /^\d+\.\d+(\.\d+)?$/.test(pinned)) return pinned;
  const features = /config\/features=PackedStringArray\(([^)]*)\)/.exec(ctx.readText('project.godot') ?? '')?.[1];
  return /"(\d+\.\d+)"/.exec(features ?? '')?.[1] ?? null;
}

/** Référence à la variable d'environnement posée par l'étape `ensureGodot`, selon le shell. */
export function godotCommand(args: string, platform: NodeJS.Platform = process.platform): string {
  const bin = platform === 'win32' ? '"%GODOT_BIN%"' : '"$GODOT_BIN"';
  return `${bin} ${args}`;
}

function unsupported(recipe: Recipe, reason: string): Plan {
  return {
    recipeId: recipe.id,
    recipeLabel: recipe.label,
    supported: false,
    unsupportedReason: `${reason} Tu peux définir des commandes personnalisées en attendant.`,
    prerequisites: [],
    steps: [],
    processes: [],
    openUrl: null,
    notes: [],
  };
}

/** Jeu Godot 4 (US-49) : installe la bonne version, importe le projet puis lance le jeu. */
export const godotRecipe: Recipe = {
  id: 'godot',
  label: 'Godot',
  detect: (ctx) => ctx.exists('project.godot'),
  plan(ctx) {
    if (/config\/features=PackedStringArray\([^)]*"C#"/.test(ctx.readText('project.godot') ?? '')) {
      return unsupported(this, "Projet Godot en C# : l'édition .NET n'est pas encore prise en charge.");
    }
    const version = godotVersion(ctx);
    if (!version || !version.startsWith('4.')) {
      return unsupported(this, 'Version de Godot 4 introuvable (ni .godot-version, ni config/features).');
    }
    return {
      recipeId: this.id,
      recipeLabel: `Godot ${version}`,
      supported: true,
      prerequisites: [{ id: 'git', reason: 'Cloner et mettre à jour le projet.' }],
      steps: [
        { type: 'ensureGodot', id: 'godot', label: `Godot ${version}`, version },
        { type: 'shell', id: 'import', label: 'Import des ressources', command: godotCommand('--headless --path . --import') },
      ],
      processes: [{ name: 'jeu', command: godotCommand('--path .'), kind: 'service' }],
      openUrl: null,
      notes: ['Au premier lancement, Godot est téléchargé depuis les publications officielles et vérifié par empreinte.'],
    };
  },
};

import { resolve } from 'node:path';
import type { PrereqRequirement } from '../../../shared/types';
import {
  hasDependency,
  hasScript,
  installCommand,
  nodeRange,
  packageManagerNotes,
  runScriptCommand,
} from './context';
import { SAFE_COMMAND_NAME, psQuote } from './powershell';
import type { LaunchProcess, Plan, PlanStep, ProjectContext, Recipe } from './types';

const COMPOSE_FILES = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml'];
const SETUP_SCRIPTS = ['dev:setup', 'setup', 'db:setup'];

/** Frameworks web reconnus, pour l'étiquette du type (ex. « Web Node (Astro) »). */
const WEB_FRAMEWORKS: [string, string][] = [
  ['next', 'Next.js'],
  ['astro', 'Astro'],
  ['@11ty/eleventy', 'Eleventy'],
  ['@angular/core', 'Angular'],
  ['nuxt', 'Nuxt'],
  ['@sveltejs/kit', 'SvelteKit'],
  ['@remix-run/dev', 'Remix'],
  ['react-scripts', 'Create React App'],
  ['vite', 'Vite'],
];

function gitPrereq(): PrereqRequirement {
  return { id: 'git', reason: 'Cloner et mettre à jour le projet.' };
}

function nodePrereq(ctx: ProjectContext): PrereqRequirement {
  return { id: 'node', range: nodeRange(ctx), reason: 'Installer les dépendances et exécuter le projet.' };
}

function installStep(ctx: ProjectContext): PlanStep {
  return { type: 'shell', id: 'install', label: 'Installation des dépendances', command: installCommand(ctx) };
}

function scriptStep(ctx: ProjectContext, script: string, label: string): PlanStep {
  return { type: 'shell', id: `script:${script}`, label, command: runScriptCommand(ctx, script) };
}

function envStep(ctx: ProjectContext): PlanStep[] {
  return ctx.exists('.env.example')
    ? [{ type: 'copyFile', id: 'env', label: 'Configuration locale (.env)', from: '.env.example', to: '.env' }]
    : [];
}

function startScript(ctx: ProjectContext): string | null {
  if (hasScript(ctx, 'dev')) return 'dev';
  if (hasScript(ctx, 'start')) return 'start';
  return null;
}

export function webFramework(ctx: ProjectContext): string | null {
  return WEB_FRAMEWORKS.find(([dep]) => hasDependency(ctx, dep))?.[1] ?? null;
}

/** Entrées du champ `bin` : { nomDeCommande: cheminRelatif }. */
export function binEntries(ctx: ProjectContext): [string, string][] {
  const bin = ctx.pkg?.bin;
  if (!bin) return [];
  if (typeof bin === 'string') {
    const name = (ctx.pkg?.name ?? ctx.name).replace(/^@[^/]+\//, '');
    return [[name, bin]];
  }
  return Object.entries(bin).filter(([, p]) => typeof p === 'string');
}

/**
 * Script PowerShell d'un terminal « prêt à l'emploi » (US-22) :
 * se place dans le projet et définit une fonction par commande du champ `bin`.
 * Rien n'est installé globalement : les fonctions n'existent que dans ce terminal.
 */
export function cliTerminalScript(ctx: ProjectContext): string {
  const lines = [
    `$Host.UI.RawUI.WindowTitle = ${psQuote(`RepoLaunch — ${ctx.name}`)}`,
    `Set-Location -LiteralPath ${psQuote(ctx.dir)}`,
  ];
  const commands: string[] = [];
  for (const [name, rel] of binEntries(ctx)) {
    if (!SAFE_COMMAND_NAME.test(name)) continue;
    lines.push(`function global:${name} { node ${psQuote(resolve(ctx.dir, rel))} @args }`);
    commands.push(name);
  }
  if (commands.length > 0) {
    lines.push(`Write-Host ${psQuote(`RepoLaunch : commande(s) disponible(s) dans ce terminal : ${commands.join(', ')}`)} -ForegroundColor Cyan`);
    lines.push(`${commands[0]} --help`);
  }
  return lines.join('\n');
}

export function plainTerminalScript(ctx: ProjectContext, message: string): string {
  return [
    `$Host.UI.RawUI.WindowTitle = ${psQuote(`RepoLaunch — ${ctx.name}`)}`,
    `Set-Location -LiteralPath ${psQuote(ctx.dir)}`,
    `Write-Host ${psQuote(message)} -ForegroundColor Cyan`,
  ].join('\n');
}

function basePlan(recipe: Recipe, ctx: ProjectContext): Omit<Plan, 'steps' | 'processes' | 'openUrl'> {
  return {
    recipeId: recipe.id,
    recipeLabel: recipe.label,
    supported: true,
    prerequisites: [gitPrereq(), nodePrereq(ctx)],
    notes: packageManagerNotes(ctx),
  };
}

/** Web Node + infrastructure Docker (ST-11, ex. Voxtrait). */
export const nodeDockerRecipe: Recipe = {
  id: 'node-docker',
  label: 'Web Node + Docker',
  detect: (ctx) => !!ctx.pkg && COMPOSE_FILES.some((f) => ctx.exists(f)) && startScript(ctx) !== null,
  plan(ctx) {
    const base = basePlan(this, ctx);
    const steps: PlanStep[] = [
      ...envStep(ctx),
      { type: 'ensureDocker', id: 'docker-daemon', label: 'Démarrage de Docker' },
      { type: 'shell', id: 'compose-up', label: 'Démarrage de l’infrastructure Docker', command: 'docker compose up -d --wait' },
      installStep(ctx),
    ];
    const setup = SETUP_SCRIPTS.find((s) => hasScript(ctx, s));
    if (setup) {
      steps.push({ type: 'shell', id: 'setup', label: 'Mise en place', command: runScriptCommand(ctx, setup), once: true });
    }
    const processes: LaunchProcess[] = [{ name: startScript(ctx)!, command: runScriptCommand(ctx, startScript(ctx)!), kind: 'service' }];
    if (hasScript(ctx, 'worker')) processes.push({ name: 'worker', command: runScriptCommand(ctx, 'worker'), kind: 'service' });
    const framework = webFramework(ctx);
    return {
      ...base,
      recipeLabel: framework ? `Web Node + Docker (${framework})` : this.label,
      prerequisites: [...base.prerequisites, { id: 'docker', reason: 'Démarrer l’infrastructure (docker compose).' }],
      steps,
      processes,
      openUrl: 'auto',
      notes: [
        ...base.notes,
        'Stop arrête l’application ; les conteneurs Docker restent démarrés pour le prochain lancement.',
        ...(setup ? [`La mise en place (« ${setup} ») n’est jouée qu’au premier lancement.`] : []),
      ],
    };
  },
};

/** Outil en ligne de commande Node (champ `bin`, US-22). */
export const nodeCliRecipe: Recipe = {
  id: 'node-cli',
  label: 'CLI Node',
  detect: (ctx) => binEntries(ctx).length > 0,
  plan(ctx) {
    const steps: PlanStep[] = [installStep(ctx)];
    if (hasScript(ctx, 'build')) steps.push(scriptStep(ctx, 'build', 'Compilation'));
    return {
      ...basePlan(this, ctx),
      steps,
      processes: [{ name: 'terminal', command: cliTerminalScript(ctx), kind: 'terminal' }],
      openUrl: null,
    };
  },
};

/** Site ou application web Node (script `dev` ou `start`, US-24). */
export const nodeWebRecipe: Recipe = {
  id: 'node-web',
  label: 'Web Node',
  detect: (ctx) => !!ctx.pkg && startScript(ctx) !== null,
  plan(ctx) {
    const script = startScript(ctx)!;
    const framework = webFramework(ctx);
    return {
      ...basePlan(this, ctx),
      recipeLabel: framework ? `Web Node (${framework})` : this.label,
      steps: [...envStep(ctx), installStep(ctx)],
      processes: [{ name: script, command: runScriptCommand(ctx, script), kind: 'service' }],
      openUrl: 'auto',
    };
  },
};

/** Bibliothèque ou GitHub Action Node, sans commande de démarrage (US-23, ex. agentgate). */
export const nodeLibRecipe: Recipe = {
  id: 'node-lib',
  label: 'Bibliothèque / Action Node',
  detect: (ctx) => !!ctx.pkg,
  plan(ctx) {
    const steps: PlanStep[] = [installStep(ctx)];
    if (hasScript(ctx, 'build')) steps.push(scriptStep(ctx, 'build', 'Compilation'));
    if (hasScript(ctx, 'test')) steps.push(scriptStep(ctx, 'test', 'Tests'));
    return {
      ...basePlan(this, ctx),
      recipeLabel: ctx.exists('action.yml') || ctx.exists('action.yaml') ? 'GitHub Action Node' : this.label,
      steps,
      processes: [{ name: 'terminal', command: plainTerminalScript(ctx, 'RepoLaunch : projet installé, compilé et testé.'), kind: 'terminal' }],
      openUrl: null,
    };
  },
};

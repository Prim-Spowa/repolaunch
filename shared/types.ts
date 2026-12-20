/**
 * Types partagés entre le processus principal (Electron) et l'interface (Angular).
 * Ce fichier ne contient QUE des types : il est importé en `import type` des deux côtés.
 */

/** Dépôt GitHub tel qu'affiché dans la liste (US-07). */
export interface RepoSummary {
  /** Identifiant stable : `owner/name`. */
  id: string;
  name: string;
  owner: string;
  description: string | null;
  language: string | null;
  private: boolean;
  archived: boolean;
  fork: boolean;
  defaultBranch: string;
  /** URL HTTPS de clone, SANS identifiants. */
  cloneUrl: string;
  htmlUrl: string;
  /** Date ISO du dernier push sur GitHub. */
  pushedAt: string | null;
  /** Site du projet (champ « Website » du dépôt), s'il est renseigné. */
  homepage: string | null;
  /** Sujets (topics) du dépôt. */
  topics: string[];
}

export type StatusFlag = 'upToDate' | 'behind' | 'ahead' | 'dirty' | 'diverged' | 'noUpstream';

/** Statut de mise à jour d'un projet cloné (US-30). */
export interface ProjectStatus {
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  dirty: boolean;
  flags: StatusFlag[];
  /** Date ISO de la vérification. */
  checkedAt: string;
  /** Message si la récupération distante a échoué (le statut local reste calculé). */
  error?: string;
}

/** Type de projet pour le filtre de la liste : un dépôt peut en cumuler plusieurs. */
export type ProjectKind = 'web' | 'cli' | 'action';

/** Version de RepoLaunch installée comparée à celle de GitHub (US-48). */
export interface SelfUpdateInfo {
  installed: string;
  /** Version du package.json de la branche par défaut sur GitHub ; null si indéterminée. */
  latest: string | null;
  state: 'upToDate' | 'behind' | 'ahead' | 'unknown';
  /** Vrai si une Release GitHub plus récente que la version installée existe : seule celle-ci peut être installée par le bouton. */
  installable: boolean;
  checkedAt: string;
  /** Message si GitHub n'a pas pu être interrogé. */
  error?: string;
}

/** Avancement de la mise à jour de RepoLaunch par le bouton (US-51). */
export interface SelfUpdateEvent {
  state: 'checking' | 'downloading' | 'installing' | 'error';
  percent?: number;
  version?: string;
  message?: string;
}

export type RunState = 'stopped' | 'preparing' | 'running' | 'failed';

/** Projet = dépôt GitHub + état local (US-08). */
export interface ProjectView extends RepoSummary {
  cloned: boolean;
  localPath: string | null;
  /** Libellé du type détecté, ex. « CLI Node ». */
  detectedType: string | null;
  runState: RunState;
  status: ProjectStatus | null;
  hasCustomCommands: boolean;
  /** Emplacement où le projet est (ou sera) cloné (US-41). */
  targetPath: string;
  /** Sous-dossier de lancement, relatif au clone ; '' = racine (US-42). */
  workdir: string;
  /** Vrai si ce dépôt est RepoLaunch lui-même : lancement interdit (US-43). */
  isSelf: boolean;
  /** Coché « Afficher dans le portfolio » (US-38). */
  inPortfolio: boolean;
  /** Vrai si ce dépôt est le Portfolio lui-même (US-40). */
  isPortfolio: boolean;
  /** Types détectés (web, CLI, GitHub Action) : sert au filtre (US-47). */
  kinds: ProjectKind[];
  /** Pour RepoLaunch lui-même : version installée vs GitHub (US-48), sinon null. */
  selfUpdate: SelfUpdateInfo | null;
}

/** Aperçu d'une mise à jour du portfolio (US-39). */
export interface PortfolioPreview {
  portfolioRepo: string;
  /** Chemin relatif du fichier des projets dans le dépôt Portfolio. */
  file: string;
  added: string[];
  updated: { titre: string; fields: string[] }[];
  removed: string[];
  /** Entrées sans dépôt GitHub correspondant, laissées telles quelles. */
  kept: string[];
  /** Renseigné après écriture : vrai si les changements ont été commités et poussés sur la branche par défaut. */
  pushed?: boolean;
}

export type StepState = 'pending' | 'running' | 'done' | 'skipped' | 'failed';

export interface StepView {
  id: string;
  label: string;
  state: StepState;
  error?: string;
}

export interface LaunchProgress {
  projectId: string;
  steps: StepView[];
}

export interface LogLine {
  projectId: string;
  /** Nom de la console : « préparation », « dev », « worker »… */
  channel: string;
  stream: 'stdout' | 'stderr' | 'system';
  text: string;
}

export interface PrereqRequirement {
  id: PrereqId;
  /** Plage semver attendue (ex. `>=20`), facultative. */
  range?: string;
  reason: string;
}

export type PrereqId = 'git' | 'node' | 'docker' | 'java';

/** Outils affichés dans le panneau Outils (US-45). */
export type ToolId = PrereqId | 'vscode' | 'godot';

export interface ToolInfo {
  id: ToolId;
  label: string;
  installed: boolean;
  version: string | null;
  /** Complément : version de npm pour Node.js, chemin de VS Code, versions de Godot téléchargées. */
  details: string | null;
  /** Vrai si le bouton Installer/Mettre à jour (winget) s'applique ; faux pour les outils gérés autrement (Godot). */
  updatable: boolean;
  /** Explication affichée quand l'outil n'est pas mis à jour par winget. */
  note: string | null;
  /** Version proposée par winget, si une mise à jour existe. */
  available: string | null;
  /** Faux si winget est absent : la disponibilité d'une mise à jour est alors inconnue. */
  updateKnown: boolean;
  manualUrl: string;
  installCommand: string;
  /** Projets clonés qui utilisent l'outil, et compatibilité avec la version disponible. */
  impacted: { projectId: string; name: string; range: string | null; running: boolean; compatible: boolean | null }[];
}

export interface HeavyInstallInfo {
  admin: boolean;
  reboot: boolean;
  sizeMb: number;
  note: string;
}

export interface PrereqStatus {
  id: PrereqId;
  label: string;
  installed: boolean;
  version: string | null;
  /** Vrai si installé ET compatible avec la plage demandée. */
  ok: boolean;
  requiredRange: string | null;
  reason: string;
  installCommand: string;
  manualUrl: string;
  heavy: HeavyInstallInfo | null;
}

export interface PlanView {
  recipeId: string;
  recipeLabel: string;
  supported: boolean;
  unsupportedReason?: string;
  prerequisites: PrereqRequirement[];
  /** Descriptions lisibles des étapes de préparation. */
  steps: { id: string; label: string; command: string; once: boolean }[];
  processes: { name: string; command: string; kind: 'service' | 'terminal' }[];
  openUrl: 'auto' | string | null;
  notes: string[];
}

export interface CustomCommands {
  prepare: string[];
  run: { name: string; command: string }[];
  openUrl?: string;
}

/** Demandes de confirmation envoyées par le main à l'UI. */
export type PromptRequest =
  | { id: string; kind: 'confirmPlan'; projectId: string; plan: PlanView }
  | { id: string; kind: 'confirmInstall'; projectId: string; prereq: PrereqStatus };

export interface Settings {
  cloneDir: string;
  notifications: boolean;
  /** Client ID de la GitHub App (donnée publique, pas un secret). */
  githubClientId: string;
  /** Dépôt du portfolio (`owner/name`) ; '' = dépôt nommé « Portfolio » (US-40). */
  portfolioRepo: string;
  /** Fichier des projets, relatif au dépôt ; '' = détection automatique. */
  portfolioFile: string;
}

export type AuthState =
  | { state: 'signedOut'; clientIdConfigured: boolean }
  | { state: 'pending'; userCode: string; verificationUri: string; expiresAt: string }
  | { state: 'signedIn'; login: string; name: string | null; avatarUrl: string | null };

export interface AppErrorShape {
  code: string;
  message: string;
}

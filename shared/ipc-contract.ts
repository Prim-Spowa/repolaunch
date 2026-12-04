/**
 * Contrat IPC entre l'interface (renderer) et le processus principal.
 * Le renderer n'a accès qu'à cette API (exposée par `preload.ts` sous `window.repolaunch`) :
 * il ne peut ni exécuter de commande arbitraire, ni lire de fichier, ni voir un jeton.
 */
import type {
  AppErrorShape,
  AuthState,
  CustomCommands,
  LaunchProgress,
  LogLine,
  ProjectStatus,
  PortfolioPreview,
  ProjectView,
  PromptRequest,
  ToolId,
  ToolInfo,
  RunState,
  SelfUpdateEvent,
  Settings,
} from './types';

export interface RepoLaunchApi {
  auth: {
    state(): Promise<AuthState>;
    start(): Promise<AuthState>;
    cancel(): Promise<void>;
    logout(): Promise<AuthState>;
  };
  projects: {
    list(): Promise<ProjectView[]>;
    refresh(): Promise<ProjectView[]>;
    launch(id: string): Promise<void>;
    stop(id: string): Promise<void>;
    logs(id: string): Promise<Record<string, LogLine[]>>;
    clearLogs(id: string, channel?: string): Promise<void>;
    checkAll(): Promise<void>;
    check(id: string): Promise<ProjectStatus>;
    pull(id: string): Promise<ProjectStatus>;
    getCustom(id: string): Promise<CustomCommands | null>;
    setCustom(id: string, custom: CustomCommands): Promise<CustomCommands>;
    clearCustom(id: string): Promise<void>;
    /** Choisit l'emplacement du clone (sélecteur de dossier) ; false si annulé. */
    pickClonePath(id: string): Promise<boolean>;
    /** Choisit le sous-dossier de lancement (sélecteur ouvert dans le projet) ; false si annulé. */
    pickWorkdir(id: string): Promise<boolean>;
    resetWorkdir(id: string): Promise<void>;
    setInPortfolio(id: string, value: boolean): Promise<void>;
    openInVsCode(id: string): Promise<void>;
  };
  tools: {
    /** Outils, versions, mises à jour disponibles et projets impactés (quelques secondes : winget). */
    list(): Promise<ToolInfo[]>;
    /** Met à jour (ou installe) un outil via winget ; renvoie la liste relue. */
    update(id: ToolId): Promise<ToolInfo[]>;
  };
  self: {
    /** Télécharge la dernière version de RepoLaunch (Releases GitHub), l'installe et relance l'application. */
    update(): Promise<void>;
  };
  portfolio: {
    /** Aperçu (ajoutés, complétés, retirés, conservés) sans rien écrire. */
    preview(): Promise<PortfolioPreview>;
    /** Écrit le fichier des projets dans le clone local du Portfolio (sans commit ni push). */
    write(): Promise<PortfolioPreview>;
  };
  settings: {
    get(): Promise<Settings>;
    setCloneDir(dir: string): Promise<Settings>;
    pickCloneDir(): Promise<Settings | null>;
    setNotifications(enabled: boolean): Promise<Settings>;
    setClientId(clientId: string): Promise<Settings>;
    setPortfolio(repo: string, file: string): Promise<Settings>;
  };
  prompt: {
    respond(id: string, accepted: boolean): Promise<void>;
  };
  /** Ouvre une URL http(s) dans le navigateur par défaut. */
  openExternal(url: string): Promise<void>;
  on<E extends keyof RepoLaunchEvents>(event: E, cb: (payload: RepoLaunchEvents[E]) => void): () => void;
}

export interface RepoLaunchEvents {
  'auth:changed': AuthState;
  'auth:error': AppErrorShape;
  'launch:progress': LaunchProgress;
  /** Lignes de log regroupées (envoi toutes les ~100 ms pour ne pas saturer l'IPC). */
  'log:lines': LogLine[];
  'run:state': { projectId: string; state: RunState };
  'status:update': { projectId: string; status: ProjectStatus };
  'prompt:request': PromptRequest;
  'projects:changed': ProjectView[];
  'self:update': SelfUpdateEvent;
}

/** Liste exhaustive des méthodes invocables : `groupe.méthode`. */
export const INVOKE_CHANNELS = [
  'auth.state',
  'auth.start',
  'auth.cancel',
  'auth.logout',
  'projects.list',
  'projects.refresh',
  'projects.launch',
  'projects.stop',
  'projects.logs',
  'projects.clearLogs',
  'projects.checkAll',
  'projects.check',
  'projects.pull',
  'projects.getCustom',
  'projects.setCustom',
  'projects.clearCustom',
  'projects.pickClonePath',
  'projects.pickWorkdir',
  'projects.resetWorkdir',
  'projects.setInPortfolio',
  'projects.openInVsCode',
  'tools.list',
  'tools.update',
  'self.update',
  'portfolio.preview',
  'portfolio.write',
  'settings.get',
  'settings.setCloneDir',
  'settings.pickCloneDir',
  'settings.setNotifications',
  'settings.setClientId',
  'settings.setPortfolio',
  'prompt.respond',
  'openExternal',
] as const;

export type InvokeChannel = (typeof INVOKE_CHANNELS)[number];

export const EVENT_CHANNELS: (keyof RepoLaunchEvents)[] = [
  'auth:changed',
  'auth:error',
  'launch:progress',
  'log:lines',
  'run:state',
  'status:update',
  'prompt:request',
  'projects:changed',
  'self:update',
];

/** Enveloppe de réponse : conserve le code d'erreur à travers l'IPC. */
export type IpcResult<T = unknown> = { ok: true; value: T } | { ok: false; error: AppErrorShape };

export const ipcChannel = (name: string) => `rl:${name}`;

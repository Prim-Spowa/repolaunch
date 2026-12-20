/**
 * Point d'entrée Electron : fenêtre sécurisée, protocole `app://`, assemblage des services du
 * cœur et enregistrement de l'IPC. La logique métier est dans `core/` (testée sans Electron).
 */
import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BrowserWindow, app, dialog, ipcMain, net, protocol, session } from 'electron';
import { INVOKE_CHANNELS, ipcChannel, type RepoLaunchEvents } from '../shared/ipc-contract';
import { ElectronNotifier, SafeStorageSecretStore, createElectronUpdateEngine, openExternalSafe } from './adapters';
import { SelfUpdater, type UpdateEngine } from './core/update/selfUpdater';
import { AuthController } from './core/auth/authController';
import { TokenService } from './core/auth/tokenService';
import { NodeCommandExecutor } from './core/exec';
import { GitHubClient } from './core/github/githubClient';
import { GitRunner } from './core/git/gitRunner';
import { GodotInstaller } from './core/godot/godotInstaller';
import { DockerDaemon } from './core/prereqs/docker';
import { PrereqService } from './core/prereqs/prereqs';
import { ProjectService } from './core/projectService';
import { LaunchPipeline } from './core/runner/launchPipeline';
import { ProcessManager } from './core/runner/processManager';
import { LoggingTerminalLauncher, WindowsTerminalLauncher } from './core/runner/terminal';
import { UpdateChecker } from './core/status/updateChecker';
import { VsCodeOpener, findVsCode } from './core/tools/vscode';
import { ToolsService } from './core/tools/toolsService';
import { ProjectStore } from './core/store/projectStore';
import { SettingsStore } from './core/store/settingsStore';
import { createHandlers, invokeSafely } from './ipc/handlers';
import { LogBatcher } from './ipc/logBatcher';
import { PromptBroker } from './ipc/promptBroker';

const APP_ID = 'com.primspowa.repolaunch';
const APP_ORIGIN = 'app://repolaunch';
const DEV_URL = process.env['REPOLAUNCH_DEV_URL']; // ex. http://localhost:4200 (npm run dev)
const UI_DIR = join(__dirname, '..', 'ui', 'browser');

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://avatars.githubusercontent.com",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'none'",
].join('; ');

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
app.setAppUserModelId(APP_ID);

// Une seule instance : un second lancement remet simplement la fenêtre existante au premier plan.
const hasLock = app.requestSingleInstanceLock();
if (!hasLock) app.quit();

let mainWindow: BrowserWindow | null = null;

function send<E extends keyof RepoLaunchEvents>(event: E, payload: RepoLaunchEvents[E]): boolean {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  mainWindow.webContents.send(ipcChannel(event), payload);
  return true;
}

/** Sert l'interface Angular compilée sous `app://repolaunch/…`, sans sortir de UI_DIR. */
function registerAppProtocol(): void {
  protocol.handle('app', async (request) => {
    const url = new URL(request.url);
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    let file = normalize(join(UI_DIR, rel || 'index.html'));
    if (!file.startsWith(resolve(UI_DIR) + sep) && file !== resolve(UI_DIR)) {
      return new Response('Interdit', { status: 403 });
    }
    if (!existsSync(file) || rel === '') file = join(UI_DIR, 'index.html');
    const res = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(res.headers);
    headers.set('Content-Security-Policy', CSP);
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(res.body, { status: res.status, headers });
  });
}

function isTrustedSender(frameUrl: string | undefined): boolean {
  if (!frameUrl) return false;
  return frameUrl.startsWith(`${APP_ORIGIN}/`) || (!!DEV_URL && frameUrl.startsWith(DEV_URL));
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    title: 'RepoLaunch',
    icon: join(__dirname, 'icon.png'),
    backgroundColor: '#0f1115',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  // Aucune navigation ni nouvelle fenêtre : les liens externes partent dans le navigateur.
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafe(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!isTrustedSender(url)) {
      e.preventDefault();
      openExternalSafe(url);
    }
  });
  win.once('ready-to-show', () => win.show());
  void win.loadURL(DEV_URL ?? `${APP_ORIGIN}/index.html`);
  return win;
}

/** Crée le moteur electron-updater au premier usage. */
function lazyEngine(): UpdateEngine {
  let engine: UpdateEngine | null = null;
  const get = () => (engine ??= createElectronUpdateEngine());
  return {
    checkForUpdates: () => get().checkForUpdates(),
    downloadUpdate: () => get().downloadUpdate(),
    onProgress: (cb) => get().onProgress(cb),
    quitAndInstall: () => get().quitAndInstall(),
  };
}

function bootstrap(): void {
  const userData = app.getPath('userData');
  const exec = new NodeCommandExecutor();
  const settings = new SettingsStore(join(userData, 'settings.json'));
  const projects = new ProjectStore(join(userData, 'projects.json'));
  const http = (url: string, init?: RequestInit) => net.fetch(url, init);
  const prereqs = new PrereqService(exec);

  // La fabrique du rafraîchisseur est résolue à la demande (Client ID modifiable dans les paramètres).
  let refresher: Awaited<ReturnType<AuthController['deviceFlow']>> | null = null;
  const tokens = new TokenService(new SafeStorageSecretStore(join(userData, 'auth.bin')), () => refresher);
  const github = new GitHubClient(http, tokens);
  const git = new GitRunner(exec, tokens, { env: () => prereqs.env() });
  const pm = new ProcessManager();
  const prompts = new PromptBroker((req) => send('prompt:request', req));
  const logs = new LogBatcher((lines) => send('log:lines', lines));
  pm.on('line', (l) => logs.push(l));

  let projectService: ProjectService;
  const pipeline = new LaunchPipeline({
    git,
    projects,
    settings,
    pm,
    prereqs,
    docker: new DockerDaemon(exec, { env: () => prereqs.env() }),
    godot: new GodotInstaller({ cacheDir: join(userData, 'godot'), exec, http: (url) => net.fetch(url) }),
    terminal: process.platform === 'win32' ? new WindowsTerminalLauncher() : new LoggingTerminalLauncher((t) => console.log(t)),
    ui: {
      confirmPlan: (projectId, plan) => prompts.ask({ kind: 'confirmPlan', projectId, plan }),
      confirmInstall: (projectId, prereq) => prompts.ask({ kind: 'confirmInstall', projectId, prereq }),
    },
    openExternal: openExternalSafe,
    emitProgress: (p) => send('launch:progress', p),
    emitRunState: (projectId, state) => {
      projectService.setRunState(projectId, state);
      send('run:state', { projectId, state });
    },
  });
  projectService = new ProjectService({
    github,
    git,
    vscode: new VsCodeOpener(() => findVsCode(prereqs.env())),
    projects,
    settings,
    pm,
    pipeline: () => pipeline,
    checker: new UpdateChecker(git),
    notifier: new ElectronNotifier(() => mainWindow),
    emitStatus: (projectId, status) => send('status:update', { projectId, status }),
    appVersion: app.getVersion(),
    emitProjects: (list) => send('projects:changed', list),
  });

  /** Après connexion (ou au démarrage si déjà connecté) : liste puis vérification (US-31). */
  const loadProjects = async () => {
    try {
      send('projects:changed', await projectService.refresh());
      await projectService.checkAll();
    } catch {
      // Erreur visible côté UI lors de son propre appel à projects.refresh.
    }
  };

  const auth = new AuthController({
    settings,
    tokens,
    http,
    getUser: () => github.getUser(),
    openExternal: openExternalSafe,
    emit: (state) => {
      send('auth:changed', state);
      if (state.state === 'signedIn') void loadProjects();
    },
    emitError: (e) => send('auth:error', e),
  });
  const updateRefresher = async () => {
    try {
      refresher = await auth.deviceFlow();
    } catch {
      refresher = null;
    }
  };
  void updateRefresher();

  const tools = new ToolsService({
    exec,
    prereqs,
    projects: () => projectService.requirements(),
    findVsCode: () => findVsCode(prereqs.env()),
    godotVersions: () => readdir(join(userData, 'godot')).catch(() => [] as string[]),
  });

  const selfUpdater = new SelfUpdater({
    // Le moteur n'est créé qu'au premier clic, et seulement dans l'exécutable installé.
    engine: lazyEngine(),
    isPackaged: app.isPackaged,
    currentVersion: app.getVersion(),
    emit: (e) => send('self:update', e),
  });

  const handlers = createHandlers({
    auth,
    projects: projectService,
    tools,
    selfUpdater,
    pm,
    settings,
    prompts,
    pickFolder: async (opts) => {
      const res = await dialog.showOpenDialog(mainWindow!, {
        title: opts?.title ?? 'Dossier de clonage des projets',
        defaultPath: opts?.defaultPath,
        properties: ['openDirectory', 'createDirectory'],
      });
      return res.canceled ? null : (res.filePaths[0] ?? null);
    },
    openExternal: openExternalSafe,
    onSettingsChanged: () => void updateRefresher(),
  });
  for (const channel of INVOKE_CHANNELS) {
    ipcMain.handle(ipcChannel(channel), async (event, ...args) => {
      if (!isTrustedSender(event.senderFrame?.url)) {
        return { ok: false, error: { code: 'FORBIDDEN', message: 'Origine non autorisée.' } };
      }
      return invokeSafely(handlers[channel], args);
    });
  }

  mainWindow = createWindow();
  mainWindow.on('closed', () => {
    prompts.rejectAll();
    mainWindow = null;
  });
  mainWindow.webContents.once('did-finish-load', async () => {
    if ((await auth.state()).state === 'signedIn') void loadProjects();
  });

  // Fermeture : arrêt de tous les projets lancés (aucun processus orphelin).
  let quitting = false;
  app.on('before-quit', (e) => {
    if (quitting) return;
    e.preventDefault();
    quitting = true;
    void pm.stopAll().finally(() => app.quit());
  });
}

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.on('window-all-closed', () => app.quit());

void app.whenReady().then(() => {
  if (!hasLock) return;
  // Refuse toute demande de permission web (caméra, notifications web, etc.).
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  registerAppProtocol();
  bootstrap();
});

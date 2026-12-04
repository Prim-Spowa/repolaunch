import type { InvokeChannel, IpcResult } from '../../shared/ipc-contract';
import type { CustomCommands, Settings } from '../../shared/types';
import type { AuthController } from '../core/auth/authController';
import { AppError, toErrorShape } from '../core/errors';
import type { ProjectService } from '../core/projectService';
import type { ToolsService } from '../core/tools/toolsService';
import type { ToolId } from '../../shared/types';
import type { SelfUpdater } from '../core/update/selfUpdater';
import type { ProcessManager } from '../core/runner/processManager';
import type { SettingsStore } from '../core/store/settingsStore';
import type { PromptBroker } from './promptBroker';

export interface HandlerDeps {
  auth: AuthController;
  projects: ProjectService;
  tools?: ToolsService;
  selfUpdater?: SelfUpdater;
  pm: ProcessManager;
  settings: SettingsStore;
  prompts: PromptBroker;
  pickFolder(opts?: { title?: string; defaultPath?: string }): Promise<string | null>;
  openExternal(url: string): void;
  /** Appelé après une connexion ou une actualisation, pour relancer liste + vérification. */
  onSettingsChanged?(s: Settings): void;
}

type Handler = (...args: unknown[]) => Promise<unknown>;

/** Vérifie qu'un argument IPC est une chaîne non vide (le renderer n'est pas digne de confiance). */
function str(v: unknown, name = 'argument'): string {
  if (typeof v !== 'string' || v.length === 0 || v.length > 4096) throw new AppError('INVALID_INPUT', `${name} invalide.`);
  return v;
}

function optStr(v: unknown, name: string): string | undefined {
  return v === undefined || v === null ? undefined : str(v, name);
}

/** Table des handlers IPC, avec validation de chaque argument. */
export function createHandlers(d: HandlerDeps): Record<InvokeChannel, Handler> {
  return {
    'auth.state': () => d.auth.state(),
    'auth.start': () => d.auth.start(),
    'auth.cancel': async () => d.auth.cancel(),
    'auth.logout': () => d.auth.logout(),

    'projects.list': () => d.projects.list(),
    'projects.refresh': () => d.projects.refresh(),
    'projects.launch': (id) => d.projects.launch(str(id, 'Projet')),
    'projects.stop': (id) => d.projects.stop(str(id, 'Projet')),
    'projects.logs': async (id) => d.pm.getLogs(str(id, 'Projet')),
    'projects.clearLogs': async (id, channel) => d.pm.clearLogs(str(id, 'Projet'), optStr(channel, 'Console')),
    'projects.checkAll': () => d.projects.checkAll(),
    'projects.check': (id) => d.projects.checkOne(str(id, 'Projet')),
    'projects.pull': (id) => d.projects.pull(str(id, 'Projet')),
    'projects.getCustom': (id) => d.projects.getCustom(str(id, 'Projet')),
    'projects.setCustom': (id, custom) => d.projects.setCustom(str(id, 'Projet'), custom as CustomCommands),
    'projects.clearCustom': (id) => d.projects.clearCustom(str(id, 'Projet')),
    'projects.pickClonePath': async (id) => {
      const projectId = str(id, 'Projet');
      const { targetPath } = await d.projects.pathsOf(projectId);
      const dir = await d.pickFolder({ title: 'Emplacement du clone', defaultPath: targetPath });
      if (!dir) return false;
      await d.projects.setClonePath(projectId, dir);
      return true;
    },
    'projects.pickWorkdir': async (id) => {
      const projectId = str(id, 'Projet');
      const { runDir } = await d.projects.pathsOf(projectId);
      if (!runDir) throw new AppError('NOT_FOUND', "Ce projet n'est pas encore cloné : lance-le une première fois.");
      const dir = await d.pickFolder({ title: 'Dossier depuis lequel le projet est lancé', defaultPath: runDir });
      if (!dir) return false;
      await d.projects.setWorkdir(projectId, dir);
      return true;
    },
    'projects.resetWorkdir': (id) => d.projects.resetWorkdir(str(id, 'Projet')),
    'projects.setInPortfolio': (id, value) => {
      if (typeof value !== 'boolean') throw new AppError('INVALID_INPUT', 'Valeur invalide.');
      return d.projects.setInPortfolio(str(id, 'Projet'), value);
    },
    'projects.openInVsCode': (id) => d.projects.openInVsCode(str(id, 'Projet')),
    'tools.list': async () => {
      if (!d.tools) throw new AppError('NOT_FOUND', 'Panneau Outils indisponible.');
      return d.tools.list();
    },
    'tools.update': async (id) => {
      if (!d.tools) throw new AppError('NOT_FOUND', 'Panneau Outils indisponible.');
      if (!['git', 'node', 'docker', 'vscode'].includes(id as string)) throw new AppError('INVALID_INPUT', 'Outil inconnu.');
      return d.tools.update(id as ToolId);
    },
    'self.update': async () => {
      if (!d.selfUpdater) throw new AppError('UNSUPPORTED', 'Mise à jour indisponible.');
      return d.selfUpdater.install();
    },
    'portfolio.preview': () => d.projects.portfolioPreview(),
    'portfolio.write': () => d.projects.portfolioWrite(),

    'settings.get': () => d.settings.get(),
    'settings.setCloneDir': (dir) => d.settings.setCloneDir(str(dir, 'Dossier')),
    'settings.pickCloneDir': async () => {
      const dir = await d.pickFolder();
      return dir ? d.settings.setCloneDir(dir) : null;
    },
    'settings.setNotifications': (enabled) => {
      if (typeof enabled !== 'boolean') throw new AppError('INVALID_INPUT', 'Valeur invalide.');
      return d.settings.setNotifications(enabled);
    },
    'settings.setClientId': async (clientId) => {
      const s = await d.settings.setGithubClientId(str(clientId, 'Client ID'));
      d.onSettingsChanged?.(s);
      return s;
    },

    'settings.setPortfolio': (repo, file) =>
      d.settings.setPortfolio(typeof repo === 'string' ? repo : '', typeof file === 'string' ? file : ''),

    'prompt.respond': async (id, accepted) => d.prompts.respond(str(id, 'Demande'), accepted === true),
    openExternal: async (url) => d.openExternal(str(url, 'URL')),
  };
}

/** Exécute un handler et enveloppe le résultat (les erreurs gardent leur code à travers l'IPC). */
export async function invokeSafely(handler: Handler | undefined, args: unknown[]): Promise<IpcResult> {
  if (!handler) return { ok: false, error: { code: 'NOT_FOUND', message: 'Action inconnue.' } };
  try {
    return { ok: true, value: await handler(...args) };
  } catch (err) {
    return { ok: false, error: toErrorShape(err) };
  }
}

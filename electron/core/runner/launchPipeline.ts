import { copyFile } from 'node:fs/promises';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { LaunchProgress, LogLine, PlanView, PrereqRequirement, PrereqStatus, RepoSummary, RunState, StepView } from '../../../shared/types';
import { AppError } from '../errors';
import type { GitRunner } from '../git/gitRunner';
import type { PrereqService } from '../prereqs/prereqs';
import type { DockerDaemon } from '../prereqs/docker';
import type { GodotInstaller } from '../godot/godotInstaller';
import { loadProjectContext } from '../recipes/context';
import { resolvePlan } from '../recipes/registry';
import { planHash, toPlanView, type Plan, type PlanStep } from '../recipes/types';
import type { ProjectStore } from '../store/projectStore';
import type { SettingsStore } from '../store/settingsStore';
import { assertNotSelf, isSelfRepoName, SELF_LAUNCH_MESSAGE } from '../selfGuard';
import { detectLocalUrl, detectPortConflict } from './logs';
import type { ExitEvent, ProcessManager } from './processManager';
import type { TerminalLauncher } from './terminal';

/** Confirmations demandées à l'utilisateur (implémentées par l'UI via IPC). */
export interface LaunchUi {
  confirmPlan(projectId: string, plan: PlanView): Promise<boolean>;
  confirmInstall(projectId: string, prereq: PrereqStatus): Promise<boolean>;
}

export interface PipelineDeps {
  git: GitRunner;
  projects: ProjectStore;
  settings: SettingsStore;
  pm: ProcessManager;
  prereqs: Pick<PrereqService, 'check' | 'install' | 'env'>;
  docker: Pick<DockerDaemon, 'ensureRunning'>;
  godot: Pick<GodotInstaller, 'ensure'>;
  terminal: TerminalLauncher;
  ui: LaunchUi;
  openExternal(url: string): void;
  emitProgress(p: LaunchProgress): void;
  emitRunState(projectId: string, state: RunState): void;
  /** Délai avant ouverture d'une URL fixe (commandes personnalisées). */
  fixedUrlDelayMs?: number;
}

const PREP = 'préparation';

/** Vrai si `child` est `root` ou se trouve dessous (chemins absolus normalisés). */
export function isInside(root: string, child: string): boolean {
  const rel = relative(resolve(root), resolve(child));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * Dossier de lancement (US-42) : `<clone>/<workdir>`. Le sous-dossier doit exister et rester
 * dans le clone (protection contre un `projects.json` modifié à la main).
 */
export function runDirOf(cloneDir: string, workdir: string | undefined): string {
  if (!workdir) return cloneDir;
  const runDir = resolve(cloneDir, workdir);
  if (!isInside(cloneDir, runDir)) {
    throw new AppError('INVALID_INPUT', 'Le dossier de lancement doit se trouver dans le projet.');
  }
  if (!existsSync(runDir) || !statSync(runDir).isDirectory()) {
    throw new AppError('NOT_FOUND', `Le dossier de lancement « ${workdir} » n'existe plus dans le projet. Choisis-en un autre.`);
  }
  // Un lien symbolique (ou jonction Windows) ne doit pas faire sortir du projet.
  if (!isInside(realpathSync(cloneDir), realpathSync(runDir))) {
    throw new AppError('INVALID_INPUT', 'Le dossier de lancement doit se trouver dans le projet.');
  }
  return runDir;
}

/** Chemin du clone : celui mémorisé, sinon `<dossier de clonage>/<nom du dépôt>`. */
export function clonePath(cloneDir: string, repo: RepoSummary, remembered?: string): string {
  if (remembered) return remembered;
  const dest = resolve(cloneDir, repo.name);
  // Garde-fou : un nom de dépôt ne doit pas sortir du dossier de clonage.
  if (!dest.startsWith(resolve(cloneDir) + sep)) throw new AppError('INVALID_INPUT', 'Nom de dépôt invalide.');
  return dest;
}

/**
 * Pipeline « Lancer » (ST-06) : prérequis Git → clone → détection → confirmation du plan →
 * prérequis → préparation → lancement. Chaque étape est visible ; la première erreur arrête tout.
 */
export class LaunchPipeline {
  private readonly active = new Set<string>();
  private readonly cancelled = new Set<string>();

  constructor(private readonly d: PipelineDeps) {
    // État d'exécution quand les services s'arrêtent d'eux-mêmes ou via Stop.
    d.pm.on('exit', (e: ExitEvent) => {
      if (this.active.has(e.projectId) || d.pm.hasServices(e.projectId)) return;
      d.emitRunState(e.projectId, e.stopped || e.code === 0 ? 'stopped' : 'failed');
    });
  }

  isPreparing(projectId: string): boolean {
    return this.active.has(projectId);
  }

  /** Bouton Stop (US-18) : interrompt la préparation en cours et arrête tous les processus. */
  async stop(projectId: string): Promise<void> {
    if (this.active.has(projectId)) this.cancelled.add(projectId);
    await this.d.pm.stop(projectId);
    if (!this.active.has(projectId)) this.d.emitRunState(projectId, 'stopped');
  }

  async launch(repo: RepoSummary): Promise<void> {
    const id = repo.id;
    // US-43 : RepoLaunch ne se relance jamais lui-même (avant même de cloner).
    if (isSelfRepoName(repo.name)) throw new AppError('SELF_LAUNCH', SELF_LAUNCH_MESSAGE);
    if (this.active.has(id) || this.d.pm.hasServices(id)) {
      throw new AppError('ALREADY_RUNNING', 'Ce projet est déjà en cours.');
    }
    this.active.add(id);
    this.cancelled.delete(id);
    this.d.pm.clearLogs(id);
    this.d.emitRunState(id, 'preparing');
    const steps: StepView[] = [
      { id: 'git', label: 'Vérification de Git', state: 'pending' },
      { id: 'clone', label: 'Récupération du projet', state: 'pending' },
      { id: 'detect', label: 'Détection du type de projet', state: 'pending' },
    ];
    const emit = () => this.d.emitProgress({ projectId: id, steps: steps.map((s) => ({ ...s })) });
    let current: StepView | undefined;
    const begin = (stepId: string) => {
      current = steps.find((s) => s.id === stepId)!;
      current.state = 'running';
      emit();
    };
    const end = (state: 'done' | 'skipped' = 'done') => {
      current!.state = state;
      emit();
    };
    emit();

    let servicesStarted = false;
    try {
      // 1. Git : indispensable avant le clone.
      begin('git');
      await this.ensurePrereq(id, { id: 'git', reason: 'Cloner et mettre à jour le projet.' });
      end();

      // 2. Clone si nécessaire.
      begin('clone');
      const settings = await this.d.settings.get();
      const state = await this.d.projects.get(id);
      const dir = clonePath(settings.cloneDir, repo, state.localPath);
      if (existsSync(join(dir, '.git'))) {
        end('skipped');
      } else {
        this.d.pm.system(id, PREP, `Clonage de ${repo.id} dans ${dir}…`);
        await this.d.git.clone(repo.cloneUrl, dir);
        end();
      }
      await this.d.projects.patch(id, { localPath: dir });

      // 3. Détection + plan.
      begin('detect');
      const rootCtx = loadProjectContext(dir, repo.name);
      assertNotSelf(repo.name, rootCtx);
      const runDir = runDirOf(dir, state.workdir);
      if (runDir !== dir) this.d.pm.system(id, PREP, `Lancement depuis le sous-dossier « ${state.workdir} ».`);
      const plan = resolvePlan(runDir === dir ? rootCtx : loadProjectContext(runDir, repo.name), state.custom);
      if (!plan.supported) throw new AppError('UNSUPPORTED', plan.unsupportedReason ?? 'Type de projet non supporté.');
      current!.label = `Type détecté : ${plan.recipeLabel}`;
      end();

      // US-14 : confirmation du plan avant la première exécution (ou s'il a changé).
      const hash = planHash(plan);
      if (state.planHash !== hash) {
        const ok = await this.d.ui.confirmPlan(id, toPlanView(plan));
        if (!ok) throw new AppError('CANCELLED', 'Lancement annulé.');
        await this.d.projects.patch(id, { planHash: hash });
      }

      // Étapes connues à partir du plan.
      const others = plan.prerequisites.filter((p) => p.id !== 'git');
      if (others.length) steps.push({ id: 'prereqs', label: 'Vérification des prérequis', state: 'pending' });
      for (const s of plan.steps) steps.push({ id: `step:${s.id}`, label: s.label, state: 'pending' });
      steps.push({ id: 'launch', label: 'Lancement', state: 'pending' });
      emit();

      // 4. Prérequis.
      if (others.length) {
        begin('prereqs');
        for (const req of others) await this.ensurePrereq(id, req);
        end();
      }

      // 5. Préparation.
      const env = { ...this.d.prereqs.env(), BROWSER: 'none' };
      for (const step of plan.steps) {
        this.throwIfStopped(id);
        begin(`step:${step.id}`);
        const skipped = await this.runPlanStep(id, step, runDir, env, state.setupDone === true);
        end(skipped ? 'skipped' : 'done');
      }

      // 6. Lancement.
      this.throwIfStopped(id);
      begin('launch');
      const launchStep = current!;
      end();
      servicesStarted = this.startProcesses(id, plan, runDir, env, (msg) => {
        launchStep.state = 'failed';
        launchStep.error = msg;
        emit();
      });
    } catch (err) {
      const e = err instanceof AppError ? err : new AppError('STEP_FAILED', err instanceof Error ? err.message : String(err));
      const stopped = e.code === 'CANCELLED' || this.cancelled.has(id);
      if (current && current.state === 'running') {
        current.state = 'failed';
        current.error = stopped ? 'Interrompu.' : e.message;
        emit();
      }
      this.d.pm.system(id, PREP, stopped ? 'Lancement interrompu.' : `Échec : ${e.message}`);
      this.active.delete(id);
      this.cancelled.delete(id);
      this.d.emitRunState(id, stopped ? 'stopped' : 'failed');
      // Un Stop pendant la préparation n'est pas une erreur ; un refus du plan l'est (code CANCELLED).
      if (!stopped || e.code === 'CANCELLED') throw e;
      return;
    }
    this.active.delete(id);
    this.cancelled.delete(id);
    this.d.emitRunState(id, servicesStarted ? 'running' : 'stopped');
  }

  /** Vérifie un prérequis ; s'il manque, demande confirmation puis l'installe (US-27). */
  private async ensurePrereq(projectId: string, req: PrereqRequirement): Promise<void> {
    let status = await this.d.prereqs.check(req);
    if (status.ok) return;
    this.d.pm.system(projectId, PREP, `${status.label} ${status.installed ? `${status.version} incompatible (${status.requiredRange})` : 'absent'}.`);
    const accepted = await this.d.ui.confirmInstall(projectId, status);
    if (!accepted) {
      throw new AppError('PREREQ_REFUSED', `${status.label} est nécessaire. Installation manuelle : ${status.manualUrl}`);
    }
    this.d.pm.system(projectId, PREP, `Installation de ${status.label}… (${status.installCommand})`);
    await this.d.prereqs.install(req.id);
    status = await this.d.prereqs.check(req);
    if (!status.ok) {
      throw new AppError(
        'PREREQ_FAILED',
        `${status.label} n'est toujours pas disponible après l'installation${status.heavy?.reboot ? ' (un redémarrage du PC est peut-être nécessaire)' : ''}. ` +
          `Installation manuelle : ${status.manualUrl}`,
      );
    }
    this.d.pm.system(projectId, PREP, `${status.label} ${status.version} installé.`);
  }

  /** Exécute une étape de préparation. Renvoie vrai si elle a été sautée. */
  private async runPlanStep(projectId: string, step: PlanStep, dir: string, env: NodeJS.ProcessEnv, setupDone: boolean): Promise<boolean> {
    switch (step.type) {
      case 'copyFile': {
        const to = join(dir, step.to);
        if (existsSync(to)) return true;
        await copyFile(join(dir, step.from), to);
        this.d.pm.system(projectId, PREP, `${step.to} créé à partir de ${step.from}.`);
        return false;
      }
      case 'ensureGodot':
        // Les étapes suivantes et le jeu lisent le chemin dans GODOT_BIN.
        env['GODOT_BIN'] = await this.d.godot.ensure(step.version, (m) => this.d.pm.system(projectId, PREP, m));
        return false;
      case 'ensureDocker':
        await this.d.docker.ensureRunning((m) => this.d.pm.system(projectId, PREP, m));
        return false;
      case 'shell': {
        if (step.once && setupDone) return true;
        const code = await this.d.pm.runStep(projectId, PREP, step.command, { cwd: dir, env });
        this.throwIfStopped(projectId);
        if (code !== 0) {
          throw new AppError('STEP_FAILED', `« ${step.command} » a échoué (code ${code}). Consulte la console « ${PREP} ».`);
        }
        if (step.once) await this.d.projects.patch(projectId, { setupDone: true });
        return false;
      }
    }
  }

  /** Démarre les processus ; renvoie vrai si au moins un service suivi tourne. */
  private startProcesses(
    projectId: string,
    plan: Plan,
    dir: string,
    env: NodeJS.ProcessEnv,
    failLaunch: (msg: string) => void,
  ): boolean {
    const services = plan.processes.filter((p) => p.kind === 'service');
    for (const p of plan.processes.filter((p) => p.kind === 'terminal')) {
      this.d.terminal.open(dir, p.command, env);
      this.d.pm.system(projectId, PREP, 'Terminal PowerShell ouvert dans le dossier du projet.');
    }
    if (services.length === 0) return false;

    const channels = new Set(services.map((s) => s.name));
    let urlOpened = false;
    const onLine = (l: LogLine) => {
      if (l.projectId !== projectId || !channels.has(l.channel) || l.stream === 'system') return;
      const conflict = detectPortConflict(l.text);
      if (conflict) {
        this.d.pm.system(projectId, l.channel, conflict);
        failLaunch(conflict);
      }
      if (!urlOpened && plan.openUrl === 'auto') {
        const url = detectLocalUrl(l.text);
        if (url) {
          urlOpened = true;
          this.d.pm.system(projectId, l.channel, `Ouverture de ${url} dans le navigateur.`);
          this.d.openExternal(url);
        }
      }
    };
    const onExit = (e: ExitEvent) => {
      if (e.projectId === projectId && !this.d.pm.hasServices(projectId)) {
        this.d.pm.off('line', onLine);
        this.d.pm.off('exit', onExit);
      }
    };
    this.d.pm.on('line', onLine);
    this.d.pm.on('exit', onExit);

    for (const s of services) this.d.pm.startService(projectId, s.name, s.command, { cwd: dir, env });

    if (typeof plan.openUrl === 'string' && plan.openUrl !== 'auto') {
      const url = plan.openUrl;
      setTimeout(() => {
        if (this.d.pm.hasServices(projectId)) this.d.openExternal(url);
      }, this.d.fixedUrlDelayMs ?? 3000);
    }
    return true;
  }

  private throwIfStopped(projectId: string): void {
    if (this.cancelled.has(projectId)) throw new AppError('STEP_FAILED', 'Interrompu.');
  }
}

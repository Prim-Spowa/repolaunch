import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import treeKill from 'tree-kill';
import type { LogLine } from '../../../shared/types';
import { LineSplitter, LogBuffer } from './logs';

export type SpawnFn = (command: string, opts: SpawnOptions) => ChildProcess;
export type KillFn = (pid: number, signal: string, cb: (err?: Error) => void) => void;

export interface RunOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
}

interface Running {
  child: ChildProcess;
  kind: 'service' | 'step';
  exited: Promise<number>;
}

export interface ExitEvent {
  projectId: string;
  channel: string;
  code: number;
  /** Vrai si l'arrêt a été demandé (bouton Stop) : ce n'est pas un échec. */
  stopped: boolean;
}

/** Lance une commande via le shell (nécessaire pour `npm.cmd` sous Windows). */
const defaultSpawn: SpawnFn = (command, opts) => nodeSpawn(command, { ...opts, shell: true });

/**
 * Gère les processus de chaque projet (ST-06) :
 * - étapes de préparation exécutées jusqu'au bout (`runStep`) ;
 * - services longs (`startService`) ;
 * - journaux par console, tampon borné ;
 * - arrêt de l'arbre complet de processus (`stop`), plusieurs projets en parallèle.
 *
 * Événements : `line` (LogLine), `exit` (ExitEvent).
 */
export class ProcessManager extends EventEmitter {
  private readonly running = new Map<string, Map<string, Running>>();
  private readonly logs = new Map<string, Map<string, LogBuffer>>();
  private readonly stopping = new Set<string>();

  constructor(
    private readonly spawnFn: SpawnFn = defaultSpawn,
    private readonly killFn: KillFn = treeKill,
  ) {
    super();
  }

  /** Écrit un message de RepoLaunch dans une console. */
  system(projectId: string, channel: string, text: string): void {
    this.record({ projectId, channel, stream: 'system', text });
  }

  /** Exécute une commande jusqu'à sa fin ; renvoie son code de sortie. */
  runStep(projectId: string, channel: string, command: string, opts: RunOptions): Promise<number> {
    this.system(projectId, channel, `> ${command}`);
    return this.start(projectId, channel, command, opts, 'step').exited;
  }

  /** Démarre un service long (serveur de dev, worker). */
  startService(projectId: string, channel: string, command: string, opts: RunOptions): void {
    this.system(projectId, channel, `> ${command}`);
    this.start(projectId, channel, command, opts, 'service');
  }

  /** Vrai si au moins un processus du projet est encore actif. */
  isRunning(projectId: string): boolean {
    return (this.running.get(projectId)?.size ?? 0) > 0;
  }

  hasServices(projectId: string): boolean {
    return [...(this.running.get(projectId)?.values() ?? [])].some((r) => r.kind === 'service');
  }

  /** Vrai entre un appel à `stop` et la fin de l'arrêt (le pipeline s'en sert pour s'interrompre). */
  isStopping(projectId: string): boolean {
    return this.stopping.has(projectId);
  }

  /**
   * Arrête tous les processus du projet et leurs descendants (US-18).
   * SIGTERM (taskkill /T /F sous Windows), puis SIGKILL après `graceMs` si nécessaire.
   */
  async stop(projectId: string, graceMs = 5000): Promise<void> {
    const procs = [...(this.running.get(projectId)?.values() ?? [])];
    if (procs.length === 0) return;
    this.stopping.add(projectId);
    try {
      await Promise.all(
        procs.map(async (p) => {
          if (p.child.pid === undefined) return;
          await this.kill(p.child.pid, 'SIGTERM');
          const done = await Promise.race([p.exited.then(() => true), delay(graceMs).then(() => false)]);
          if (!done) await this.kill(p.child.pid, 'SIGKILL');
          await p.exited;
        }),
      );
    } finally {
      this.stopping.delete(projectId);
    }
  }

  async stopAll(): Promise<void> {
    await Promise.all([...this.running.keys()].map((id) => this.stop(id)));
  }

  getLogs(projectId: string): Record<string, LogLine[]> {
    const out: Record<string, LogLine[]> = {};
    for (const [channel, buf] of this.logs.get(projectId) ?? []) out[channel] = buf.lines();
    return out;
  }

  clearLogs(projectId: string, channel?: string): void {
    const bufs = this.logs.get(projectId);
    if (!bufs) return;
    if (channel) bufs.get(channel)?.clear();
    else bufs.forEach((b) => b.clear());
  }

  private start(projectId: string, channel: string, command: string, opts: RunOptions, kind: Running['kind']): Running {
    const child = this.spawnFn(command, {
      cwd: opts.cwd,
      env: opts.env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out = new LineSplitter((text) => this.record({ projectId, channel, stream: 'stdout', text }));
    const err = new LineSplitter((text) => this.record({ projectId, channel, stream: 'stderr', text }));
    child.stdout?.setEncoding('utf8').on('data', (d: string) => out.push(d));
    child.stderr?.setEncoding('utf8').on('data', (d: string) => err.push(d));

    const exited = new Promise<number>((resolve) => {
      let settled = false;
      const finish = (code: number) => {
        if (settled) return;
        settled = true;
        out.flush();
        err.flush();
        this.running.get(projectId)?.delete(channel);
        if (this.running.get(projectId)?.size === 0) this.running.delete(projectId);
        const stopped = this.stopping.has(projectId);
        this.system(projectId, channel, stopped ? 'Arrêté.' : `Terminé (code ${code}).`);
        this.emit('exit', { projectId, channel, code, stopped } satisfies ExitEvent);
        resolve(code);
      };
      child.on('error', (e) => {
        this.system(projectId, channel, `Impossible de lancer la commande : ${e.message}`);
        finish(-1);
      });
      child.on('close', (code, signal) => finish(code ?? (signal ? 1 : 0)));
    });

    let procs = this.running.get(projectId);
    if (!procs) this.running.set(projectId, (procs = new Map()));
    const entry: Running = { child, kind, exited };
    procs.set(channel, entry);
    return entry;
  }

  private record(line: LogLine): void {
    let bufs = this.logs.get(line.projectId);
    if (!bufs) this.logs.set(line.projectId, (bufs = new Map()));
    let buf = bufs.get(line.channel);
    if (!buf) bufs.set(line.channel, (buf = new LogBuffer()));
    buf.push(line);
    this.emit('line', line);
  }

  private kill(pid: number, signal: string): Promise<void> {
    return new Promise((resolve) => this.killFn(pid, signal, () => resolve()));
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

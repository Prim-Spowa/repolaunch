import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { AppError } from '../errors';
import type { CommandExecutor } from '../exec';

export interface DockerDaemonOptions {
  platform?: NodeJS.Platform;
  env?: () => NodeJS.ProcessEnv;
  /** Lance l'application Docker Desktop (injectable pour les tests). */
  launchDesktop?: (exePath: string) => void;
  desktopPath?: () => string | null;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
  pollMs?: number;
}

/** Chemin standard de Docker Desktop sous Windows. */
export function defaultDesktopPath(env = process.env): string | null {
  const candidates = [env['ProgramFiles'], env['ProgramW6432'], 'C:\\Program Files']
    .filter((d): d is string => !!d)
    .map((d) => join(d, 'Docker', 'Docker', 'Docker Desktop.exe'));
  return candidates.find((p) => existsSync(p)) ?? null;
}

/**
 * S'assure que le moteur Docker répond (ST-11) : sinon démarre Docker Desktop et attend
 * `docker info` (120 s par défaut).
 */
export class DockerDaemon {
  private readonly o: Required<DockerDaemonOptions>;

  constructor(
    private readonly exec: CommandExecutor,
    opts: DockerDaemonOptions = {},
  ) {
    this.o = {
      platform: opts.platform ?? process.platform,
      env: opts.env ?? (() => process.env),
      launchDesktop:
        opts.launchDesktop ??
        ((exe) => spawn(exe, [], { detached: true, stdio: 'ignore', windowsHide: false }).unref()),
      desktopPath: opts.desktopPath ?? (() => defaultDesktopPath()),
      sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
      now: opts.now ?? Date.now,
      timeoutMs: opts.timeoutMs ?? 120_000,
      pollMs: opts.pollMs ?? 3_000,
    };
  }

  async isRunning(): Promise<boolean> {
    const res = await this.exec.run('docker', ['info', '--format', '{{.ServerVersion}}'], { env: this.o.env(), timeoutMs: 20_000 });
    return res.code === 0 && res.stdout.trim().length > 0;
  }

  async ensureRunning(log: (msg: string) => void = () => undefined): Promise<void> {
    if (await this.isRunning()) return;
    if (this.o.platform !== 'win32') {
      throw new AppError('DOCKER_UNAVAILABLE', 'Le moteur Docker ne répond pas. Démarre Docker puis relance.');
    }
    const exe = this.o.desktopPath();
    if (!exe) {
      throw new AppError('DOCKER_UNAVAILABLE', 'Docker Desktop est introuvable. Installe-le ou démarre-le, puis relance.');
    }
    log('Docker ne répond pas : démarrage de Docker Desktop…');
    this.o.launchDesktop(exe);
    const deadline = this.o.now() + this.o.timeoutMs;
    while (this.o.now() < deadline) {
      await this.o.sleep(this.o.pollMs);
      if (await this.isRunning()) {
        log('Docker est prêt.');
        return;
      }
    }
    throw new AppError(
      'DOCKER_UNAVAILABLE',
      "Docker Desktop n'a pas démarré à temps. S'il vient d'être installé, un redémarrage du PC peut être nécessaire.",
    );
  }
}

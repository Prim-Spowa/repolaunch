import semver from 'semver';
import type { HeavyInstallInfo, PrereqId, PrereqRequirement, PrereqStatus } from '../../../shared/types';
import { AppError } from '../errors';
import type { CommandExecutor } from '../exec';

interface PrereqDef {
  label: string;
  wingetId: string;
  manualUrl: string;
  command: [string, string[]];
  /** Version minimale imposée par RepoLaunch lui-même (ex. Git ≥ 2.31 pour GIT_CONFIG_COUNT). */
  minimum?: string;
  heavy: HeavyInstallInfo | null;
}

export const PREREQS: Record<PrereqId, PrereqDef> = {
  git: {
    label: 'Git',
    wingetId: 'Git.Git',
    manualUrl: 'https://git-scm.com/download/win',
    command: ['git', ['--version']],
    minimum: '>=2.31.0',
    heavy: null,
  },
  node: {
    label: 'Node.js (LTS)',
    wingetId: 'OpenJS.NodeJS.LTS',
    manualUrl: 'https://nodejs.org/fr/download',
    command: ['node', ['--version']],
    heavy: null,
  },
  java: {
    label: 'Java (JDK 21)',
    wingetId: 'EclipseAdoptium.Temurin.21.JDK',
    manualUrl: 'https://adoptium.net/temurin/releases/?version=21',
    command: ['java', ['-version']], // affiche sa version sur stderr, lue par `check`
    heavy: null,
  },
  docker: {
    label: 'Docker Desktop',
    wingetId: 'Docker.DockerDesktop',
    manualUrl: 'https://docs.docker.com/desktop/setup/install/windows-install/',
    command: ['docker', ['--version']],
    heavy: {
      admin: true,
      reboot: true,
      sizeMb: 2000,
      note:
        'Docker Desktop demande les droits administrateur (fenêtre Windows de confirmation), active WSL 2 et ' +
        'peut nécessiter un redémarrage du PC. Après le redémarrage, relance simplement le projet : la préparation reprendra.',
    },
  },
};

export function wingetArgs(verb: 'install' | 'upgrade', id: string): string[] {
  return [verb, '--id', id, '-e', '--silent', '--accept-source-agreements', '--accept-package-agreements', '--disable-interactivity'];
}

/** Extrait « 2.43.0 » de « git version 2.43.0.windows.1 », « v22.11.0 », « Docker version 27.3.1, build… ». */
export function parseVersion(output: string): string | null {
  const m = /(\d+\.\d+(?:\.\d+)?)/.exec(output);
  return m ? (semver.coerce(m[1])?.version ?? null) : null;
}

/** Fusionne deux PATH en supprimant les doublons (insensible à la casse, comme Windows). */
export function mergePath(first: string, second: string, sep = ';'): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of [...first.split(sep), ...second.split(sep)]) {
    const key = p.trim().replace(/[\\/]+$/, '').toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(p.trim());
  }
  return out.join(sep);
}

/**
 * Détecte et installe les prérequis (US-27, ST-08).
 * L'installation passe par winget et n'a lieu qu'après confirmation (décidée par le pipeline).
 */
export class PrereqService {
  private refreshedPath: string | null = null;

  constructor(
    private readonly exec: CommandExecutor,
    private readonly platform: NodeJS.Platform = process.platform,
    private readonly baseEnv: () => NodeJS.ProcessEnv = () => ({ ...process.env }),
  ) {}

  /** Environnement à utiliser pour toutes les commandes, avec le PATH relu après installation. */
  env(): NodeJS.ProcessEnv {
    const env = this.baseEnv();
    if (!this.refreshedPath) return env;
    // Sous Windows la variable s'appelle souvent « Path » : on garde la casse existante.
    const key = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
    env[key] = mergePath(this.refreshedPath, env[key] ?? '', this.platform === 'win32' ? ';' : ':');
    return env;
  }

  async check(req: PrereqRequirement): Promise<PrereqStatus> {
    const def = PREREQS[req.id];
    const [file, args] = def.command;
    const res = await this.exec.run(file, args, { env: this.env(), timeoutMs: 30_000 });
    const version = res.code === 0 ? parseVersion(res.stdout || res.stderr) : null;
    const ranges = [def.minimum, req.range].filter((r): r is string => !!r);
    const ok = !!version && ranges.every((r) => semver.satisfies(version, r));
    return {
      id: req.id,
      label: def.label,
      installed: !!version,
      version,
      ok,
      requiredRange: ranges.length ? ranges.join(' ') : null,
      reason: req.reason,
      installCommand: `winget install --id ${def.wingetId} -e`,
      manualUrl: def.manualUrl,
      heavy: def.heavy,
    };
  }

  /** Installe (ou met à jour) le prérequis via winget, puis relit le PATH. */
  async install(id: PrereqId): Promise<void> {
    const def = PREREQS[id];
    await this.wingetInstall(def.wingetId, def.label, def.manualUrl);
  }

  /**
   * Installe (ou met à jour) un paquet winget, puis relit le PATH. Utilisé par le lancement
   * (prérequis manquant) et par le panneau Outils (US-46).
   * @param preferUpgrade vrai si l'outil est déjà installé : `upgrade` d'abord, `install` en secours.
   */
  async wingetInstall(wingetId: string, label: string, manualUrl: string, preferUpgrade = false): Promise<void> {
    if (this.platform !== 'win32') {
      throw new AppError('PREREQ_FAILED', `Installation automatique disponible uniquement sous Windows. Installe ${label} : ${manualUrl}`);
    }
    const winget = await this.exec.run('winget', ['--version'], { env: this.env(), timeoutMs: 30_000 });
    if (winget.code !== 0) {
      throw new AppError(
        'PREREQ_FAILED',
        `winget est introuvable. Installe « App Installer » depuis le Microsoft Store (https://aka.ms/getwinget), ou installe ${label} manuellement : ${manualUrl}`,
      );
    }
    const [first, fallback] = preferUpgrade ? (['upgrade', 'install'] as const) : (['install', 'upgrade'] as const);
    const res = await this.exec.run('winget', wingetArgs(first, wingetId), { env: this.env(), timeoutMs: 30 * 60_000 });
    if (res.code !== 0) {
      // Déjà installé (install) ou absent de la liste des mises à jour (upgrade) : l'autre verbe.
      await this.exec.run('winget', wingetArgs(fallback, wingetId), { env: this.env(), timeoutMs: 30 * 60_000 });
    }
    await this.refreshPath();
  }

  /** Relit le PATH machine + utilisateur depuis le registre (le processus ne voit pas les changements). */
  async refreshPath(): Promise<void> {
    if (this.platform !== 'win32') return;
    const res = await this.exec.run(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', "[Environment]::GetEnvironmentVariable('Path','Machine'); [Environment]::GetEnvironmentVariable('Path','User')"],
      { timeoutMs: 30_000 },
    );
    if (res.code === 0) {
      this.refreshedPath = res.stdout.split(/\r?\n/).filter(Boolean).join(';');
    }
  }
}

import semver from 'semver';
import type { PrereqId, ToolId, ToolInfo } from '../../../shared/types';
import { AppError } from '../errors';
import type { CommandExecutor } from '../exec';
import { PREREQS, parseVersion, type PrereqService } from '../prereqs/prereqs';
import { vscodeVersion } from './vscode';

/** Ce que le panneau Outils doit savoir d'un projet cloné. */
export interface ProjectRequirements {
  id: string;
  name: string;
  running: boolean;
  prerequisites: ToolRequirement[];
}

/** Besoin d'un projet : un prérequis de lancement (Git, Node…) ou un outil que RepoLaunch gère (Godot, Java). */
export interface ToolRequirement {
  id: ToolId;
  range?: string;
  reason: string;
}

interface ToolDef {
  label: string;
  /** Identifiant winget ; null pour un outil qui n'est pas mis à jour par winget (Godot). */
  wingetId: string | null;
  manualUrl: string;
  note?: string;
}

export const TOOLS: Record<ToolId, ToolDef> = {
  git: { label: PREREQS.git.label, wingetId: PREREQS.git.wingetId, manualUrl: PREREQS.git.manualUrl },
  node: { label: 'Node.js', wingetId: PREREQS.node.wingetId, manualUrl: PREREQS.node.manualUrl },
  java: { label: PREREQS.java.label, wingetId: PREREQS.java.wingetId, manualUrl: PREREQS.java.manualUrl },
  docker: { label: PREREQS.docker.label, wingetId: PREREQS.docker.wingetId, manualUrl: PREREQS.docker.manualUrl },
  vscode: { label: 'VS Code', wingetId: 'Microsoft.VisualStudioCode', manualUrl: 'https://code.visualstudio.com/download' },
  godot: {
    label: 'Godot',
    wingetId: null,
    manualUrl: 'https://godotengine.org/download',
    note: 'RepoLaunch télécharge lui-même la version exacte demandée par chaque projet (vérifiée par empreinte) : aucune mise à jour manuelle.',
  },
};

const TOOL_ORDER: ToolId[] = ['git', 'node', 'java', 'docker', 'godot', 'vscode'];

export interface WingetEntry {
  version: string | null;
  available: string | null;
}

/**
 * Lit la ligne d'un paquet dans la sortie de `winget list --id <ID> -e`.
 * Les colonnes (Nom, ID, Version, [Disponible], Source) sont repérées par la POSITION des mots de
 * l'en-tête au-dessus de la ligne de tirets : ça marche quelle que soit la langue de Windows.
 */
export function parseWingetList(output: string, wingetId: string): WingetEntry | null {
  // winget affiche une animation de progression avec des \r : on garde le dernier état de chaque ligne.
  const lines = output.split('\n').map((l) => l.replace(/\r$/, '').split('\r').pop() ?? '');
  const dash = lines.findIndex((l) => /^-{10,}\s*$/.test(l));
  if (dash < 1) return null;
  const header = lines[dash - 1]!;
  const starts: number[] = [];
  for (let i = 0; i < header.length; i++) {
    if (header[i] !== ' ' && (i === 0 || header[i - 1] === ' ')) starts.push(i);
  }
  if (starts.length < 4) return null;
  const row = lines.slice(dash + 1).find((l) => l.toLowerCase().includes(wingetId.toLowerCase()));
  if (!row) return null;
  const cols = starts.map((s, k) => row.slice(s, starts[k + 1]).trim());
  const clean = (v: string | undefined) => (v && v !== '' && v !== '<' && !/^unknown$/i.test(v) ? v : null);
  return {
    version: clean(cols[2]),
    available: starts.length >= 5 ? clean(cols[3]) : null,
  };
}

/** Une version proposée par winget est-elle compatible avec la plage demandée par un projet ? */
export function compatible(version: string | null, range: string | undefined): boolean | null {
  if (!range || !version) return null;
  const v = semver.coerce(version);
  return v ? semver.satisfies(v, range) : null;
}

export interface ToolsDeps {
  exec: CommandExecutor;
  prereqs: Pick<PrereqService, 'check' | 'env' | 'wingetInstall'>;
  projects(): Promise<ProjectRequirements[]>;
  findVsCode(): string | null;
  /** Étiquettes des versions de Godot déjà téléchargées par RepoLaunch (ex. « 4.7.2-stable »). */
  godotVersions?(): Promise<string[]>;
  platform?: NodeJS.Platform;
}

/**
 * Panneau Outils (US-45, US-46) : versions installées, mises à jour disponibles (winget),
 * projets qui dépendent de chaque outil et compatibilité avec la nouvelle version.
 */
export class ToolsService {
  constructor(private readonly d: ToolsDeps) {}

  async list(): Promise<ToolInfo[]> {
    const projects = await this.d.projects();
    return Promise.all(TOOL_ORDER.map((id) => this.inspect(id, projects)));
  }

  /** Met à jour (ou installe) un outil, après confirmation côté UI ; refusé si un projet impacté tourne. */
  async update(id: ToolId): Promise<ToolInfo[]> {
    const def = TOOLS[id];
    if (!def) throw new AppError('INVALID_INPUT', 'Outil inconnu.');
    if (!def.wingetId) throw new AppError('UNSUPPORTED', def.note ?? `${def.label} n'est pas mis à jour par winget.`);
    const projects = await this.d.projects();
    const busy = impactedBy(id, projects).filter((p) => p.running);
    if (busy.length > 0) {
      throw new AppError(
        'ALREADY_RUNNING',
        `Arrête d'abord ${busy.map((p) => p.name).join(', ')} : ${busy.length > 1 ? 'ils utilisent' : 'il utilise'} ${def.label}.`,
      );
    }
    const current = await this.inspect(id, projects);
    await this.d.prereqs.wingetInstall(def.wingetId, def.label, def.manualUrl, current.installed);
    return this.list();
  }

  private async inspect(id: ToolId, projects: ProjectRequirements[]): Promise<ToolInfo> {
    const def = TOOLS[id];
    const [local, winget] = await Promise.all([this.localVersion(id), def.wingetId ? this.wingetEntry(def.wingetId) : null]);
    const version = local.version ?? winget?.version ?? null;
    const available = winget?.available ?? null;
    return {
      id,
      label: def.label,
      installed: local.version !== null,
      version,
      details: local.details,
      available,
      updateKnown: winget !== null,
      updatable: def.wingetId !== null,
      note: def.note ?? null,
      manualUrl: def.manualUrl,
      installCommand: def.wingetId ? `winget ${local.version ? 'upgrade' : 'install'} --id ${def.wingetId} -e` : '',
      impacted: impactedBy(id, projects).map((p) => {
        const range = p.prerequisites.find((r) => r.id === id)?.range ?? null;
        return { projectId: p.id, name: p.name, range, running: p.running, compatible: compatible(available, range ?? undefined) };
      }),
    };
  }

  private async localVersion(id: ToolId): Promise<{ version: string | null; details: string | null }> {
    if (id === 'godot') {
      const tags = (await this.d.godotVersions?.().catch(() => [] as string[])) ?? [];
      const versions = tags
        .map((t) => /^(\d+\.\d+(?:\.\d+)?)-stable$/.exec(t)?.[1])
        .filter((v): v is string => !!v)
        .sort((a, b) => semver.compare(semver.coerce(b)!, semver.coerce(a)!));
      return { version: versions[0] ?? null, details: versions.length > 1 ? `Versions téléchargées : ${versions.join(', ')}` : null };
    }
    if (id === 'vscode') {
      const exe = this.d.findVsCode();
      return { version: exe ? (vscodeVersion(exe) ?? 'installé') : null, details: exe };
    }
    const status = await this.d.prereqs.check({ id: id as PrereqId, reason: '' });
    if (id !== 'node' || !status.installed) return { version: status.version, details: null };
    // npm accompagne Node : on l'affiche en complément.
    const win = (this.d.platform ?? process.platform) === 'win32';
    const npm = win
      ? await this.d.exec.run('cmd.exe', ['/d', '/c', 'npm --version'], { env: this.d.prereqs.env(), timeoutMs: 30_000 })
      : await this.d.exec.run('npm', ['--version'], { env: this.d.prereqs.env(), timeoutMs: 30_000 });
    const npmVersion = npm.code === 0 ? parseVersion(npm.stdout) : null;
    return { version: status.version, details: npmVersion ? `npm ${npmVersion}` : null };
  }

  private async wingetEntry(wingetId: string): Promise<WingetEntry | null> {
    if ((this.d.platform ?? process.platform) !== 'win32') return null;
    const res = await this.d.exec.run(
      'winget',
      ['list', '--id', wingetId, '-e', '--accept-source-agreements', '--disable-interactivity'],
      { env: this.d.prereqs.env(), timeoutMs: 60_000 },
    );
    if (res.code === -1) return null; // winget absent
    return parseWingetList(res.stdout, wingetId) ?? { version: null, available: null };
  }
}

/** Projets clonés qui dépendent d'un outil (VS Code n'est requis par aucun lancement). */
export function impactedBy(id: ToolId, projects: ProjectRequirements[]): ProjectRequirements[] {
  if (id === 'vscode') return [];
  return projects.filter((p) => p.prerequisites.some((r) => r.id === id));
}

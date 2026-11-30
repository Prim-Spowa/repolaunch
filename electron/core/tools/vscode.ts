import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import semver from 'semver';
import { AppError } from '../errors';

export interface VsCodeFs {
  exists(path: string): boolean;
  readText(path: string): string | null;
  listDirs(path: string): string[];
}

const realFs: VsCodeFs = {
  exists: existsSync,
  readText: (p) => {
    try {
      return readFileSync(p, 'utf8');
    } catch {
      return null;
    }
  },
  listDirs: (p) => {
    try {
      return readdirSync(p, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name);
    } catch {
      return [];
    }
  },
};

/**
 * Emplacements possibles de VS Code (US-44) : installation utilisateur, installation machine,
 * puis dossier parent de `code.cmd` trouvé dans le PATH (`…\Microsoft VS Code\bin\code.cmd`).
 */
export function vscodeCandidates(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): string[] {
  if (platform !== 'win32') {
    return (env['PATH'] ?? '').split(delimiter).filter(Boolean).map((d) => join(d, 'code'));
  }
  const exe = 'Code.exe';
  const list = [
    env['LOCALAPPDATA'] && join(env['LOCALAPPDATA'], 'Programs', 'Microsoft VS Code', exe),
    env['ProgramFiles'] && join(env['ProgramFiles'], 'Microsoft VS Code', exe),
    env['ProgramW6432'] && join(env['ProgramW6432'], 'Microsoft VS Code', exe),
    env['ProgramFiles(x86)'] && join(env['ProgramFiles(x86)'], 'Microsoft VS Code', exe),
  ];
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH';
  for (const dir of (env[pathKey] ?? '').split(';').filter(Boolean)) {
    // `code.cmd` est dans `<installation>\bin` ; l'exécutable est dans `<installation>`.
    list.push(resolve(dir, '..', exe));
  }
  return [...new Set(list.filter((p): p is string => !!p))];
}

export function findVsCode(env: NodeJS.ProcessEnv = process.env, fs: VsCodeFs = realFs, platform: NodeJS.Platform = process.platform): string | null {
  return vscodeCandidates(env, platform).find((p) => fs.exists(p)) ?? null;
}

/**
 * Version de VS Code lue dans `resources/app/package.json`, à côté de `Code.exe` ou dans un
 * sous-dossier (les versions récentes rangent l'application dans un dossier par mise à jour).
 * Aucun lancement de l'éditeur n'est nécessaire.
 */
export function vscodeVersion(exe: string, fs: VsCodeFs = realFs): string | null {
  const root = dirname(exe);
  const candidates = [join(root, 'resources', 'app', 'package.json'), ...fs.listDirs(root).map((d) => join(root, d, 'resources', 'app', 'package.json'))];
  let best: string | null = null;
  for (const file of candidates) {
    const text = fs.readText(file);
    if (!text) continue;
    try {
      const v = (JSON.parse(text) as { version?: string }).version;
      if (v && semver.valid(v) && (!best || semver.gt(v, best))) best = v;
    } catch {
      // fichier illisible : ignoré
    }
  }
  return best;
}

export type Launcher = (exe: string, args: string[]) => void;

const realLauncher: Launcher = (exe, args) => {
  // Lancement direct de l'exécutable, sans shell : le chemin du projet n'est jamais interprété.
  spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false }).unref();
};

/** Ouvre un dossier dans VS Code. */
export class VsCodeOpener {
  constructor(
    private readonly find: () => string | null = () => findVsCode(),
    private readonly launch: Launcher = realLauncher,
  ) {}

  available(): boolean {
    return this.find() !== null;
  }

  open(dir: string): void {
    const exe = this.find();
    if (!exe) {
      throw new AppError('NOT_FOUND', "VS Code est introuvable sur ce PC. Tu peux l'installer depuis le panneau Outils.");
    }
    this.launch(exe, [dir]);
  }
}

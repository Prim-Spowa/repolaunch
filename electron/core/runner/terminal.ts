import { spawn } from 'node:child_process';
import { encodePowerShell } from '../recipes/powershell';

export interface TerminalLauncher {
  /** Ouvre une fenêtre de terminal indépendante qui exécute `script` (PowerShell). */
  open(cwd: string, script: string, env: NodeJS.ProcessEnv): void;
}

/**
 * Arguments de `cmd.exe` pour ouvrir une NOUVELLE fenêtre PowerShell via `start`.
 * Le script est passé en `-EncodedCommand` (base64 : uniquement A-Z a-z 0-9 + / =),
 * donc aucun caractère n'est interprété par cmd.exe.
 */
export function windowsTerminalCommandLine(script: string): string {
  return `/d /s /c start "RepoLaunch" powershell.exe -NoExit -NoLogo -ExecutionPolicy Bypass -EncodedCommand ${encodePowerShell(script)}`;
}

export class WindowsTerminalLauncher implements TerminalLauncher {
  open(cwd: string, script: string, env: NodeJS.ProcessEnv): void {
    const child = spawn('cmd.exe', [windowsTerminalCommandLine(script)], {
      cwd,
      env,
      windowsVerbatimArguments: true,
      windowsHide: true, // masque cmd.exe ; `start` ouvre la fenêtre PowerShell visible
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
  }
}

/** Hors Windows (développement) : aucun terminal n'est ouvert, le script est seulement journalisé. */
export class LoggingTerminalLauncher implements TerminalLauncher {
  constructor(private readonly log: (text: string) => void) {}
  open(cwd: string, script: string): void {
    this.log(`[terminal non disponible sur cette plateforme] ${cwd}\n${script}`);
  }
}

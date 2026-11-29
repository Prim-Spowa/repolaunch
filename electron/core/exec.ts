import { execFile } from 'node:child_process';

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export interface ExecOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

/**
 * Exécution de commandes courtes dont on attend le résultat (git, node --version, winget…).
 * Abstraite pour que la logique métier soit testable avec un faux exécuteur.
 * Les processus longs (serveurs de dev) passent par `ProcessManager`.
 */
export interface CommandExecutor {
  run(file: string, args: string[], opts?: ExecOptions): Promise<ExecResult>;
}

/**
 * Implémentation réelle sans shell (`execFile`) : les arguments ne sont jamais interprétés,
 * ce qui évite toute injection. Ne rejette pas sur code de sortie ≠ 0 : l'appelant décide.
 */
export class NodeCommandExecutor implements CommandExecutor {
  run(file: string, args: string[], opts: ExecOptions = {}): Promise<ExecResult> {
    return new Promise((resolve) => {
      execFile(
        file,
        args,
        {
          cwd: opts.cwd,
          env: opts.env ?? process.env,
          timeout: opts.timeoutMs ?? 10 * 60_000,
          maxBuffer: 32 * 1024 * 1024,
          windowsHide: true,
          encoding: 'utf8',
        },
        (error, stdout, stderr) => {
          if (error && typeof (error as NodeJS.ErrnoException).code === 'string') {
            // Binaire introuvable (ENOENT) ou autre erreur système : code -1.
            resolve({ code: -1, stdout: stdout ?? '', stderr: (stderr ?? '') + error.message });
            return;
          }
          const code = error ? ((error as { code?: number }).code ?? 1) : 0;
          resolve({ code, stdout: stdout ?? '', stderr: stderr ?? '' });
        },
      );
    });
  }
}

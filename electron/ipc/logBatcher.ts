import type { LogLine } from '../../shared/types';

/**
 * Regroupe les lignes de log avant de les envoyer à l'UI (un envoi toutes les `intervalMs`) :
 * un `npm ci` bavard ne doit pas saturer l'IPC ni l'affichage.
 */
export class LogBatcher {
  private queue: LogLine[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly flushFn: (lines: LogLine[]) => void,
    private readonly intervalMs = 100,
  ) {}

  push(line: LogLine): void {
    this.queue.push(line);
    this.timer ??= setTimeout(() => this.flush(), this.intervalMs);
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.queue.length === 0) return;
    const lines = this.queue;
    this.queue = [];
    this.flushFn(lines);
  }
}

import type { LogLine } from '../../../shared/types';

const ANSI = /[\u001b\u009b][[\]()#;?]*(?:(?:(?:[a-zA-Z\d]*(?:;[a-zA-Z\d]*)*)?\u0007)|(?:(?:\d{1,4}(?:;\d{0,4})*)?[\dA-PR-TZcf-ntqry=><~]))/g;

/** Retire les séquences de couleur/curseur ANSI. */
export function stripAnsi(text: string): string {
  return text.replace(ANSI, '');
}

/** Tampon circulaire de lignes (5 000 par défaut) : la mémoire reste bornée. */
export class LogBuffer {
  private readonly items: LogLine[] = [];
  constructor(private readonly max = 5000) {}

  push(line: LogLine): void {
    this.items.push(line);
    if (this.items.length > this.max) this.items.splice(0, this.items.length - this.max);
  }

  lines(): LogLine[] {
    return [...this.items];
  }

  clear(): void {
    this.items.length = 0;
  }
}

/**
 * Découpe un flux en lignes complètes. `\r` seul (barres de progression) est traité comme une
 * fin de ligne. Le reste incomplet est gardé jusqu'au prochain morceau ou jusqu'à `flush`.
 */
export class LineSplitter {
  private rest = '';
  constructor(private readonly onLine: (line: string) => void) {}

  push(chunk: string): void {
    const parts = (this.rest + chunk).split(/\r\n|\n|\r/);
    this.rest = parts.pop() ?? '';
    for (const p of parts) this.emit(p);
  }

  flush(): void {
    if (this.rest) this.emit(this.rest);
    this.rest = '';
  }

  private emit(raw: string): void {
    const line = stripAnsi(raw);
    if (line.trim().length > 0) this.onLine(line);
  }
}

const LOCAL_URL = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d{2,5})?(?:\/[^\s"'<>)]*)?/i;

/** Première URL locale d'une ligne de log (US-24). `0.0.0.0` est converti en `localhost`. */
export function detectLocalUrl(line: string): string | null {
  const m = LOCAL_URL.exec(stripAnsi(line));
  if (!m) return null;
  return m[0].replace('0.0.0.0', 'localhost').replace(/[.,;:]+$/, '');
}

const PORT_CONFLICT = /EADDRINUSE|address already in use|port (\d+) is (?:already )?in use|Port (\d+) is already/i;

/** Message explicite si la ligne signale un port déjà utilisé (US-19), sinon null. */
export function detectPortConflict(line: string): string | null {
  if (!PORT_CONFLICT.test(line)) return null;
  const port = /(?::|port )(\d{2,5})\b/i.exec(line)?.[1];
  return port
    ? `Le port ${port} est déjà utilisé (sans doute par un autre projet en cours). Arrête-le puis relance.`
    : 'Un port nécessaire est déjà utilisé (sans doute par un autre projet en cours). Arrête-le puis relance.';
}

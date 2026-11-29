import { mkdir, readFile, rename, writeFile, copyFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/**
 * Petit magasin JSON persistant.
 * - Écriture atomique : fichier temporaire puis `rename` (pas de fichier à moitié écrit si crash).
 * - Fichier absent → valeurs par défaut.
 * - Fichier corrompu → sauvegardé en `.corrupt-<horodatage>` puis valeurs par défaut.
 * - Les écritures sont sérialisées pour éviter les courses entre `update` concurrents.
 */
export class JsonStore<T extends object> {
  private cache: T | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly filePath: string,
    private readonly defaults: () => T,
  ) {}

  async read(): Promise<T> {
    if (this.cache) return structuredClone(this.cache);
    let raw: string;
    try {
      raw = await readFile(this.filePath, 'utf8');
    } catch {
      this.cache = this.defaults();
      return structuredClone(this.cache);
    }
    try {
      const parsed = JSON.parse(raw) as Partial<T>;
      this.cache = { ...this.defaults(), ...parsed };
    } catch {
      await copyFile(this.filePath, `${this.filePath}.corrupt-${Date.now()}`).catch(() => undefined);
      this.cache = this.defaults();
    }
    return structuredClone(this.cache);
  }

  async write(value: T): Promise<void> {
    const task = this.queue.then(() => this.writeNow(value));
    this.queue = task.catch(() => undefined);
    return task;
  }

  /** Lecture-modification-écriture sérialisée. */
  async update(mutator: (current: T) => T | void): Promise<T> {
    const task = this.queue.then(async () => {
      const current = await this.read();
      const next = (mutator(current) ?? current) as T;
      await this.writeNow(next);
      return structuredClone(next);
    });
    this.queue = task.catch(() => undefined);
    return task;
  }

  private async writeNow(value: T): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, JSON.stringify(value, null, 2), 'utf8');
    await rename(tmp, this.filePath);
    this.cache = structuredClone(value);
  }
}

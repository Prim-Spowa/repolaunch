import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import semver from 'semver';
import { AppError } from '../errors';
import type { CommandExecutor } from '../exec';

const RELEASES_API = 'https://api.github.com/repos/godotengine/godot-builds/releases?per_page=100';
const DOWNLOADS = 'https://github.com/godotengine/godot-builds/releases/download';
const MANUAL = 'https://godotengine.org/download';

export interface GodotInstallerOptions {
  /** Dossier où les versions de Godot sont conservées (hors des projets). */
  cacheDir: string;
  exec: CommandExecutor;
  http: (url: string) => Promise<Response>;
  platform?: NodeJS.Platform;
  arch?: string;
}

/** Suffixe des fichiers officiels pour ce système, ou null s'il n'est pas pris en charge. */
function buildSuffix(platform: NodeJS.Platform, arch: string): string | null {
  if (arch !== 'x64') return null;
  if (platform === 'win32') return 'win64.exe';
  if (platform === 'linux') return 'linux.x86_64';
  return null;
}

/** « 4.7 » accepte toutes les 4.7.x ; « 4.7.2 » exige exactement cette version. */
export function matchesVersion(version: string, wanted: string): boolean {
  const full = semver.coerce(version)?.version;
  if (!full) return false;
  const parts = wanted.split('.').length;
  return full.split('.').slice(0, parts).join('.') === wanted;
}

/** Version la plus récente parmi les étiquettes stables (« 4.7-stable », « 4.7.2-stable ») qui conviennent. */
export function pickTag(tags: string[], wanted: string): string | null {
  const found = tags
    .map((tag) => ({ tag, version: /^(\d+\.\d+(?:\.\d+)?)-stable$/.exec(tag)?.[1] }))
    .filter((t): t is { tag: string; version: string } => !!t.version && matchesVersion(t.version, wanted))
    .sort((a, b) => semver.compare(semver.coerce(b.version)!, semver.coerce(a.version)!));
  return found[0]?.tag ?? null;
}

/** Étiquette officielle d'une version exacte : la première d'une série s'écrit sans « .0 ». */
function exactTag(version: string): string {
  return `${version.replace(/^(\d+\.\d+)\.0$/, '$1')}-stable`;
}

/**
 * Fournit l'exécutable Godot (édition standard) demandé par un projet : réutilise une copie déjà
 * téléchargée, sinon la télécharge depuis les publications officielles et vérifie son empreinte.
 */
export class GodotInstaller {
  private readonly platform: NodeJS.Platform;
  private readonly arch: string;

  constructor(private readonly o: GodotInstallerOptions) {
    this.platform = o.platform ?? process.platform;
    this.arch = o.arch ?? process.arch;
  }

  /** Renvoie le chemin de l'exécutable pour la version voulue (`x.y` ou `x.y.z`). */
  async ensure(wanted: string, log: (message: string) => void): Promise<string> {
    if (!/^\d+\.\d+(\.\d+)?$/.test(wanted)) throw new AppError('INVALID_INPUT', `Version de Godot invalide : « ${wanted} ».`);
    const suffix = buildSuffix(this.platform, this.arch);
    if (!suffix) throw new AppError('PREREQ_FAILED', `Godot ne peut pas être installé automatiquement sur ce système : ${MANUAL}`);

    const cached = await this.findCached(wanted, suffix);
    if (cached) return cached;

    const tag = wanted.split('.').length === 3 ? exactTag(wanted) : await this.latestTag(wanted);
    const exeName = `Godot_v${tag}_${suffix}`;
    const zipName = `${exeName}.zip`;
    const sums = (await this.download(`${DOWNLOADS}/${tag}/SHA512-SUMS.txt`)).toString('utf8');
    const expected = sums
      .split(/\r?\n/)
      .map((line) => line.trim().split(/\s+/))
      .find(([, file]) => file === zipName)?.[0];
    if (!expected) throw new AppError('PREREQ_FAILED', `Empreinte de ${zipName} introuvable dans la publication officielle.`);

    log(`Téléchargement de Godot ${tag} (environ 80 Mo, une seule fois)…`);
    const data = await this.download(`${DOWNLOADS}/${tag}/${zipName}`);
    if (createHash('sha512').update(data).digest('hex') !== expected.toLowerCase()) {
      throw new AppError('PREREQ_FAILED', 'Empreinte du fichier Godot téléchargé incorrecte : fichier ignoré.');
    }

    // Décompression à part puis renommage : une installation interrompue n'est jamais réutilisée.
    const dir = join(this.o.cacheDir, tag);
    const tmp = `${dir}.tmp`;
    await rm(tmp, { recursive: true, force: true });
    await mkdir(tmp, { recursive: true });
    await writeFile(join(tmp, zipName), data);
    await this.unzip(zipName, tmp);
    await rm(join(tmp, zipName));
    if (!existsSync(join(tmp, exeName))) throw new AppError('PREREQ_FAILED', `L'archive ne contient pas ${exeName}.`);
    if (this.platform !== 'win32') await chmod(join(tmp, exeName), 0o755);
    await rm(dir, { recursive: true, force: true });
    await rename(tmp, dir);
    log(`Godot ${tag} installé dans ${dir}.`);
    return join(dir, exeName);
  }

  private async findCached(wanted: string, suffix: string): Promise<string | null> {
    const names = await readdir(this.o.cacheDir).catch(() => [] as string[]);
    const usable = names.filter((tag) => existsSync(join(this.o.cacheDir, tag, `Godot_v${tag}_${suffix}`)));
    const tag = pickTag(usable, wanted);
    return tag ? join(this.o.cacheDir, tag, `Godot_v${tag}_${suffix}`) : null;
  }

  private async latestTag(wanted: string): Promise<string> {
    const list = JSON.parse((await this.download(RELEASES_API)).toString('utf8')) as { tag_name?: string }[];
    const tag = pickTag(list.map((r) => r.tag_name ?? ''), wanted);
    if (!tag) throw new AppError('PREREQ_FAILED', `Aucune version stable de Godot ${wanted} trouvée : ${MANUAL}`);
    return tag;
  }

  private async download(url: string): Promise<Buffer> {
    let res: Response;
    try {
      res = await this.o.http(url);
    } catch (err) {
      throw new AppError('NETWORK', `Téléchargement de Godot impossible : ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!res.ok) throw new AppError('NETWORK', `Téléchargement de Godot refusé (HTTP ${res.status}) : ${url}`);
    return Buffer.from(await res.arrayBuffer());
  }

  private async unzip(zipName: string, cwd: string): Promise<void> {
    // Windows 10 et 11 fournissent tar.exe, qui lit les zip.
    const res =
      this.platform === 'win32'
        ? await this.o.exec.run(join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zipName], { cwd })
        : await this.o.exec.run('unzip', ['-q', zipName], { cwd });
    if (res.code !== 0) throw new AppError('PREREQ_FAILED', `Décompression de Godot impossible : ${res.stderr.trim()}`);
  }
}

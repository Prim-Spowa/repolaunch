import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SKIP = new Set(['node_modules', '.git', '.tools', '.godot', '.angular', 'dist', 'build', 'target']);
const BUILD_FILES = ['pom.xml', 'build.gradle', 'build.gradle.kts'];

function read(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

/** Version de Java visée par un fichier de build Maven ou Gradle (« 21 », « 17 »…), ou null. */
export function javaVersionOf(buildFile: string, content: string): string | null {
  const patterns = buildFile === 'pom.xml'
    ? [/<java\.version>\s*(\d+)/, /<maven\.compiler\.(?:release|source|target)>\s*(\d+)/, /<release>\s*(\d+)\s*<\/release>/]
    : [/JavaLanguageVersion\.of\(\s*(\d+)/, /JavaVersion\.VERSION_(\d+)/, /sourceCompatibility\s*=\s*['"]?(?:JavaVersion\.VERSION_)?(\d+)/];
  for (const re of patterns) {
    const m = re.exec(content);
    if (m) return m[1]!;
  }
  return null;
}

/**
 * Un projet Java (Maven ou Gradle) a-t-il besoin d'un JDK ? Cherche pom.xml / build.gradle à la racine et dans les
 * dossiers du premier niveau (ex. `backend/`). Renvoie la plage voulue (`>=21`) quand le fichier l'indique.
 */
export function detectJava(root: string): { range?: string } | null {
  const dirs = [root];
  try {
    for (const e of readdirSync(root, { withFileTypes: true })) {
      if (e.isDirectory() && !SKIP.has(e.name) && !e.name.startsWith('.')) dirs.push(join(root, e.name));
    }
  } catch {
    return null;
  }
  for (const dir of dirs) {
    for (const file of BUILD_FILES) {
      const path = join(dir, file);
      if (!existsSync(path)) continue;
      const v = javaVersionOf(file, read(path));
      return v ? { range: `>=${v}` } : {};
    }
  }
  return null;
}

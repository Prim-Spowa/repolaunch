// Exécute npm dans ui/ (interface Angular) depuis les scripts du projet racine.
//
// Pourquoi pas `npm --prefix ui …` ? Sous Windows, lancé depuis un script npm, il hérite des
// variables npm_config_* du projet racine et peut se réexécuter à la racine : le `postinstall`
// se rappelle alors lui-même en boucle. Ici : dossier de travail explicite, variables npm du
// parent retirées, et garde-fou contre toute récursion.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const UI_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'ui');

/** Angular 22 exige Node ^22.22.3, ^24.15.0 ou >=26. */
export function nodeSupported(version = process.versions.node) {
  const [maj, min, pat] = version.split('.').map(Number);
  if (maj === 22) return min > 22 || (min === 22 && pat >= 3);
  if (maj === 24) return min >= 15;
  return maj >= 26;
}

export function assertNodeVersion() {
  if (nodeSupported()) return;
  console.error(
    `\nRepoLaunch : Node ${process.versions.node} est trop ancien pour Angular 22 ` +
      '(il faut 22.22.3 ou plus récent, 24.15 ou plus récent, ou 26+).\n' +
      'Mets Node à jour, puis relance `npm install` :\n' +
      '  winget install --id OpenJS.NodeJS.LTS -e\n' +
      '  (ou https://nodejs.org/fr/download)\n',
  );
  process.exit(1);
}

/** Environnement du parent sans les variables npm qui désignent le projet racine. */
export function cleanEnv(extra = {}) {
  const env = { ...process.env, REPOLAUNCH_NPM_UI: '1', ...extra };
  for (const key of Object.keys(env)) {
    if (/^npm_(config_(prefix|local_prefix|global|workspace)|package_|lifecycle_|command$)/i.test(key)) delete env[key];
  }
  return env;
}

/** Lance `npm <args>` dans ui/ ; renvoie le processus enfant. */
export function npmInUi(args, extraEnv = {}) {
  // npm_execpath = npm-cli.js du npm en cours : pas besoin du PATH ni du shell.
  const npmCli = process.env.npm_execpath;
  const [cmd, cmdArgs, shell] = npmCli && /\.c?js$/.test(npmCli)
    ? [process.execPath, [npmCli, ...args], false]
    : ['npm', args, process.platform === 'win32'];
  return spawn(cmd, cmdArgs, { cwd: UI_DIR, stdio: 'inherit', env: cleanEnv(extraEnv), shell });
}

// Utilisation en ligne de commande : node scripts/npm-ui.mjs install | run build | test -- --watch=false
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  if (process.env.REPOLAUNCH_NPM_UI) process.exit(0); // garde-fou : jamais d'appel imbriqué
  assertNodeVersion();
  const child = npmInUi(process.argv.slice(2));
  child.on('exit', (code) => process.exit(code ?? 1));
}

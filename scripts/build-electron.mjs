// Compile le processus principal et le preload Electron en CommonJS (esbuild).
import { copyFileSync, mkdirSync } from 'node:fs';
import { build } from 'esbuild';

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  external: ['electron', 'electron-updater'],
  logLevel: 'info',
};

await Promise.all([
  build({ ...common, entryPoints: ['electron/main.ts'], outfile: 'dist/electron/main.cjs' }),
  build({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'dist/electron/preload.cjs' }),
]);

// Icône de la fenêtre (l'exécutable Windows reçoit build/icon.ico via electron-builder).
mkdirSync('dist/electron', { recursive: true });
copyFileSync('build/icon.png', 'dist/electron/icon.png');

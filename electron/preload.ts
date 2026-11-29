/**
 * Preload (sandboxé) : seule passerelle entre l'interface et le processus principal.
 * Expose une API typée et fermée ; aucun module Node n'est accessible au renderer.
 */
import { contextBridge, ipcRenderer } from 'electron';
import { EVENT_CHANNELS, INVOKE_CHANNELS, ipcChannel, type IpcResult, type RepoLaunchApi } from '../shared/ipc-contract';

async function call(name: string, ...args: unknown[]): Promise<unknown> {
  const res = (await ipcRenderer.invoke(ipcChannel(name), ...args)) as IpcResult;
  if (res.ok) return res.value;
  // Objet simple (et non Error) : contextBridge ne conserve pas les propriétés ajoutées aux Error,
  // alors qu'un objet simple traverse intact. L'UI lit `code` et `message`.
  throw { code: res.error.code, message: res.error.message };
}

// Construit `{ auth: { state: fn, … }, projects: {…}, … }` à partir de la liste des canaux.
const api: Record<string, unknown> = {};
for (const channel of INVOKE_CHANNELS) {
  const [group, method] = channel.split('.') as [string, string | undefined];
  if (!method) {
    api[group] = (...args: unknown[]) => call(channel, ...args);
    continue;
  }
  const g = (api[group] ??= {}) as Record<string, unknown>;
  g[method] = (...args: unknown[]) => call(channel, ...args);
}

api['on'] = (event: string, cb: (payload: unknown) => void) => {
  if (!EVENT_CHANNELS.includes(event as never)) throw new Error(`Événement inconnu : ${event}`);
  const listener = (_e: unknown, payload: unknown) => cb(payload);
  ipcRenderer.on(ipcChannel(event), listener);
  return () => ipcRenderer.removeListener(ipcChannel(event), listener);
};

contextBridge.exposeInMainWorld('repolaunch', api as unknown as RepoLaunchApi);

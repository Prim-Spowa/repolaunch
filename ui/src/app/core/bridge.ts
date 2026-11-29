import { InjectionToken } from '@angular/core';
import type { RepoLaunchApi } from '../../../../shared/ipc-contract';
import { createMockApi } from './mock-api';

declare global {
  interface Window {
    repolaunch?: RepoLaunchApi;
  }
}

/** API du processus principal (preload Electron), ou API simulée hors Electron. */
export const REPOLAUNCH_API = new InjectionToken<RepoLaunchApi>('REPOLAUNCH_API', {
  providedIn: 'root',
  factory: () => window.repolaunch ?? createMockApi(),
});

/** Erreur renvoyée par le preload : porte un code stable (ex. `UNSUPPORTED`, `PULL_REFUSED`). */
export function errorCode(err: unknown): string {
  return typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : 'UNKNOWN';
}

export function errorMessage(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'message' in err) return String((err as { message: unknown }).message);
  return String(err);
}

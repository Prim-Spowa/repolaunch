import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VsCodeOpener, findVsCode, vscodeCandidates, vscodeVersion, type VsCodeFs } from './vscode';

function fakeFs(files: Record<string, string>, dirs: Record<string, string[]> = {}): VsCodeFs {
  return { exists: (p) => p in files, readText: (p) => files[p] ?? null, listDirs: (p) => dirs[p] ?? [] };
}

const env = { LOCALAPPDATA: 'C:\\Users\\Ourda\\AppData\\Local', ProgramFiles: 'C:\\Program Files', Path: 'C:\\Windows;D:\\Tools\\VSCode\\bin' };

describe('détection de VS Code (US-44)', () => {
  it('liste installation utilisateur, machine, puis code.cmd du PATH', () => {
    const c = vscodeCandidates(env, 'win32');
    expect(c[0]).toBe(join('C:\\Users\\Ourda\\AppData\\Local', 'Programs', 'Microsoft VS Code', 'Code.exe'));
    expect(c).toContain(join('C:\\Program Files', 'Microsoft VS Code', 'Code.exe'));
    expect(c).toContain(resolve('D:\\Tools\\VSCode\\bin', '..', 'Code.exe'));
  });

  it('prend le premier emplacement existant, ou null', () => {
    const machine = join('C:\\Program Files', 'Microsoft VS Code', 'Code.exe');
    expect(findVsCode(env, fakeFs({ [machine]: '' }), 'win32')).toBe(machine);
    expect(findVsCode(env, fakeFs({}), 'win32')).toBeNull();
  });

  it('lit la version à côté de Code.exe ou dans un sous-dossier de mise à jour', () => {
    const exe = join('C:\\VS', 'Code.exe');
    expect(vscodeVersion(exe, fakeFs({ [join('C:\\VS', 'resources', 'app', 'package.json')]: '{"version":"1.104.2"}' }))).toBe('1.104.2');
    const nested = fakeFs(
      {
        [join('C:\\VS', 'a1b2', 'resources', 'app', 'package.json')]: '{"version":"1.105.0"}',
        [join('C:\\VS', 'old', 'resources', 'app', 'package.json')]: '{"version":"1.99.0"}',
        [join('C:\\VS', 'bad', 'resources', 'app', 'package.json')]: '{oops',
      },
      { 'C:\\VS': ['a1b2', 'old', 'bad'] },
    );
    expect(vscodeVersion(exe, nested)).toBe('1.105.0');
    expect(vscodeVersion(exe, fakeFs({}))).toBeNull();
  });
});

describe('VsCodeOpener', () => {
  it('lance Code.exe avec le dossier en argument (sans shell)', () => {
    const calls: [string, string[]][] = [];
    const o = new VsCodeOpener(() => 'C:\\VS\\Code.exe', (exe, args) => void calls.push([exe, args]));
    o.open('D:\\Projets\\Voxtrait & co');
    expect(calls).toEqual([['C:\\VS\\Code.exe', ['D:\\Projets\\Voxtrait & co']]]);
    expect(o.available()).toBe(true);
  });

  it('explique quoi faire si VS Code est absent', () => {
    const o = new VsCodeOpener(() => null, () => undefined);
    expect(o.available()).toBe(false);
    expect(() => o.open('x')).toThrowError(expect.objectContaining({ code: 'NOT_FOUND', message: expect.stringContaining('Outils') }));
  });
});

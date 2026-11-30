import { describe, expect, it } from 'vitest';
import { classifyFiles, classifyMetadata, mergeKinds } from './kinds';

const src = (pkg: object | null, files: string[] = []) => ({ pkg, exists: (r: string) => files.includes(r) }) as Parameters<typeof classifyFiles>[0];

describe('classifyFiles', () => {
  it('CLI : champ bin (chaîne ou objet), sans être web malgré un script start', () => {
    expect(classifyFiles(src({ bin: 'cli.js', scripts: { start: 'node cli.js' } }))).toEqual(['cli']);
    expect(classifyFiles(src({ bin: { a: 'a.js' } }))).toEqual(['cli']);
    expect(classifyFiles(src({ bin: {} }))).toEqual([]);
  });

  it('action : action.yml ou action.yaml, cumulable avec CLI (ex. FlakeRadar)', () => {
    expect(classifyFiles(src({ bin: { f: 'a.js' } }, ['action.yml']))).toEqual(['cli', 'action']);
    expect(classifyFiles(src(null, ['action.yaml']))).toEqual(['action']);
  });

  it('web : script dev/start, framework, index.html', () => {
    expect(classifyFiles(src({ scripts: { dev: 'vite' } }))).toEqual(['web']);
    expect(classifyFiles(src({ scripts: { start: 'ng serve' } }))).toEqual(['web']);
    expect(classifyFiles(src({ devDependencies: { astro: '^5' } }))).toEqual(['web']);
    expect(classifyFiles(src(null, ['index.html']))).toEqual(['web']);
  });

  it('bibliothèque ou dépôt sans indice : aucun type', () => {
    expect(classifyFiles(src({ scripts: { build: 'tsc', test: 'vitest' } }))).toEqual([]);
    expect(classifyFiles(src(null))).toEqual([]);
  });
});

describe('classifyMetadata / mergeKinds', () => {
  it('lit les sujets et le langage, sans tenir compte de la casse', () => {
    expect(classifyMetadata({ topics: ['CLI', 'GitHub-Action'], language: null })).toEqual(['cli', 'action']);
    expect(classifyMetadata({ topics: [], language: 'HTML' })).toEqual(['web']);
    expect(classifyMetadata({ topics: ['python'], language: 'Python' })).toEqual([]);
  });

  it('fusionne sans doublon, dans l’ordre web, cli, action', () => {
    expect(mergeKinds(['action'], ['cli', 'web'], ['web'])).toEqual(['web', 'cli', 'action']);
  });
});

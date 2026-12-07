import { describe, expect, it } from 'vitest';
import type { RepoSummary } from '../../../shared/types';
import { detectFormat, entryFromRepo, formatJson, isSafeSvg, logoFile, logoUrl, mergePortfolio, slugify } from './portfolio';

function repo(name: string, extra: Partial<RepoSummary> = {}): RepoSummary {
  return {
    id: `Prim-Spowa/${name}`,
    name,
    owner: 'Prim-Spowa',
    description: `Description de ${name}`,
    language: 'TypeScript',
    private: false,
    archived: false,
    fork: false,
    defaultBranch: 'main',
    cloneUrl: `https://github.com/Prim-Spowa/${name}.git`,
    htmlUrl: `https://github.com/Prim-Spowa/${name}`,
    pushedAt: '2026-11-29T10:00:00Z',
    homepage: null,
    topics: [],
    ...extra,
  };
}

/** Contenu réel de src/data/projects.json du Portfolio au 30/11/2026 (tabulations, CRLF). */
const REAL_FILE =
  '[\r\n\t{\r\n\t\t"id": "exemple-projet",\r\n\t\t"titre": "Exemple de projet",\r\n\t\t"description": "Description courte du projet : le contexte, l\'objectif et le résultat.",\r\n\t\t"technologies": ["Astro", "TypeScript"],\r\n\t\t"lien": "https://github.com/exemple/exemple-projet",\r\n\t\t"categorie": "OSS"\r\n\t}\r\n]\r\n';

describe('entryFromRepo', () => {
  it('produit une entrée au format du Portfolio', () => {
    expect(entryFromRepo(repo('FlakeRadar', { topics: ['ci', 'testing', 'TypeScript'] }))).toEqual({
      id: 'flakeradar',
      titre: 'FlakeRadar',
      description: 'Description de FlakeRadar',
      technologies: ['TypeScript', 'ci', 'testing'],
      lien: 'https://github.com/Prim-Spowa/FlakeRadar',
    });
  });

  it('préfère le site du projet ; un dépôt privé sans site n’a pas de lien', () => {
    expect(entryFromRepo(repo('Voxtrait', { homepage: 'https://voxtrait.fr' })).lien).toBe('https://voxtrait.fr');
    expect(entryFromRepo(repo('Secret', { private: true }))).not.toHaveProperty('lien');
  });

  it('omet les champs vides', () => {
    expect(entryFromRepo(repo('X', { description: null, language: null }))).toEqual({ id: 'x', titre: 'X', lien: 'https://github.com/Prim-Spowa/X' });
  });

  it('slugify', () => {
    expect(slugify('mcp-gen')).toBe('mcp-gen');
    expect(slugify('Mon Projet Été')).toBe('mon-projet-ete');
  });
});

describe('logos', () => {
  it('ajoute le logo à l’entrée générée, et le conserve s’il existe déjà', () => {
    expect(entryFromRepo(repo('FlakeRadar'), logoUrl('FlakeRadar'))).toHaveProperty('logo', '/logos/flakeradar.svg');
    const all = [repo('FlakeRadar')];
    const added = mergePortfolio([], all, all, new Set(['Prim-Spowa/FlakeRadar']));
    expect((added.entries[0] as { logo: string }).logo).toBe('/logos/flakeradar.svg');
    const existing = [{ id: 'flakeradar', titre: 'FlakeRadar', logo: '/mon-logo.svg' }];
    const kept = mergePortfolio(existing, all, all, new Set(['Prim-Spowa/FlakeRadar']));
    expect((kept.entries[0] as { logo: string }).logo).toBe('/mon-logo.svg');
    const filled = mergePortfolio([{ id: 'flakeradar', titre: 'FlakeRadar' }], all, all, new Set(['Prim-Spowa/FlakeRadar']));
    expect(filled.preview.updated[0]!.fields).toContain('logo');
  });

  it('place les logos dans public/logos', () => {
    expect(logoFile('Secu-Echo')).toBe('public/logos/secu-echo.svg');
  });

  it('refuse un SVG avec script ou trop gros', () => {
    expect(isSafeSvg('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>')).toBe(true);
    expect(isSafeSvg('<svg><script>alert(1)</script></svg>')).toBe(false);
    expect(isSafeSvg('<svg onload="x()"></svg>')).toBe(false);
    expect(isSafeSvg('<html></html>')).toBe(false);
    expect(isSafeSvg(null)).toBe(false);
    expect(isSafeSvg('<svg>' + 'a'.repeat(60_000) + '</svg>')).toBe(false);
  });
});

describe('mergePortfolio', () => {
  const all = [repo('FlakeRadar'), repo('Voxtrait', { pushedAt: '2026-11-29T16:00:00Z' }), repo('PRAtlas'), repo('agentgate')];

  it('ajoute les projets cochés et conserve l’entrée hors GitHub', () => {
    const { entries, preview } = mergePortfolio(JSON.parse(REAL_FILE), [all[0]!, all[1]!], all);
    expect((entries as { id: string }[]).map((e) => e.id)).toEqual(['exemple-projet', 'voxtrait', 'flakeradar']); // plus récent d'abord
    expect(preview).toEqual({ added: ['Voxtrait', 'FlakeRadar'], updated: [], removed: [], kept: ['Exemple de projet'] });
  });

  it('conserve les champs retouchés à la main et complète les champs manquants', () => {
    const existing = [{ id: 'flakeradar', titre: 'Flake Radar ✨', categorie: 'CLI', description: '' }];
    const { entries, preview } = mergePortfolio(existing, [all[0]!], all);
    expect(entries[0]).toEqual({
      id: 'flakeradar',
      titre: 'Flake Radar ✨',
      categorie: 'CLI',
      description: 'Description de FlakeRadar',
      technologies: ['TypeScript'],
      lien: 'https://github.com/Prim-Spowa/FlakeRadar',
    });
    expect(preview.updated).toEqual([{ titre: 'Flake Radar ✨', fields: ['description', 'technologies', 'lien'] }]);
  });

  it('reconnaît une entrée par son lien même si l’id diffère', () => {
    const existing = [{ id: 'radar', titre: 'Radar', lien: 'https://github.com/prim-spowa/flakeradar/' }];
    const { entries, preview } = mergePortfolio(existing, [all[0]!], all);
    expect(entries).toHaveLength(1);
    expect(preview.added).toEqual([]);
  });

  it('retire un projet du compte décoché, garde les entrées inconnues', () => {
    const existing = [{ id: 'pratlas', titre: 'PRAtlas' }, { id: 'autre', titre: 'Projet perso hors GitHub' }];
    const { entries, preview } = mergePortfolio(existing, [], all);
    expect(entries).toEqual([{ id: 'autre', titre: 'Projet perso hors GitHub' }]);
    expect(preview.removed).toEqual(['PRAtlas']);
    expect(preview.kept).toEqual(['Projet perso hors GitHub']);
  });

  it('refuse un fichier qui n’est pas une liste', () => {
    expect(() => mergePortfolio({ projets: [] }, [], all)).toThrowError(expect.objectContaining({ code: 'INVALID_INPUT' }));
  });

  it('laisse intacts les éléments inattendus et les doublons', () => {
    const existing = ['texte', { id: 'flakeradar', titre: 'A' }, { id: 'flakeradar', titre: 'B' }];
    const { entries } = mergePortfolio(existing, [all[0]!], all);
    expect(entries).toHaveLength(3);
  });
});

describe('format du fichier', () => {
  it('détecte tabulations, CRLF et saut de ligne final', () => {
    expect(detectFormat(REAL_FILE)).toEqual({ indent: '\t', eol: '\r\n', finalNewline: true });
    expect(detectFormat('[\n  {\n    "a": 1\n  }\n]')).toEqual({ indent: '  ', eol: '\n', finalNewline: false });
  });

  it('réécrit le fichier réel à l’identique s’il n’y a rien à changer', () => {
    expect(formatJson(JSON.parse(REAL_FILE), detectFormat(REAL_FILE))).toBe(REAL_FILE);
  });

  it('garde les listes simples sur une ligne et gère les cas vides', () => {
    const out = formatJson([{ a: ['x', 'y'], b: [], c: {}, d: [{ e: 1 }] }], { indent: '  ', eol: '\n', finalNewline: false });
    expect(out).toBe('[\n  {\n    "a": ["x", "y"],\n    "b": [],\n    "c": {},\n    "d": [\n      {\n        "e": 1\n      }\n    ]\n  }\n]');
    expect(formatJson([], { indent: '\t', eol: '\n', finalNewline: true })).toBe('[]\n');
  });
});

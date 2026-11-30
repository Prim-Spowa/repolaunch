import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createRemoteWithCommit, git, pushCommit } from '../../../test/helpers';
import { NodeCommandExecutor } from '../exec';
import { GitRunner } from '../git/gitRunner';
import { computeFlags, describeStatus, parseStatus } from './statusParser';
import { matchesSearch, relativeDate, statusTone } from '../../../shared/format';
import { UpdateChecker, mapLimit, newsSince, type CheckResult } from './updateChecker';

const runner = new GitRunner(new NodeCommandExecutor(), null);
const checker = new UpdateChecker(runner);

/** Dépôt distant + clone « local » géré par RepoLaunch + clone « autre machine » qui pousse. */
async function setup() {
  const { remote, root, work } = await createRemoteWithCommit();
  const local = join(root, 'local');
  git(root, 'clone', remote, local);
  return { remote, root, other: work, local };
}

describe('parseStatus', () => {
  it('analyse branche, amont, avance/retard et fichiers modifiés', () => {
    const s = parseStatus(
      ['# branch.oid abc', '# branch.head main', '# branch.upstream origin/main', '# branch.ab +1 -2', '1 .M N... 100644 100644 100644 a b README.md', '? new.txt'].join('\n'),
      'T',
    );
    expect(s).toEqual({ branch: 'main', upstream: 'origin/main', ahead: 1, behind: 2, dirty: true, flags: ['diverged', 'dirty'], checkedAt: 'T' });
  });

  it('branche détachée et sans amont', () => {
    expect(parseStatus('# branch.oid abc\n# branch.head (detached)\n')).toMatchObject({ branch: null, upstream: null, flags: ['noUpstream'] });
  });

  it.each([
    [{ upstream: 'o/m', ahead: 0, behind: 0, dirty: false }, ['upToDate']],
    [{ upstream: 'o/m', ahead: 0, behind: 3, dirty: false }, ['behind']],
    [{ upstream: 'o/m', ahead: 2, behind: 0, dirty: true }, ['ahead', 'dirty']],
    [{ upstream: 'o/m', ahead: 1, behind: 1, dirty: false }, ['diverged']],
  ])('drapeaux %j', (s, flags) => expect(computeFlags(s)).toEqual(flags));

  it('libellés en français', () => {
    expect(describeStatus({ ...parseStatus(''), upstream: 'o', behind: 1, flags: ['behind', 'dirty'] })).toBe('En retard de 1 commit · Modifications locales');
    expect(describeStatus({ ...parseStatus(''), ahead: 2, flags: ['ahead'] })).toBe('2 commits non poussés');
  });
});

describe('UpdateChecker sur de vrais dépôts', () => {
  it('à jour juste après le clone', async () => {
    const { local } = await setup();
    expect((await checker.check(local)).status.flags).toEqual(['upToDate']);
  });

  it('en retard de 2 commits après deux push depuis une autre machine (US-30)', async () => {
    const { local, other } = await setup();
    await pushCommit(other, 'a.txt', '1');
    await pushCommit(other, 'b.txt', '2');
    const r = await checker.check(local);
    expect(r.status).toMatchObject({ behind: 2, ahead: 0, flags: ['behind'] });
    expect(r.remoteSha).toBe(git(other, 'rev-parse', 'HEAD').trim());
  });

  it('modifications locales et commits non poussés', async () => {
    const { local } = await setup();
    await writeFile(join(local, 'README.md'), 'modifié');
    expect((await checker.check(local)).status.flags).toEqual(['dirty']);
    git(local, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-am', 'local');
    expect((await checker.check(local)).status).toMatchObject({ ahead: 1, flags: ['ahead'] });
  });

  it('divergé', async () => {
    const { local, other } = await setup();
    await pushCommit(other, 'a.txt', '1');
    await writeFile(join(local, 'c.txt'), 'x');
    git(local, 'add', '.');
    git(local, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-m', 'local');
    expect((await checker.check(local)).status.flags).toEqual(['diverged']);
  });

  it('garde le statut local si la récupération distante échoue', async () => {
    const { local } = await setup();
    git(local, 'remote', 'set-url', 'origin', '/chemin/inexistant.git');
    const r = await checker.check(local);
    expect(r.status.error).toContain('Vérification distante impossible');
    expect(r.status.flags).toEqual(['upToDate']);
  });

  it('checkAll ignore un dossier supprimé', async () => {
    const { local } = await setup();
    const seen: string[] = [];
    const res = await checker.checkAll([{ id: 'a', localPath: local }, { id: 'b', localPath: '/nexiste/pas' }], (id) => void seen.push(id));
    expect(Object.keys(res)).toEqual(['a']);
    expect(seen).toEqual(['a']);
  });
});

describe('Mise à jour (US-33)', () => {
  it('récupère les commits en avance rapide', async () => {
    const { local, other } = await setup();
    await pushCommit(other, 'a.txt', '1');
    await checker.check(local);
    const r = await checker.pull(local);
    expect(r.status.flags).toEqual(['upToDate']);
    expect(await readFile(join(local, 'a.txt'), 'utf8')).toBe('1');
  });

  it('refuse avec des modifications locales, sans toucher aux fichiers', async () => {
    const { local, other } = await setup();
    await pushCommit(other, 'a.txt', '1');
    await checker.check(local);
    await writeFile(join(local, 'README.md'), 'mon travail');
    await expect(checker.pull(local)).rejects.toMatchObject({ code: 'PULL_REFUSED' });
    expect(await readFile(join(local, 'README.md'), 'utf8')).toBe('mon travail');
  });

  it('refuse si les branches ont divergé', async () => {
    const { local, other } = await setup();
    await pushCommit(other, 'a.txt', '1');
    await writeFile(join(local, 'c.txt'), 'x');
    git(local, 'add', '.');
    git(local, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-m', 'local');
    await checker.check(local);
    await expect(checker.pull(local)).rejects.toMatchObject({ code: 'PULL_REFUSED', message: expect.stringContaining('divergé') });
  });
});

describe('newsSince (US-32)', () => {
  const res = (sha: string, behind: number): CheckResult => ({ remoteSha: sha, status: { ...parseStatus(''), upstream: 'o', behind, flags: behind ? ['behind'] : ['upToDate'] } });

  it('ne garde que les projets en retard dont le SHA distant a changé', () => {
    const news = newsSince(
      { FlakeRadar: 'a1', Voxtrait: 'b1', PRAtlas: 'c1', 'mcp-gen': 'd1' },
      { FlakeRadar: res('a2', 1), Voxtrait: res('b2', 3), PRAtlas: res('c1', 0), 'mcp-gen': res('d2', 0), Nouveau: res('e1', 2) },
    );
    expect(news).toEqual(['FlakeRadar', 'Voxtrait']);
  });

  it('aucune notification au premier passage ni sans changement', () => {
    expect(newsSince({}, { a: res('x', 2) })).toEqual([]);
    expect(newsSince({ a: 'x' }, { a: res('x', 2) })).toEqual([]);
  });
});

describe('mapLimit', () => {
  it('respecte la limite de concurrence et l’ordre des résultats', async () => {
    let active = 0;
    let max = 0;
    const out = await mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
      active++;
      max = Math.max(max, active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12]);
    expect(max).toBe(2);
  });
});

describe('format partagé', () => {
  it('date relative', () => {
    const now = Date.parse('2026-11-29T12:00:00Z');
    expect(relativeDate('2026-11-29T11:59:30Z', now)).toBe("à l'instant");
    expect(relativeDate('2026-11-29T09:00:00Z', now)).toBe('il y a 3 heures');
    expect(relativeDate('2026-11-28T12:00:00Z', now)).toBe('il y a 1 jour');
    expect(relativeDate('2022-04-06T20:54:20Z', now)).toBe('il y a 4 ans');
    expect(relativeDate(null)).toBe('—');
  });
  it('tonalité du statut', () => {
    expect(statusTone(null)).toBe('muted');
    expect(statusTone({ ...parseStatus(''), flags: ['upToDate'] })).toBe('ok');
    expect(statusTone({ ...parseStatus(''), flags: ['behind'] })).toBe('warn');
    expect(statusTone({ ...parseStatus(''), flags: ['diverged'] })).toBe('danger');
  });
});

describe('recherche de projets (US-09)', () => {
  const p = { name: 'FlakeRadar', description: 'Détecte les tests instables', language: 'TypeScript', detectedType: 'CLI Node' };
  it.each([
    ['', true],
    ['radar', true],
    ['FLAKE', true],
    ['detecte', true],
    ['cli node', true],
    ['typescript instables', true],
    ['voxtrait', false],
    ['radar docker', false],
  ])('« %s » → %s', (q, ok) => expect(matchesSearch(p, q)).toBe(ok));
  it('ignore les champs vides', () => {
    expect(matchesSearch({ name: 'X', description: null, language: null, detectedType: null }, 'x')).toBe(true);
  });
});

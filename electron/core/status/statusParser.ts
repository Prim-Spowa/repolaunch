import type { ProjectStatus, StatusFlag } from '../../../shared/types';

/**
 * Analyse la sortie de `git status --porcelain=v2 --branch` (US-30).
 *   # branch.oid <sha>
 *   # branch.head <branche>
 *   # branch.upstream <origin/branche>
 *   # branch.ab +<ahead> -<behind>
 *   1 … / 2 … / u … / ? …   → fichiers modifiés, renommés, en conflit, non suivis
 */
export function parseStatus(output: string, checkedAt = new Date().toISOString()): ProjectStatus {
  let branch: string | null = null;
  let upstream: string | null = null;
  let ahead = 0;
  let behind = 0;
  let dirty = false;
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith('# branch.head ')) {
      const head = line.slice('# branch.head '.length).trim();
      branch = head === '(detached)' ? null : head;
    } else if (line.startsWith('# branch.upstream ')) {
      upstream = line.slice('# branch.upstream '.length).trim();
    } else if (line.startsWith('# branch.ab ')) {
      const m = /\+(\d+) -(\d+)/.exec(line);
      if (m) {
        ahead = Number(m[1]);
        behind = Number(m[2]);
      }
    } else if (/^[12u?] /.test(line)) {
      dirty = true;
    }
  }
  return { branch, upstream, ahead, behind, dirty, flags: computeFlags({ upstream, ahead, behind, dirty }), checkedAt };
}

export function computeFlags(s: { upstream: string | null; ahead: number; behind: number; dirty: boolean }): StatusFlag[] {
  const flags: StatusFlag[] = [];
  if (!s.upstream) flags.push('noUpstream');
  else if (s.ahead > 0 && s.behind > 0) flags.push('diverged');
  else {
    if (s.behind > 0) flags.push('behind');
    if (s.ahead > 0) flags.push('ahead');
  }
  if (s.dirty) flags.push('dirty');
  if (flags.length === 0) flags.push('upToDate');
  return flags;
}

export { describeStatus } from '../../../shared/format';

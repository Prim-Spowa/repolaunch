import { describe, expect, it } from 'vitest';
import { fakeTokens } from '../../../test/helpers';
import { GitHubClient, mapRepo, nextPageUrl } from './githubClient';

const apiRepo = (name: string, extra: Record<string, unknown> = {}) => ({
  full_name: `Prim-Spowa/${name}`,
  name,
  owner: { login: 'Prim-Spowa' },
  description: `desc ${name}`,
  language: 'TypeScript',
  private: false,
  archived: false,
  fork: false,
  default_branch: 'main',
  clone_url: `https://github.com/Prim-Spowa/${name}.git`,
  html_url: `https://github.com/Prim-Spowa/${name}`,
  pushed_at: '2026-11-29T16:27:48Z',
  ...extra,
});

describe('nextPageUrl', () => {
  it('extrait le lien next', () => {
    expect(
      nextPageUrl('<https://api.github.com/user/repos?page=2>; rel="next", <https://api.github.com/user/repos?page=5>; rel="last"'),
    ).toBe('https://api.github.com/user/repos?page=2');
    expect(nextPageUrl('<https://api.github.com/x?page=1>; rel="prev"')).toBeNull();
    expect(nextPageUrl(null)).toBeNull();
  });
});

describe('mapRepo', () => {
  it('produit un RepoSummary sans identifiants', () => {
    const r = mapRepo(apiRepo('Portfolio', { private: true }) as never);
    expect(r).toMatchObject({ id: 'Prim-Spowa/Portfolio', private: true, cloneUrl: 'https://github.com/Prim-Spowa/Portfolio.git' });
  });
});

describe('GitHubClient', () => {
  it('parcourt toutes les pages et envoie le jeton en Bearer', async () => {
    const seen: { url: string; auth: string | null }[] = [];
    const http = async (url: string, init?: RequestInit) => {
      seen.push({ url, auth: new Headers(init?.headers).get('authorization') });
      if (url.includes('page=2')) return new Response(JSON.stringify([apiRepo('PixTech')]), { status: 200 });
      return new Response(JSON.stringify([apiRepo('mcp-gen'), apiRepo('Voxtrait')]), {
        status: 200,
        headers: { link: '<https://api.github.com/user/repos?page=2>; rel="next"' },
      });
    };
    const repos = await new GitHubClient(http, fakeTokens('ghu_tok')).listRepos();
    expect(repos.map((r) => r.name)).toEqual(['mcp-gen', 'Voxtrait', 'PixTech']);
    expect(seen[0]!.url).toContain('affiliation=owner');
    expect(seen.every((s) => s.auth === 'Bearer ghu_tok')).toBe(true);
  });

  it('invalide la session sur 401', async () => {
    const tokens = fakeTokens();
    const http = async () => new Response('{}', { status: 401 });
    await expect(new GitHubClient(http, tokens).getUser()).rejects.toMatchObject({ code: 'AUTH_REQUIRED' });
    expect(tokens.invalidated).toBe(true);
  });

  it('signale la limite d’appels', async () => {
    const http = async () =>
      new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1764435000' } });
    await expect(new GitHubClient(http, fakeTokens()).listRepos()).rejects.toMatchObject({ code: 'RATE_LIMIT' });
  });

  it('traduit une panne réseau et une erreur serveur', async () => {
    await expect(new GitHubClient(async () => { throw new TypeError('x'); }, fakeTokens()).getUser()).rejects.toMatchObject({ code: 'NETWORK' });
    await expect(new GitHubClient(async () => new Response('', { status: 500 }), fakeTokens()).getUser()).rejects.toMatchObject({ code: 'GITHUB_API' });
  });

  it('renvoie le profil', async () => {
    const http = async () => new Response(JSON.stringify({ login: 'Prim-Spowa', name: 'Ali', avatar_url: 'https://a' }), { status: 200 });
    expect(await new GitHubClient(http, fakeTokens()).getUser()).toEqual({ login: 'Prim-Spowa', name: 'Ali', avatarUrl: 'https://a' });
  });
});

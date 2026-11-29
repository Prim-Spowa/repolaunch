import type { RepoSummary } from '../../../shared/types';
import type { HttpClient } from '../auth/deviceFlow';
import type { TokenProvider } from '../auth/tokenService';
import { AppError } from '../errors';

const API = 'https://api.github.com';

export interface GitHubUser {
  login: string;
  name: string | null;
  avatarUrl: string | null;
}

interface ApiRepo {
  full_name: string;
  name: string;
  owner: { login: string };
  description: string | null;
  language: string | null;
  private: boolean;
  archived: boolean;
  fork: boolean;
  default_branch: string;
  clone_url: string;
  html_url: string;
  pushed_at: string | null;
  homepage?: string | null;
  topics?: string[];
}

/** Extrait l'URL `rel="next"` d'un en-tête `Link` GitHub. */
export function nextPageUrl(link: string | null): string | null {
  if (!link) return null;
  for (const part of link.split(',')) {
    const m = /<([^>]+)>;\s*rel="next"/.exec(part);
    if (m) return m[1]!;
  }
  return null;
}

export function mapRepo(r: ApiRepo): RepoSummary {
  return {
    id: r.full_name,
    name: r.name,
    owner: r.owner.login,
    description: r.description,
    language: r.language,
    private: r.private,
    archived: r.archived,
    fork: r.fork,
    defaultBranch: r.default_branch,
    cloneUrl: r.clone_url,
    htmlUrl: r.html_url,
    pushedAt: r.pushed_at,
    homepage: r.homepage?.trim() ? r.homepage.trim() : null,
    topics: Array.isArray(r.topics) ? r.topics.filter((t) => typeof t === 'string') : [],
  };
}

/**
 * Client minimal de l'API REST GitHub (US-07).
 * Avec un jeton de GitHub App, `/user/repos` ne renvoie que les dépôts où l'App est installée :
 * c'est l'utilisateur qui choisit ce que RepoLaunch peut voir.
 */
export class GitHubClient {
  constructor(
    private readonly http: HttpClient,
    private readonly tokens: TokenProvider,
  ) {}

  async getUser(): Promise<GitHubUser> {
    const res = await this.get(`${API}/user`);
    const u = (await res.json()) as { login: string; name: string | null; avatar_url: string | null };
    return { login: u.login, name: u.name, avatarUrl: u.avatar_url };
  }

  async listRepos(): Promise<RepoSummary[]> {
    const repos: RepoSummary[] = [];
    let url: string | null = `${API}/user/repos?affiliation=owner&sort=pushed&per_page=100`;
    // Garde-fou : 50 pages × 100 dépôts.
    for (let page = 0; url && page < 50; page++) {
      const res = await this.get(url);
      const data = (await res.json()) as ApiRepo[];
      repos.push(...data.map(mapRepo));
      url = nextPageUrl(res.headers.get('link'));
    }
    return repos;
  }

  private async get(url: string): Promise<Response> {
    if (!url.startsWith(API)) throw new AppError('INVALID_INPUT', 'URL GitHub inattendue.');
    const token = await this.tokens.getValidToken();
    let res: Response;
    try {
      res = await this.http(url, {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'RepoLaunch',
        },
      });
    } catch {
      throw new AppError('NETWORK', 'Impossible de joindre GitHub. Vérifie ta connexion internet.');
    }
    if (res.status === 401) {
      await this.tokens.invalidate();
      throw new AppError('AUTH_REQUIRED', 'Session GitHub invalide : reconnecte-toi.');
    }
    if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
      const reset = Number(res.headers.get('x-ratelimit-reset') ?? 0) * 1000;
      const when = reset ? new Date(reset).toLocaleTimeString('fr-FR') : 'plus tard';
      throw new AppError('RATE_LIMIT', `Limite d'appels GitHub atteinte. Réessaie après ${when}.`);
    }
    if (!res.ok) throw new AppError('GITHUB_API', `Erreur GitHub (HTTP ${res.status}).`);
    return res;
  }
}

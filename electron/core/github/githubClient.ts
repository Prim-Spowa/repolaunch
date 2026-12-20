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

/** Identifiant `owner/name` sûr à insérer dans une URL d'API. */
export function safeRepoId(id: string): string {
  if (!/^[\w.-]+\/[\w.-]+$/.test(id) || id.split('/').some((part) => /^\.+$/.test(part))) throw new AppError('INVALID_INPUT', 'Identifiant de dépôt invalide.');
  return id;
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
    let url: string | null = `${API}/user/repos?affiliation=owner&visibility=all&sort=pushed&per_page=100`;
    // Garde-fou : 50 pages × 100 dépôts.
    for (let page = 0; url && page < 50; page++) {
      const res = await this.get(url);
      const data = (await res.json()) as ApiRepo[];
      repos.push(...data.map(mapRepo));
      url = nextPageUrl(res.headers.get('link'));
    }
    return repos;
  }

  /** Noms des fichiers et dossiers à la racine du dépôt ; null si le dépôt est vide ou inaccessible (404). */
  async listRootNames(repoId: string): Promise<string[] | null> {
    const res = await this.getOrNull(`${API}/repos/${safeRepoId(repoId)}/contents/`);
    if (!res) return null;
    const data = (await res.json()) as unknown;
    return Array.isArray(data) ? data.map((e) => (e as { name?: unknown }).name).filter((n): n is string => typeof n === 'string') : null;
  }

  /** Contenu texte d'un fichier du dépôt (branche par défaut, ou `ref`) ; null s'il n'existe pas. */
  async getFileText(repoId: string, path: string, ref?: string): Promise<string | null> {
    if (!/^[\w./-]+$/.test(path) || path.includes('..')) throw new AppError('INVALID_INPUT', 'Chemin de fichier invalide.');
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : '';
    const res = await this.getOrNull(`${API}/repos/${safeRepoId(repoId)}/contents/${path}${query}`, 'application/vnd.github.raw+json');
    return res ? await res.text() : null;
  }

  /** Étiquette de la dernière Release publiée (ex. « v0.8.3 ») ; null s'il n'y en a aucune. */
  async getLatestReleaseTag(repoId: string): Promise<string | null> {
    const res = await this.getOrNull(`${API}/repos/${safeRepoId(repoId)}/releases/latest`);
    if (!res) return null;
    const tag = ((await res.json()) as { tag_name?: unknown }).tag_name;
    return typeof tag === 'string' ? tag : null;
  }

  private async get(url: string): Promise<Response> {
    const res = await this.getOrNull(url);
    if (!res) throw new AppError('GITHUB_API', 'Erreur GitHub (HTTP 404).');
    return res;
  }

  /** Comme `get`, mais une réponse 404 donne `null` (fichier ou dépôt absent). */
  private async getOrNull(url: string, accept = 'application/vnd.github+json'): Promise<Response | null> {
    if (!url.startsWith(API)) throw new AppError('INVALID_INPUT', 'URL GitHub inattendue.');
    const token = await this.tokens.getValidToken();
    let res: Response;
    try {
      res = await this.http(url, {
        headers: {
          Accept: accept,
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
    if (res.status === 404) return null;
    if (!res.ok) throw new AppError('GITHUB_API', `Erreur GitHub (HTTP ${res.status}).`);
    return res;
  }
}

import type { RepoLaunchApi, RepoLaunchEvents } from '../../../../shared/ipc-contract';
import type { AuthState, CustomCommands, LogLine, ProjectStatus, ProjectView, Settings, ToolInfo } from '../../../../shared/types';

/**
 * API simulée utilisée quand l'interface tourne hors d'Electron (`ng serve` dans un navigateur,
 * tests). Elle reproduit les dépôts réels d'Ali pour travailler l'interface sans GitHub.
 */
export function createMockApi(): RepoLaunchApi {
  const listeners = new Map<string, Set<(p: unknown) => void>>();
  const emit = <E extends keyof RepoLaunchEvents>(e: E, p: RepoLaunchEvents[E]) => listeners.get(e)?.forEach((cb) => cb(p));
  const status = (flags: ProjectStatus['flags'], behind = 0, ahead = 0, dirty = false): ProjectStatus => ({
    branch: 'main',
    upstream: 'origin/main',
    ahead,
    behind,
    dirty,
    flags,
    checkedAt: new Date().toISOString(),
  });
  const p = (name: string, extra: Partial<ProjectView>): ProjectView => ({
    id: `Prim-Spowa/${name}`,
    name,
    owner: 'Prim-Spowa',
    description: null,
    language: 'TypeScript',
    private: false,
    archived: false,
    fork: false,
    defaultBranch: 'main',
    cloneUrl: `https://github.com/Prim-Spowa/${name}.git`,
    htmlUrl: `https://github.com/Prim-Spowa/${name}`,
    pushedAt: '2026-11-29T16:27:48Z',
    cloned: false,
    localPath: null,
    detectedType: null,
    runState: 'stopped',
    status: null,
    hasCustomCommands: false,
    targetPath: `C:\\Users\\ali\\RepoLaunch\\projets\\${name}`,
    workdir: '',
    isSelf: false,
    inPortfolio: false,
    isPortfolio: false,
    kinds: [],
    selfUpdate: null,
    homepage: null,
    topics: [],
    ...extra,
  });
  const projects: ProjectView[] = [
    p('Voxtrait', { description: 'Site de doublage amateur (fandub)', cloned: true, localPath: 'C:\\Users\\ali\\RepoLaunch\\projets\\Voxtrait', kinds: ['web'], detectedType: 'Web Node + Docker (Next.js)', status: status(['behind'], 2), runState: 'running' }),
    p('mcp-gen', { kinds: ['cli'], inPortfolio: true, description: 'Générateur de serveurs MCP selon le besoin', cloned: true, localPath: 'C:\\Users\\ali\\RepoLaunch\\projets\\mcp-gen', detectedType: 'CLI Node', status: status(['upToDate']) }),
    p('FlakeRadar', { kinds: ['cli', 'action'], description: 'Détecte les tests instables dans la CI', cloned: true, localPath: 'C:\\x', detectedType: 'CLI Node', status: status(['ahead', 'dirty'], 0, 1, true) }),
    p('PRAtlas', { description: 'Cartographie des pull requests' }),
    p('specreview', { kinds: ['cli'], description: 'Relecture de spécifications', cloned: true, localPath: 'C:\\y', detectedType: 'CLI Node', status: status(['diverged'], 1, 2) }),
    p('agentgate', { kinds: ['action'], description: 'GitHub Action de contrôle des agents' }),
    p('Portfolio', { kinds: ['web'], isPortfolio: true, cloned: true, localPath: 'D:\\Portfolio', detectedType: 'Web Node (Astro)', private: true, language: 'Astro', description: 'Portfolio personnel', pushedAt: '2026-08-24T16:04:32Z' }),
    p('RepoLaunch', { description: 'Cette application', isSelf: true, kinds: ['web'], selfUpdate: { installed: '0.3.0', latest: '0.4.0', state: 'behind', installable: true, checkedAt: new Date().toISOString() }, cloned: true, localPath: 'D:\\RepoLaunch-v0.1.0\\repolaunch', detectedType: 'Web Node (Angular)', status: status(['upToDate']) }),
    p('PixTech', { language: 'C#', description: 'Jeu 2D Unity', pushedAt: '2022-04-06T20:54:20Z', cloned: true, localPath: 'C:\\z', detectedType: 'Unity 2020.3.32f1', status: status(['upToDate']) }),
  ];
  let auth: AuthState = { state: 'signedIn', login: 'Prim-Spowa', name: 'Ali Guicheri', avatarUrl: null };
  let settings: Settings = { cloneDir: 'C:\\Users\\ali\\RepoLaunch\\projets', notifications: true, githubClientId: 'Iv23liDEMO', portfolioRepo: '', portfolioFile: '' };
  const logs: Record<string, LogLine[]> = {
    'Prim-Spowa/Voxtrait': [
      { projectId: 'Prim-Spowa/Voxtrait', channel: 'préparation', stream: 'system', text: '> docker compose up -d --wait' },
      { projectId: 'Prim-Spowa/Voxtrait', channel: 'préparation', stream: 'stdout', text: ' ✔ Container voxtrait-postgres-1  Healthy' },
      { projectId: 'Prim-Spowa/Voxtrait', channel: 'préparation', stream: 'system', text: '> npm ci' },
      { projectId: 'Prim-Spowa/Voxtrait', channel: 'préparation', stream: 'stdout', text: 'added 412 packages in 18s' },
      { projectId: 'Prim-Spowa/Voxtrait', channel: 'dev', stream: 'system', text: '> npm run dev' },
      { projectId: 'Prim-Spowa/Voxtrait', channel: 'dev', stream: 'stdout', text: '  ▲ Next.js 15.1.0' },
      { projectId: 'Prim-Spowa/Voxtrait', channel: 'dev', stream: 'stdout', text: '  - Local:        http://localhost:3000' },
      { projectId: 'Prim-Spowa/Voxtrait', channel: 'dev', stream: 'system', text: 'Ouverture de http://localhost:3000 dans le navigateur.' },
      { projectId: 'Prim-Spowa/Voxtrait', channel: 'worker', stream: 'stdout', text: '[worker] En attente de tâches (BullMQ)…' },
      { projectId: 'Prim-Spowa/Voxtrait', channel: 'worker', stream: 'stderr', text: '[worker] ffprobe introuvable dans le PATH' },
    ],
  };
  const groupLogs = (id: string) => {
    const out: Record<string, LogLine[]> = {};
    for (const l of logs[id] ?? []) (out[l.channel] ??= []).push(l);
    return out;
  };
  const custom: Record<string, CustomCommands> = {};
  const selfUpdate = async () => {
    emit('self:update', { state: 'checking' });
    for (const percent of [0, 50, 100]) emit('self:update', { state: 'downloading', percent, version: '0.6.0' });
    emit('self:update', { state: 'installing', version: '0.6.0' });
  };
  const tools: ToolInfo[] = [
    { id: 'git', label: 'Git', installed: true, version: '2.51.0', details: null, updatable: true, note: null, available: null, updateKnown: true, manualUrl: 'https://git-scm.com', installCommand: 'winget upgrade --id Git.Git -e', impacted: [
      { projectId: 'Prim-Spowa/Voxtrait', name: 'Voxtrait', range: null, running: true, compatible: null },
      { projectId: 'Prim-Spowa/mcp-gen', name: 'mcp-gen', range: null, running: false, compatible: null },
      { projectId: 'Prim-Spowa/FlakeRadar', name: 'FlakeRadar', range: null, running: false, compatible: null },
    ] },
    { id: 'node', label: 'Node.js', installed: true, version: '24.11.1', details: 'npm 11.6.2', updatable: true, note: null, available: '24.12.0', updateKnown: true, manualUrl: 'https://nodejs.org', installCommand: 'winget upgrade --id OpenJS.NodeJS.LTS -e', impacted: [
      { projectId: 'Prim-Spowa/mcp-gen', name: 'mcp-gen', range: '>=20', running: false, compatible: true },
      { projectId: 'Prim-Spowa/FlakeRadar', name: 'FlakeRadar', range: '^22', running: false, compatible: false },
    ] },
    { id: 'java', label: 'Java (JDK 21)', installed: true, version: '21.0.5', details: null, updatable: true, note: null, available: '21.0.9', updateKnown: true, manualUrl: 'https://adoptium.net', installCommand: 'winget upgrade --id EclipseAdoptium.Temurin.21.JDK -e', impacted: [
      { projectId: 'Prim-Spowa/FeuVert', name: 'FeuVert', range: '>=21', running: false, compatible: true },
    ] },
    { id: 'godot', label: 'Godot', installed: true, version: '4.7.2', details: null, updatable: false, note: 'RepoLaunch télécharge lui-même la version exacte demandée par chaque projet.', available: null, updateKnown: false, manualUrl: 'https://godotengine.org/download', installCommand: '', impacted: [
      { projectId: 'Prim-Spowa/Runic', name: 'Runic', range: '4.7.2', running: false, compatible: null },
    ] },
    { id: 'docker', label: 'Docker Desktop', installed: false, version: null, details: null, updatable: true, note: null, available: null, updateKnown: true, manualUrl: 'https://docs.docker.com', installCommand: 'winget install --id Docker.DockerDesktop -e', impacted: [
      { projectId: 'Prim-Spowa/Voxtrait', name: 'Voxtrait', range: null, running: true, compatible: null },
    ] },
    { id: 'vscode', label: 'VS Code', installed: true, version: '1.106.2', details: null, updatable: true, note: null, available: null, updateKnown: true, manualUrl: 'https://code.visualstudio.com', installCommand: 'winget upgrade --id Microsoft.VisualStudioCode -e', impacted: [] },
  ];
  // Démos visuelles hors Electron : #connexion, #plan, #installation.
  const demo = typeof location !== 'undefined' ? location.hash : '';
  if (demo === '#connexion') auth = { state: 'signedOut', clientIdConfigured: true };
  setTimeout(() => {
    if (demo === '#plan') {
      emit('prompt:request', {
        id: 'demo',
        kind: 'confirmPlan',
        projectId: 'Prim-Spowa/Voxtrait',
        plan: {
          recipeId: 'node-docker',
          recipeLabel: 'Web Node + Docker (Next.js)',
          supported: true,
          prerequisites: [
            { id: 'git', reason: 'Cloner et mettre à jour le projet.' },
            { id: 'node', reason: 'Installer les dépendances et exécuter le projet.' },
            { id: 'docker', reason: 'Démarrer l’infrastructure (docker compose).' },
          ],
          steps: [
            { id: 'env', label: 'Configuration locale (.env)', command: 'copier .env.example → .env (si .env est absent)', once: false },
            { id: 'docker-daemon', label: 'Démarrage de Docker', command: 'vérifier que Docker Desktop tourne (le démarrer sinon)', once: false },
            { id: 'compose-up', label: 'Démarrage de l’infrastructure Docker', command: 'docker compose up -d --wait', once: false },
            { id: 'install', label: 'Installation des dépendances', command: 'npm ci', once: false },
            { id: 'setup', label: 'Mise en place', command: 'npm run dev:setup', once: true },
          ],
          processes: [
            { name: 'dev', command: 'npm run dev', kind: 'service' },
            { name: 'worker', command: 'npm run worker', kind: 'service' },
          ],
          openUrl: 'auto',
          notes: ['Stop arrête l’application ; les conteneurs Docker restent démarrés pour le prochain lancement.'],
        },
      });
    }
    if (demo === '#installation') {
      emit('prompt:request', {
        id: 'demo2',
        kind: 'confirmInstall',
        projectId: 'Prim-Spowa/Voxtrait',
        prereq: {
          id: 'docker',
          label: 'Docker Desktop',
          installed: false,
          version: null,
          ok: false,
          requiredRange: null,
          reason: 'Démarrer l’infrastructure (docker compose).',
          installCommand: 'winget install --id Docker.DockerDesktop -e',
          manualUrl: 'https://docs.docker.com/desktop/setup/install/windows-install/',
          heavy: { admin: true, reboot: true, sizeMb: 2000, note: 'Docker Desktop active WSL 2. Après un redémarrage, relance simplement le projet : la préparation reprendra.' },
        },
      });
    }
  }, 300);
  const ok = async <T>(v: T) => v;

  return {
    auth: {
      state: () => ok(auth),
      start: async () => {
        auth = { state: 'pending', userCode: 'WDJB-MJHT', verificationUri: 'https://github.com/login/device', expiresAt: new Date(Date.now() + 900_000).toISOString() };
        return auth;
      },
      cancel: async () => {
        auth = { state: 'signedOut', clientIdConfigured: true };
        emit('auth:changed', auth);
      },
      logout: async () => (auth = { state: 'signedOut', clientIdConfigured: true }),
    },
    projects: {
      list: () => ok(projects),
      refresh: () => ok(projects),
      launch: async (id) => {
        emit('launch:progress', {
          projectId: id,
          steps: [
            { id: 'git', label: 'Vérification de Git', state: 'done' },
            { id: 'clone', label: 'Récupération du projet', state: 'skipped' },
            { id: 'detect', label: 'Type détecté : CLI Node', state: 'done' },
            { id: 'step:install', label: 'Installation des dépendances', state: 'running' },
            { id: 'launch', label: 'Lancement', state: 'pending' },
          ],
        });
        emit('run:state', { projectId: id, state: 'preparing' });
      },
      stop: async (id) => emit('run:state', { projectId: id, state: 'stopped' }),
      logs: (id) => ok(groupLogs(id)),
      clearLogs: async () => undefined,
      checkAll: async () => undefined,
      check: async (id) => projects.find((x) => x.id === id)?.status ?? status(['upToDate']),
      pull: async () => status(['upToDate']),
      getCustom: async (id) => custom[id] ?? null,
      setCustom: async (id, c) => (custom[id] = c),
      clearCustom: async (id) => void delete custom[id],
      pickClonePath: async () => false,
      pickWorkdir: async (id) => {
        const proj = projects.find((x) => x.id === id);
        if (proj) proj.workdir = 'frontend';
        return true;
      },
      openInVsCode: async () => undefined,
      setInPortfolio: async (id, value) => {
        const proj = projects.find((x) => x.id === id);
        if (proj) proj.inPortfolio = value;
      },
      resetWorkdir: async (id) => {
        const proj = projects.find((x) => x.id === id);
        if (proj) proj.workdir = '';
      },
    },
    self: { update: selfUpdate },
    tools: {
      list: async () => tools,
      update: async (id) => {
        const t = tools.find((x) => x.id === id);
        if (t) Object.assign(t, { installed: true, version: t.available ?? '1.0.0', available: null });
        return tools;
      },
    },
    portfolio: {
      preview: async () => ({
        portfolioRepo: 'Prim-Spowa/Portfolio',
        file: 'src/data/projects.json',
        added: projects.filter((x) => x.inPortfolio).map((x) => x.name),
        updated: [],
        removed: [],
        kept: ['Exemple de projet'],
      }),
      write: async () => ({ portfolioRepo: 'Prim-Spowa/Portfolio', file: 'src/data/projects.json', added: [], updated: [], removed: [], kept: [] }),
    },
    settings: {
      get: () => ok(settings),
      setCloneDir: async (dir) => (settings = { ...settings, cloneDir: dir }),
      pickCloneDir: async () => settings,
      setNotifications: async (n) => (settings = { ...settings, notifications: n }),
      setClientId: async (c) => (settings = { ...settings, githubClientId: c }),
      setPortfolio: async (repo, file) => (settings = { ...settings, portfolioRepo: repo, portfolioFile: file }),
    },
    prompt: { respond: async () => undefined },
    openExternal: async (url) => void window.open(url, '_blank'),
    on: (event, cb) => {
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      set.add(cb as (p: unknown) => void);
      return () => set!.delete(cb as (p: unknown) => void);
    },
  };
}

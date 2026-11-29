import { TestBed } from '@angular/core/testing';
import type { RepoLaunchApi } from '../../../shared/ipc-contract';
import { App } from './app';
import { AppStore } from './core/app-store';
import { REPOLAUNCH_API } from './core/bridge';
import { createMockApi } from './core/mock-api';

/** Tests de l'interface avec l'API simulée (mêmes dépôts que le compte réel). */
describe('App', () => {
  let api: RepoLaunchApi;

  async function render() {
    await TestBed.configureTestingModule({ imports: [App], providers: [{ provide: REPOLAUNCH_API, useValue: api }] }).compileComponents();
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, store: TestBed.inject(AppStore) };
  }

  beforeEach(() => {
    api = createMockApi();
  });

  it('affiche la liste des projets avec type et statut (US-07, US-08)', async () => {
    const { el } = await render();
    const cards = el.querySelectorAll('.project-card');
    expect(cards.length).toBe(9);
    const vox = el.querySelector('[data-testid="project-Voxtrait"]')!;
    expect(vox.textContent).toContain('Web Node + Docker (Next.js)');
    expect(vox.textContent).toContain('En retard de 2 commits');
    expect(el.querySelector('[data-testid="project-Portfolio"]')!.textContent).toContain('Privé');
    expect(el.querySelector('[data-testid="project-PRAtlas"]')!.textContent).toContain('Non cloné');
  });

  it('montre Stop pour un projet en cours et Mettre à jour s’il est en retard', async () => {
    const { el, fixture, store } = await render();
    store.select('Prim-Spowa/Voxtrait');
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="stop"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="pull"]')).not.toBeNull();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="console"]')!.textContent).toContain('ffprobe');
  });

  it('grise Lancer pour RepoLaunch lui-même (US-43)', async () => {
    const { el, fixture, store } = await render();
    store.select('Prim-Spowa/RepoLaunch');
    fixture.detectChanges();
    const btn = el.querySelector<HTMLButtonElement>('[data-testid="launch"]')!;
    expect(btn.disabled).toBe(true);
    expect(el.querySelector('[data-testid="self-note"]')!.textContent).toContain('RepoLaunch lui-même');
    expect(el.querySelector('[data-testid="project-RepoLaunch"]')!.textContent).toContain('Cette application');
  });

  it('affiche les dossiers et change le sous-dossier de lancement (US-41, US-42)', async () => {
    const { el, fixture, store } = await render();
    store.select('Prim-Spowa/PRAtlas');
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="pick-clone"]')).not.toBeNull(); // non cloné : emplacement modifiable
    store.select('Prim-Spowa/mcp-gen');
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="folders"]')!.textContent).toContain('racine du projet');
    el.querySelector<HTMLButtonElement>('[data-testid="pick-workdir"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="folders"]')!.textContent).toContain('frontend');
  });

  it('coche un projet puis affiche l’aperçu du portfolio et écrit le fichier (US-38, US-39)', async () => {
    let written = false;
    api.portfolio.write = async () => {
      written = true;
      return { portfolioRepo: 'Prim-Spowa/Portfolio', file: 'src/data/projects.json', added: ['FlakeRadar'], updated: [], removed: [], kept: [] };
    };
    const { el, fixture, store } = await render();
    store.select('Prim-Spowa/FlakeRadar');
    fixture.detectChanges();
    el.querySelector<HTMLInputElement>('[data-testid="in-portfolio"] input')!.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="project-FlakeRadar"]')!.textContent).toContain('Portfolio');
    el.querySelector<HTMLButtonElement>('[data-testid="update-portfolio"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    const dialog = el.querySelector('[aria-label="Mise à jour du portfolio"]')!;
    expect(dialog.textContent).toContain('+ mcp-gen');
    expect(dialog.textContent).toContain('+ FlakeRadar');
    expect(dialog.textContent).toContain('Exemple de projet');
    el.querySelector<HTMLButtonElement>('[data-testid="write-portfolio"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(written).toBe(true);
    expect(el.querySelector('[aria-label="Mise à jour du portfolio"]')).toBeNull();
    expect(el.querySelector('.toast')!.textContent).toContain('commit et push');
  });

  it('pas de case à cocher sur le Portfolio lui-même', async () => {
    const { el, fixture, store } = await render();
    store.select('Prim-Spowa/Portfolio');
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="in-portfolio"]')).toBeNull();
  });

  it('affiche l’écran de connexion puis le code GitHub (US-01)', async () => {
    await api.auth.logout();
    const { el, fixture } = await render();
    const btn = el.querySelector<HTMLButtonElement>('[data-testid="sign-in"]')!;
    expect(btn.textContent).toContain('Se connecter avec GitHub');
    btn.click();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="device-code"]')!.textContent).toContain('WDJB-MJHT');
  });

  it('affiche le plan à confirmer et transmet la réponse (US-14)', async () => {
    const answers: [string, boolean][] = [];
    api.prompt.respond = async (id, ok) => void answers.push([id, ok]);
    const { el, fixture, store } = await render();
    store.prompts.set([
      {
        id: 'q1',
        kind: 'confirmPlan',
        projectId: 'Prim-Spowa/FlakeRadar',
        plan: {
          recipeId: 'node-cli',
          recipeLabel: 'CLI Node',
          supported: true,
          prerequisites: [{ id: 'node', range: '>=20', reason: 'Exécuter le projet.' }],
          steps: [{ id: 'install', label: 'Installation des dépendances', command: 'npm ci', once: false }],
          processes: [{ name: 'terminal', command: 'Set-Location …', kind: 'terminal' }],
          openUrl: null,
          notes: [],
        },
      },
    ]);
    fixture.detectChanges();
    expect(el.querySelector('[role="dialog"]')!.textContent).toContain('npm ci');
    el.querySelector<HTMLButtonElement>('[data-testid="confirm-plan"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(answers).toEqual([['q1', true]]);
    fixture.detectChanges();
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it('avertit avant une installation lourde (US-28)', async () => {
    const { el, fixture, store } = await render();
    store.prompts.set([
      {
        id: 'q2',
        kind: 'confirmInstall',
        projectId: 'Prim-Spowa/Voxtrait',
        prereq: {
          id: 'docker',
          label: 'Docker Desktop',
          installed: false,
          version: null,
          ok: false,
          requiredRange: null,
          reason: 'Démarrer l’infrastructure.',
          installCommand: 'winget install --id Docker.DockerDesktop -e',
          manualUrl: 'https://docs.docker.com',
          heavy: { admin: true, reboot: true, sizeMb: 2000, note: 'WSL 2' },
        },
      },
    ]);
    fixture.detectChanges();
    const text = el.querySelector('[role="dialog"]')!.textContent!;
    expect(text).toContain('Droits administrateur');
    expect(text).toContain('redémarrage');
    expect(text).toContain('2 Go');
  });

  it('ouvre le formulaire de commandes si le projet n’est pas supporté (US-34)', async () => {
    api.projects.launch = async () => {
      throw { code: 'UNSUPPORTED', message: 'Type de projet non supporté.' };
    };
    const { el, fixture, store } = await render();
    await store.launch('Prim-Spowa/PixTech');
    fixture.detectChanges();
    const dialog = el.querySelector('[aria-label="Commandes personnalisées"]')!;
    expect(dialog.textContent).toContain('Type de projet non supporté.');
  });
});

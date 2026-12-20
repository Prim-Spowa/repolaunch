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

  it('filtre les projets avec la barre de recherche (US-09)', async () => {
    const { el, fixture } = await render();
    const input = el.querySelector<HTMLInputElement>('[data-testid="search"]')!;
    input.value = 'radar';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect([...el.querySelectorAll('.card-name')].map((n) => n.textContent)).toEqual(['FlakeRadar']);
    input.value = 'introuvable';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="no-match"]')).not.toBeNull();
  });

  it('panneau Outils : versions, projets impactés, incompatibilité et mise à jour confirmée (US-45, US-46)', async () => {
    const updates: string[] = [];
    const list = api.tools.list;
    api.tools.update = async (id) => {
      updates.push(id);
      return list();
    };
    const { el, fixture } = await render();
    el.querySelector<HTMLButtonElement>('[data-testid="open-tools"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    const node = el.querySelector('[data-testid="tool-node"]')!;
    expect(node.textContent).toContain('24.11.1');
    expect(node.textContent).toContain('npm 11.6.2');
    expect(node.textContent).toContain('Mise à jour : 24.12.0');
    expect(node.querySelector('.chip.bad')!.textContent).toContain('FlakeRadar');
    expect(el.querySelector('[data-testid="tool-docker"]')!.textContent).toContain('Non installé');
    node.querySelector<HTMLButtonElement>('[data-testid="update-node"]')!.click();
    fixture.detectChanges();
    expect(node.textContent).toContain('Incompatible avec la nouvelle version : FlakeRadar (^22)');
    node.querySelector<HTMLButtonElement>('[data-testid="confirm-tool-update"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(updates).toEqual(['node']);
  });

  it('la mise à jour est bloquée tant qu’un projet concerné tourne', async () => {
    const { el, fixture } = await render();
    el.querySelector<HTMLButtonElement>('[data-testid="open-tools"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    const docker = el.querySelector('[data-testid="tool-docker"]')!;
    docker.querySelector<HTMLButtonElement>('[data-testid="update-docker"]')!.click();
    fixture.detectChanges();
    expect(docker.textContent).toContain("Arrête d'abord : Voxtrait");
    expect(docker.querySelector<HTMLButtonElement>('[data-testid="confirm-tool-update"]')!.disabled).toBe(true);
  });

  it('bouton VS Code actif seulement sur un projet cloné (US-44)', async () => {
    const opened: string[] = [];
    api.projects.openInVsCode = async (id) => void opened.push(id);
    const { el, fixture, store } = await render();
    store.select('Prim-Spowa/PRAtlas');
    fixture.detectChanges();
    expect(el.querySelector<HTMLButtonElement>('[data-testid="vscode"]')!.disabled).toBe(true);
    store.select('Prim-Spowa/mcp-gen');
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-testid="vscode"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(opened).toEqual(['Prim-Spowa/mcp-gen']);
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
      return { portfolioRepo: 'Prim-Spowa/Portfolio', file: 'src/data/projects.json', added: ['FlakeRadar'], updated: [], removed: [], kept: [], pushed: true };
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
    expect(el.querySelector('.toast')!.textContent).toContain('poussé sur GitHub');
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

  it('filtre par type : web, CLI, GitHub Action, combinable avec la recherche (US-47)', async () => {
    const { el, fixture } = await render();
    const names = () => [...el.querySelectorAll('.card-name')].map((n) => n.textContent);
    const click = (id: string) => {
      el.querySelector<HTMLButtonElement>(`[data-testid="kind-${id}"]`)!.click();
      fixture.detectChanges();
    };
    expect(el.querySelector('[data-testid="kind-cli"]')!.textContent).toContain('3');
    click('action');
    expect(names()).toEqual(['FlakeRadar', 'agentgate']); // un dépôt peut être CLI et action à la fois
    click('cli');
    expect(names()).toEqual(['mcp-gen', 'FlakeRadar', 'specreview']);
    const input = el.querySelector<HTMLInputElement>('[data-testid="search"]')!;
    input.value = 'radar';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(names()).toEqual(['FlakeRadar']);
    click('web');
    expect(el.querySelector('[data-testid="no-match"]')!.textContent).toContain('Web');
    click('all');
    input.value = '';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(names()).toHaveLength(9);
  });

  it('indique si RepoLaunch est à jour, sur sa carte et dans son détail (US-48)', async () => {
    const { el, fixture, store } = await render();
    expect(el.querySelector('[data-testid="project-RepoLaunch"] [data-testid="self-update"]')!.textContent).toContain('0.4.0 disponible');
    store.select('Prim-Spowa/RepoLaunch');
    fixture.detectChanges();
    const detail = el.querySelector('[data-testid="self-version"]')!;
    expect(detail.textContent).toContain('Version 0.3.0');
    expect(detail.textContent).toContain('Mettre à jour vers 0.4.0');
    expect(el.querySelector('[data-testid="project-Voxtrait"] [data-testid="self-update"]')).toBeNull();
  });

  it('un clic sur le profil ouvre github.com (pas la page du profil)', async () => {
    const opened: string[] = [];
    api.openExternal = async (url) => void opened.push(url);
    const { el } = await render();
    const profile = el.querySelector<HTMLButtonElement>('[data-testid="profile"]')!;
    expect(profile.textContent).toContain('Prim-Spowa');
    profile.click();
    expect(opened).toEqual(['https://github.com/']);
  });

  it('filtre les dépôts publics ou privés, et propose d’autoriser les privés manquants (US-50)', async () => {
    const { el, fixture } = await render();
    const names = () => [...el.querySelectorAll('.card-name')].map((n) => n.textContent);
    el.querySelector<HTMLButtonElement>('[data-testid="vis-private"]')!.click();
    fixture.detectChanges();
    expect(names()).toEqual(['Portfolio']);
    el.querySelector<HTMLButtonElement>('[data-testid="kind-cli"]')!.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="no-match"]')!.textContent).toContain('privés');
    el.querySelector<HTMLButtonElement>('[data-testid="vis-public"]')!.click();
    el.querySelector<HTMLButtonElement>('[data-testid="kind-all"]')!.click();
    fixture.detectChanges();
    expect(names()).toHaveLength(8);
    expect(el.querySelector('[data-testid="private-hint"]')!.textContent).toContain('Un dépôt privé manque');
  });

  it('met à jour RepoLaunch par un bouton, avec la progression (US-51)', async () => {
    const { el, fixture, store } = await render();
    const confirms: string[] = [];
    vi.spyOn(window, 'confirm').mockImplementation((m) => (confirms.push(String(m)), true));
    const btn = el.querySelector<HTMLButtonElement>('[data-testid="update-self"]')!;
    expect(btn.textContent).toContain('0.4.0'); // version de démonstration disponible
    btn.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(confirms[0]).toContain('Voxtrait'); // projet en cours : confirmation avant de fermer
    expect(el.querySelector('[data-testid="update-self"]')!.textContent).toContain('Installation');
    expect(store.selfUpdating()).toBe(true);
  });

  it('n’installe pas si l’utilisateur refuse la confirmation, et affiche l’erreur du moteur', async () => {
    let calls = 0;
    api.self.update = async () => {
      calls++;
      throw { code: 'NOT_FOUND', message: "Aucune version plus récente n'est publiée." };
    };
    const { el, fixture, store } = await render();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await store.updateSelf();
    expect(calls).toBe(0);
    confirm.mockReturnValue(true);
    await store.updateSelf();
    fixture.detectChanges();
    expect(calls).toBe(1);
    expect(el.querySelector('.toast.error')!.textContent).toContain('Aucune version plus récente');
  });

  it('panneau Outils : Java et Godot (géré par RepoLaunch, sans bouton de mise à jour)', async () => {
    const { el, fixture } = await render();
    el.querySelector<HTMLButtonElement>('[data-testid="open-tools"]')!.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    const java = el.querySelector('[data-testid="tool-java"]')!;
    expect(java.textContent).toContain('FeuVert');
    expect(java.querySelector('[data-testid="update-java"]')).not.toBeNull();
    const godot = el.querySelector('[data-testid="tool-godot"]')!;
    expect(godot.textContent).toContain('Géré par RepoLaunch');
    expect(godot.textContent).toContain('Runic');
    expect(godot.querySelector('[data-testid="update-godot"]')).toBeNull();
  });

  it('pas de bouton de mise à jour tant que la version n’est pas publiée dans les Releases', async () => {
    const { el, fixture, store } = await render();
    store.projects.update((l) =>
      l.map((p) => (p.selfUpdate ? { ...p, selfUpdate: { ...p.selfUpdate, installable: false } } : p)),
    );
    store.select('Prim-Spowa/RepoLaunch');
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="update-self"]')).toBeNull();
    expect(el.querySelector('[data-testid="update-self-detail"]')).toBeNull();
    expect(el.querySelector('[data-testid="self-not-published"]')!.textContent).toContain('pas encore publiée');
  });
});

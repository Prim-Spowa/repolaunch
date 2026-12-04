import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { AppStore } from './core/app-store';
import { CustomDialog } from './custom-dialog';
import { PortfolioDialog } from './portfolio-dialog';
import { ToolsPanel } from './tools-panel';
import { Login } from './login';
import { ProjectDetail } from './project-detail';
import { ProjectList } from './project-list';
import { PromptDialog } from './prompt-dialog';
import { SettingsPanel } from './settings-panel';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Login, ProjectList, ProjectDetail, PromptDialog, CustomDialog, SettingsPanel, PortfolioDialog, ToolsPanel],
  template: `
    @if (store.auth() === null) {
      <div class="boot"><span class="spinner"></span></div>
    } @else if (user(); as u) {
      <div class="shell">
        <header class="topbar">
          <div class="brand"><span class="brand-mark">▶</span> RepoLaunch</div>
          <span class="muted small">{{ store.projects().length }} projets</span>
          <span class="spacer"></span>
          @if (store.selfBehind(); as latest) {
            <button class="btn btn-sm btn-accent" data-testid="update-self" [disabled]="store.selfUpdating()" (click)="store.updateSelf()">
              @switch (store.selfUpdate()?.state) {
                @case ('checking') {
                  <span class="spinner"></span> Recherche…
                }
                @case ('downloading') {
                  <span class="spinner"></span> Téléchargement {{ store.selfUpdate()?.percent ?? 0 }} %
                }
                @case ('installing') {
                  <span class="spinner"></span> Installation, redémarrage…
                }
                @default {
                  ⬆ Mettre à jour RepoLaunch ({{ latest }})
                }
              }
            </button>
          }
          <button class="btn btn-sm" data-testid="check-all" [disabled]="store.checking()" (click)="store.checkAll()">
            @if (store.checking()) {
              <span class="spinner"></span> Vérification…
            } @else {
              ⟳ Vérifier les mises à jour
            }
          </button>
          <button class="btn btn-sm" data-testid="update-portfolio" [disabled]="store.portfolioBusy()" (click)="store.previewPortfolio()">
            ⇪ Mettre à jour le portfolio
          </button>
          <button class="btn btn-sm" data-testid="open-tools" (click)="store.openTools()">🛠 Outils</button>
          <button class="btn btn-sm btn-ghost" [disabled]="store.loadingProjects()" (click)="store.loadProjects()">Actualiser la liste</button>
          <button class="btn btn-sm btn-ghost" (click)="store.settingsOpen.set(true)" aria-label="Paramètres">⚙ Paramètres</button>
          <button class="user" data-testid="profile" title="Ouvrir github.com" (click)="store.openExternal('https://github.com/')">
            @if (u.avatarUrl) {
              <img [src]="u.avatarUrl" alt="" width="22" height="22" />
            }
            {{ u.login }}
          </button>
        </header>
        <main class="main">
          <rl-project-list />
          <rl-project-detail />
        </main>
      </div>
    } @else {
      <rl-login />
    }

    <rl-prompt-dialog />
    <rl-custom-dialog />
    <rl-settings-panel />
    <rl-portfolio-dialog />
    <rl-tools-panel />

    <div class="toasts" aria-live="polite">
      @for (t of store.toasts(); track t.id) {
        <div [class]="'toast ' + t.kind" (click)="store.dismissToast(t.id)">{{ t.text }}</div>
      }
    </div>
  `,
})
export class App implements OnInit {
  protected readonly store = inject(AppStore);
  protected readonly user = computed(() => {
    const a = this.store.auth();
    return a?.state === 'signedIn' ? a : null;
  });

  ngOnInit(): void {
    void this.store.init();
  }
}

import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AppStore } from './core/app-store';

/** Paramètres (US-36) : dossier de clonage, notifications, GitHub App, compte. */
@Component({
  selector: 'rl-settings-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.settingsOpen()) {
      <div class="overlay" (click)="close($event)">
        <aside class="drawer" role="dialog" aria-label="Paramètres">
          <header class="row">
            <h2>Paramètres</h2>
            <span class="spacer"></span>
            <button class="btn btn-ghost btn-sm" (click)="store.settingsOpen.set(false)" aria-label="Fermer">✕</button>
          </header>

          @if (store.settings(); as s) {
            <h3>Dossier de clonage</h3>
            <p class="mono path">{{ s.cloneDir }}</p>
            <button class="btn btn-sm" (click)="store.pickCloneDir()">Choisir un autre dossier…</button>
            <p class="muted small">Les projets déjà clonés restent reconnus à leur emplacement actuel.</p>

            <h3>Notifications</h3>
            <label class="toggle">
              <input type="checkbox" [checked]="s.notifications" (change)="store.setNotifications($any($event.target).checked)" />
              Notification Windows quand un projet reçoit de nouveaux commits
            </label>

            <h3>GitHub App</h3>
            <form class="row" (submit)="$event.preventDefault(); saveClientId()">
              <input class="input mono grow" [value]="clientId()" (input)="clientIdDraft.set($any($event.target).value)" aria-label="Client ID" />
              <button class="btn btn-sm" type="submit" [disabled]="clientId() === s.githubClientId">Enregistrer</button>
            </form>
            <button class="link" (click)="store.openExternal('https://github.com/settings/installations')">Gérer les dépôts autorisés ↗</button>

            <h3>Portfolio</h3>
            <form class="stack" (submit)="$event.preventDefault(); savePortfolio()">
              <label class="small">Dépôt du portfolio
                <select class="input" [value]="portfolioRepo()" (change)="portfolioRepoDraft.set($any($event.target).value)" aria-label="Dépôt du portfolio">
                  <option value="">Automatique (dépôt nommé « Portfolio »)</option>
                  @for (p of store.projects(); track p.id) {
                    <option [value]="p.id">{{ p.name }}</option>
                  }
                </select>
              </label>
              <label class="small">Fichier des projets
                <input class="input mono" placeholder="Automatique (src/data/projects.json…)" [value]="portfolioFile()" (input)="portfolioFileDraft.set($any($event.target).value)" />
              </label>
              <button class="btn btn-sm" type="submit">Enregistrer</button>
            </form>
          }

          @if (signedIn(); as a) {
            <h3>Compte</h3>
            <p>Connecté en tant que <strong>{{ a.login }}</strong>.</p>
            <button class="btn btn-sm btn-danger-ghost" (click)="store.signOut()">Se déconnecter</button>
          }
        </aside>
      </div>
    }
  `,
})
export class SettingsPanel {
  protected readonly store = inject(AppStore);
  protected readonly clientIdDraft = signal<string | null>(null);
  protected readonly clientId = computed(() => this.clientIdDraft() ?? this.store.settings()?.githubClientId ?? '');
  protected readonly portfolioRepoDraft = signal<string | null>(null);
  protected readonly portfolioFileDraft = signal<string | null>(null);
  protected readonly portfolioRepo = computed(() => this.portfolioRepoDraft() ?? this.store.settings()?.portfolioRepo ?? '');
  protected readonly portfolioFile = computed(() => this.portfolioFileDraft() ?? this.store.settings()?.portfolioFile ?? '');

  protected async savePortfolio(): Promise<void> {
    if (await this.store.savePortfolioSettings(this.portfolioRepo(), this.portfolioFile().trim())) {
      this.portfolioRepoDraft.set(null);
      this.portfolioFileDraft.set(null);
      this.store.toast('info', 'Réglages du portfolio enregistrés.');
    }
  }

  protected readonly signedIn = computed(() => {
    const a = this.store.auth();
    return a?.state === 'signedIn' ? a : null;
  });

  protected async saveClientId(): Promise<void> {
    if (await this.store.saveClientId(this.clientId().trim())) this.clientIdDraft.set(null);
  }

  protected close(e: MouseEvent): void {
    if (e.target === e.currentTarget) this.store.settingsOpen.set(false);
  }
}

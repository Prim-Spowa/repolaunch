import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AppStore } from './core/app-store';

const SETUP_DOC = 'https://github.com/Prim-Spowa/RepoLaunch/blob/main/docs/06-documentation.md#créer-la-github-app';

/** Écran de connexion (US-01) : Client ID si absent, puis Device Flow avec le code à saisir. */
@Component({
  selector: 'rl-login',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="login">
      <div class="login-card">
        <div class="brand brand-lg"><span class="brand-mark">▶</span> RepoLaunch</div>
        <p class="muted">Relie ton compte GitHub et lance n'importe lequel de tes projets en un clic.</p>

        @switch (auth()?.state) {
          @case ('pending') {
            @if (pending(); as p) {
              <p>Saisis ce code sur la page GitHub qui vient de s'ouvrir :</p>
              <div class="device-code" data-testid="device-code">{{ p.userCode }}</div>
              <div class="row">
                <button class="btn" (click)="copy(p.userCode)">{{ copied() ? 'Copié ✓' : 'Copier le code' }}</button>
                <button class="btn" (click)="store.openExternal(p.verificationUri)">Rouvrir la page GitHub</button>
              </div>
              <p class="muted small"><span class="spinner"></span> En attente de ton autorisation…</p>
              <button class="btn btn-ghost" (click)="store.cancelSignIn()">Annuler</button>
            }
          }
          @default {
            @if (needsClientId()) {
              <p>Première utilisation : indique le <strong>Client ID</strong> de ta GitHub App (lecture seule).</p>
              <form class="row" (submit)="$event.preventDefault(); saveClientId()">
                <input class="input mono" placeholder="Iv23li…" [value]="clientId()" (input)="clientId.set($any($event.target).value)" aria-label="Client ID" />
                <button class="btn btn-primary" type="submit" [disabled]="!clientId().trim()">Enregistrer</button>
              </form>
              <button class="link" (click)="store.openExternal(setupDoc)">Comment créer la GitHub App (5 min) ?</button>
            } @else {
              <button class="btn btn-primary btn-lg" data-testid="sign-in" (click)="store.signIn()">Se connecter avec GitHub</button>
              <p class="muted small">
                Accès en lecture seule. Aucun mot de passe n'est saisi dans l'application ; le jeton est chiffré par Windows.
              </p>
            }
          }
        }
      </div>
    </section>
  `,
})
export class Login {
  protected readonly store = inject(AppStore);
  protected readonly setupDoc = SETUP_DOC;
  protected readonly auth = this.store.auth;
  protected readonly clientId = signal('');
  protected readonly copied = signal(false);
  protected readonly pending = computed(() => {
    const a = this.auth();
    return a?.state === 'pending' ? a : null;
  });
  protected readonly needsClientId = computed(() => {
    const a = this.auth();
    return a?.state === 'signedOut' && !a.clientIdConfigured;
  });

  protected async saveClientId(): Promise<void> {
    await this.store.saveClientId(this.clientId().trim());
  }

  protected async copy(code: string): Promise<void> {
    await navigator.clipboard?.writeText(code).catch(() => undefined);
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2000);
  }
}

import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AppStore } from './core/app-store';

/** Aperçu de la mise à jour du portfolio avant publication (US-39). */
@Component({
  selector: 'rl-portfolio-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.portfolioPreview(); as pv) {
      <div class="overlay" role="dialog" aria-modal="true" aria-label="Mise à jour du portfolio">
        <div class="dialog">
          <h2>Mettre à jour le portfolio</h2>
          <p class="small">Fichier : <span class="mono">{{ pv.file }}</span> dans <strong>{{ repoName(pv.portfolioRepo) }}</strong></p>

          @if (nothingToDo(pv)) {
            <p class="note">Le fichier est déjà à jour : rien à modifier.</p>
          }
          @if (pv.added.length) {
            <h3>Ajoutés ({{ pv.added.length }})</h3>
            <ul class="plain">@for (t of pv.added; track t) {<li class="pv-add">+ {{ t }}</li>}</ul>
          }
          @if (pv.updated.length) {
            <h3>Complétés ({{ pv.updated.length }})</h3>
            <ul class="plain">
              @for (u of pv.updated; track u.titre) {
                <li>{{ u.titre }} <span class="muted small">— {{ u.fields.join(', ') }}</span></li>
              }
            </ul>
          }
          @if (pv.removed.length) {
            <h3>Retirés ({{ pv.removed.length }})</h3>
            <ul class="plain">@for (t of pv.removed; track t) {<li class="pv-del">− {{ t }}</li>}</ul>
          }
          @if (pv.kept.length) {
            <h3>Conservés tels quels ({{ pv.kept.length }})</h3>
            <p class="muted small">Entrées sans dépôt GitHub correspondant : RepoLaunch n'y touche pas.</p>
            <ul class="plain">@for (t of pv.kept; track t) {<li>{{ t }}</li>}</ul>
          }
          <p class="muted small">
            Les champs déjà présents dans le fichier (retouches manuelles) sont conservés. Les logos des projets
            (<span class="mono">assets/logo.svg</span>) sont copiés dans le Portfolio. Le changement est ensuite
            commité et poussé directement sur la branche principale du Portfolio.
          </p>
          <div class="dialog-actions">
            <button class="btn" (click)="store.portfolioPreview.set(null)">Annuler</button>
            <button class="btn btn-primary" data-testid="write-portfolio" [disabled]="busy() || nothingToDo(pv)" (click)="write()">
              Mettre à jour et publier
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class PortfolioDialog {
  protected readonly store = inject(AppStore);
  protected readonly busy = signal(false);

  protected repoName(id: string): string {
    return this.store.projects().find((p) => p.id === id)?.name ?? id;
  }

  protected nothingToDo(pv: { added: string[]; updated: unknown[]; removed: string[] }): boolean {
    return pv.added.length + pv.updated.length + pv.removed.length === 0;
  }

  protected async write(): Promise<void> {
    this.busy.set(true);
    try {
      await this.store.writePortfolio();
    } finally {
      this.busy.set(false);
    }
  }
}

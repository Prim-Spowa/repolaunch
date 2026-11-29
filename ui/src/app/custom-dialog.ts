import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { AppStore } from './core/app-store';

interface RunRow {
  name: string;
  command: string;
}

/** Formulaire des commandes personnalisées d'un projet (US-34). */
@Component({
  selector: 'rl-custom-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.customFor(); as c) {
      <div class="overlay" role="dialog" aria-modal="true" aria-label="Commandes personnalisées">
        <form class="dialog" (submit)="$event.preventDefault(); save(c.projectId)">
          <h2>Commandes de {{ name(c.projectId) }}</h2>
          @if (c.reason) {
            <p class="note">{{ c.reason }}</p>
          }
          <p class="muted small">Elles remplacent la détection automatique et sont exécutées dans le dossier du projet.</p>

          <h3>Préparation <span class="muted small">(une commande par ligne, exécutées dans l'ordre)</span></h3>
          <textarea class="input mono" rows="4" placeholder="pip install -r requirements.txt" [value]="prepare()" (input)="prepare.set($any($event.target).value)"></textarea>

          <h3>Lancement</h3>
          @for (r of run(); track $index; let i = $index) {
            <div class="row">
              <input class="input name-input" placeholder="app" [value]="r.name" (input)="setRun(i, 'name', $any($event.target).value)" aria-label="Nom de la console" />
              <input class="input mono grow" placeholder="python main.py" [value]="r.command" (input)="setRun(i, 'command', $any($event.target).value)" aria-label="Commande" />
              @if (run().length > 1) {
                <button type="button" class="btn btn-ghost btn-sm" (click)="removeRun(i)" aria-label="Supprimer">✕</button>
              }
            </div>
          }
          @if (run().length < 5) {
            <button type="button" class="link" (click)="addRun()">+ Ajouter une commande de lancement</button>
          }

          <h3>Adresse à ouvrir <span class="muted small">(facultatif)</span></h3>
          <input class="input mono" placeholder="http://localhost:8000 (sinon détectée dans les journaux)" [value]="openUrl()" (input)="openUrl.set($any($event.target).value)" />

          <div class="dialog-actions">
            @if (c.value) {
              <button type="button" class="link danger" (click)="store.clearCustom(c.projectId)">Revenir à la détection automatique</button>
            }
            <span class="spacer"></span>
            <button type="button" class="btn" (click)="store.customFor.set(null)">Annuler</button>
            <button type="submit" class="btn btn-primary">Enregistrer</button>
          </div>
        </form>
      </div>
    }
  `,
})
export class CustomDialog {
  protected readonly store = inject(AppStore);
  protected readonly prepare = signal('');
  protected readonly run = signal<RunRow[]>([{ name: 'app', command: '' }]);
  protected readonly openUrl = signal('');

  constructor() {
    // Pré-remplit le formulaire à chaque ouverture.
    effect(() => {
      const c = this.store.customFor();
      if (!c) return;
      this.prepare.set(c.value?.prepare.join('\n') ?? '');
      this.run.set(c.value?.run.length ? c.value.run.map((r) => ({ ...r })) : [{ name: 'app', command: '' }]);
      this.openUrl.set(c.value?.openUrl ?? '');
    });
  }

  protected name(id: string): string {
    return this.store.projects().find((p) => p.id === id)?.name ?? id;
  }

  protected setRun(i: number, key: keyof RunRow, value: string): void {
    this.run.update((rows) => rows.map((r, j) => (j === i ? { ...r, [key]: value } : r)));
  }

  protected addRun(): void {
    this.run.update((rows) => [...rows, { name: `app${rows.length + 1}`, command: '' }]);
  }

  protected removeRun(i: number): void {
    this.run.update((rows) => rows.filter((_, j) => j !== i));
  }

  protected save(projectId: string): void {
    void this.store.saveCustom(projectId, {
      prepare: this.prepare().split(/\r?\n/).map((l) => l.trim()).filter(Boolean),
      run: this.run().filter((r) => r.command.trim()),
      ...(this.openUrl().trim() ? { openUrl: this.openUrl().trim() } : {}),
    });
  }
}

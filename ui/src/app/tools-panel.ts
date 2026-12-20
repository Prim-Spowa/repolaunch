import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import type { ToolId, ToolInfo } from '../../../shared/types';
import { AppStore } from './core/app-store';

/**
 * Panneau Outils (US-45, US-46) : versions installées, mises à jour disponibles, projets impactés
 * (et incompatibles avec la nouvelle version), mise à jour via winget après confirmation.
 */
@Component({
  selector: 'rl-tools-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (store.toolsOpen()) {
      <div class="overlay" (click)="close($event)">
        <aside class="drawer drawer-wide" role="dialog" aria-label="Outils">
          <header class="row">
            <h2>Outils</h2>
            <span class="spacer"></span>
            <button class="btn btn-sm" [disabled]="store.toolsLoading() || !!store.toolsUpdating()" (click)="store.loadTools()">⟳ Actualiser</button>
            <button class="btn btn-ghost btn-sm" (click)="store.toolsOpen.set(false)" aria-label="Fermer">✕</button>
          </header>
          <p class="muted small">Outils utilisés pour lancer tes projets. Les mises à jour disponibles sont fournies par winget.</p>

          @if (store.toolsLoading() && store.tools().length === 0) {
            <p class="muted"><span class="spinner"></span> Analyse des outils… (quelques secondes)</p>
          }

          @for (t of store.tools(); track t.id) {
            <section class="tool" [attr.data-testid]="'tool-' + t.id">
              <div class="row">
                <strong>{{ t.label }}</strong>
                @if (t.installed) {
                  <span class="mono small">{{ t.version }}</span>
                }
                @if (t.details && (t.id === 'node' || t.id === 'godot')) {
                  <span class="muted small">· {{ t.details }}</span>
                }
                <span class="spacer"></span>
                <span [class]="'badge ' + tone(t)">{{ statusLabel(t) }}</span>
              </div>

              @if (t.id === 'vscode') {
                <p class="muted small">Utilisé par le bouton « VS Code » des projets.</p>
              } @else if (t.note && t.impacted.length === 0) {
                <p class="muted small">{{ t.note }}</p>
              } @else if (t.impacted.length === 0) {
                <p class="muted small">Aucun projet cloné n'en dépend pour l'instant.</p>
              } @else {
                <p class="small impacted">
                  <span class="muted">Projets concernés :</span>
                  @for (p of t.impacted; track p.projectId) {
                    <span class="chip" [class.bad]="p.compatible === false" [title]="p.range ? 'Demande ' + p.range : ''">
                      {{ p.name }}@if (p.range) {<span class="mono"> {{ p.range }}</span>}
                      @if (p.compatible === false) { ✕ } @else if (p.compatible === true) { ✓ }
                      @if (p.running) { · en cours }
                    </span>
                  }
                </p>
              }

              @if (t.note && t.impacted.length > 0) {
                <p class="muted small">{{ t.note }}</p>
              }

              @if (confirming() === t.id) {
                <div class="confirm">
                  <p>
                    <strong>{{ t.installed ? 'Mettre à jour' : 'Installer' }} {{ t.label }}</strong>
                    @if (t.available) { vers <span class="mono">{{ t.available }}</span> }
                    avec <code>{{ t.installCommand }}</code> ?
                  </p>
                  @if (incompatible(t).length) {
                    <p class="warn-text small">
                      ⚠ Incompatible avec la nouvelle version : {{ incompatible(t).join(', ') }}. Ces projets risquent de ne plus se lancer.
                    </p>
                  }
                  @if (running(t).length) {
                    <p class="warn-text small">Arrête d'abord : {{ running(t).join(', ') }}.</p>
                  }
                  <p class="muted small">Windows peut demander une autorisation (fenêtre administrateur).</p>
                  <div class="row">
                    <button class="btn btn-sm" (click)="confirming.set(null)">Annuler</button>
                    <button class="btn btn-sm btn-primary" data-testid="confirm-tool-update" [disabled]="running(t).length > 0" (click)="update(t.id)">Confirmer</button>
                  </div>
                </div>
              } @else if (store.toolsUpdating() === t.id) {
                <p class="small"><span class="spinner"></span> {{ t.installed ? 'Mise à jour' : 'Installation' }} en cours…</p>
              } @else if (canAct(t)) {
                <div class="row">
                  <button class="btn btn-sm btn-accent" [attr.data-testid]="'update-' + t.id" [disabled]="!!store.toolsUpdating()" (click)="confirming.set(t.id)">
                    {{ t.installed ? 'Mettre à jour vers ' + t.available : 'Installer' }}
                  </button>
                  <button class="link small" (click)="store.openExternal(t.manualUrl)">Site officiel ↗</button>
                </div>
              }
            </section>
          }
        </aside>
      </div>
    }
  `,
})
export class ToolsPanel {
  protected readonly store = inject(AppStore);
  protected readonly confirming = signal<ToolId | null>(null);

  protected statusLabel(t: ToolInfo): string {
    if (!t.updatable) return t.installed ? 'Géré par RepoLaunch' : 'Pas encore téléchargé';
    if (!t.installed) return 'Non installé';
    if (t.available) return `Mise à jour : ${t.available}`;
    return t.updateKnown ? 'À jour' : 'Mise à jour : inconnue';
  }

  protected tone(t: ToolInfo): string {
    if (!t.updatable) return t.installed ? 'ok' : 'muted';
    if (!t.installed) return t.impacted.length ? 'danger' : 'muted';
    if (t.available) return 'warn';
    return t.updateKnown ? 'ok' : 'muted';
  }

  protected canAct(t: ToolInfo): boolean {
    return t.updatable && (!t.installed || !!t.available);
  }

  protected incompatible(t: ToolInfo): string[] {
    return t.impacted.filter((p) => p.compatible === false).map((p) => `${p.name} (${p.range})`);
  }

  protected running(t: ToolInfo): string[] {
    return t.impacted.filter((p) => p.running).map((p) => p.name);
  }

  protected async update(id: ToolId): Promise<void> {
    this.confirming.set(null);
    await this.store.updateTool(id);
  }

  protected close(e: MouseEvent): void {
    if (e.target === e.currentTarget && !this.store.toolsUpdating()) this.store.toolsOpen.set(false);
  }
}

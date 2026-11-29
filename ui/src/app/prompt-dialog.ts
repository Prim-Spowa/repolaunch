import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { AppStore } from './core/app-store';

const PREREQ_LABEL: Record<string, string> = { git: 'Git', node: 'Node.js', docker: 'Docker Desktop' };

/**
 * Confirmations demandées par le processus principal :
 * - plan avant la première exécution (US-14) ;
 * - installation d'un prérequis, avec avertissements des installations lourdes (US-27, US-28).
 */
@Component({
  selector: 'rl-prompt-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (prompt(); as req) {
      <div class="overlay" role="dialog" aria-modal="true" [attr.aria-label]="req.kind === 'confirmPlan' ? 'Plan de lancement' : 'Installation'">
        <div class="dialog">
          @if (req.kind === 'confirmPlan') {
            <h2>Lancer {{ projectName(req.projectId) }} ?</h2>
            <p>Type détecté : <strong>{{ req.plan.recipeLabel }}</strong>. Voici ce qui va être exécuté sur ton PC :</p>

            @if (req.plan.prerequisites.length) {
              <h3>Prérequis</h3>
              <ul class="plain">
                @for (r of req.plan.prerequisites; track r.id) {
                  <li>{{ prereqLabel[r.id] }} @if (r.range) {<span class="mono muted">{{ r.range }}</span>} — <span class="muted">{{ r.reason }}</span></li>
                }
              </ul>
            }
            @if (req.plan.steps.length) {
              <h3>Préparation</h3>
              <ol class="cmds">
                @for (s of req.plan.steps; track s.id) {
                  <li><span>{{ s.label }}@if (s.once) {<em class="muted"> (premier lancement seulement)</em>}</span><code>{{ s.command }}</code></li>
                }
              </ol>
            }
            <h3>Lancement</h3>
            <ol class="cmds">
              @for (p of req.plan.processes; track p.name) {
                <li>
                  @if (p.kind === 'terminal') {
                    <span>Terminal PowerShell ouvert dans le projet</span>
                    <details><summary class="muted small">Voir le script</summary><code class="block">{{ p.command }}</code></details>
                  } @else {
                    <span>Console « {{ p.name }} »</span><code>{{ p.command }}</code>
                  }
                </li>
              }
            </ol>
            @if (req.plan.openUrl) {
              <p class="muted small">
                Le navigateur s'ouvrira {{ req.plan.openUrl === 'auto' ? "sur l'adresse locale affichée par le serveur" : 'sur ' + req.plan.openUrl }}.
              </p>
            }
            @for (n of req.plan.notes; track n) {
              <p class="note small">{{ n }}</p>
            }
            <p class="muted small">Ce plan ne sera plus demandé tant qu'il ne change pas.</p>
            <div class="dialog-actions">
              <button class="btn" (click)="answer(req.id, false)">Annuler</button>
              <button class="btn btn-primary" data-testid="confirm-plan" (click)="answer(req.id, true)">Confirmer et lancer</button>
            </div>
          } @else {
            <h2>{{ req.prereq.label }} {{ req.prereq.installed ? 'doit être mis à jour' : 'est nécessaire' }}</h2>
            <p>{{ req.prereq.reason }}</p>
            <p class="small">
              @if (req.prereq.installed) {
                Version trouvée : <span class="mono">{{ req.prereq.version }}</span> — attendue : <span class="mono">{{ req.prereq.requiredRange }}</span>.
              } @else {
                Non trouvé sur ce PC.
              }
            </p>
            <p>RepoLaunch peut l'installer pour toi avec :</p>
            <code class="block">{{ req.prereq.installCommand }}</code>
            @if (req.prereq.heavy; as h) {
              <div class="heavy">
                <strong>Avant d'installer :</strong>
                <ul class="plain">
                  @if (h.admin) {
                    <li>Droits administrateur nécessaires (fenêtre de confirmation Windows).</li>
                  }
                  @if (h.reboot) {
                    <li>Un redémarrage du PC peut être nécessaire.</li>
                  }
                  <li>Environ {{ h.sizeMb >= 1000 ? (h.sizeMb / 1000) + ' Go' : h.sizeMb + ' Mo' }} à télécharger.</li>
                </ul>
                <p class="small">{{ h.note }}</p>
              </div>
            }
            <div class="dialog-actions">
              <button class="link" (click)="store.openExternal(req.prereq.manualUrl)">Installer moi-même</button>
              <span class="spacer"></span>
              <button class="btn" (click)="answer(req.id, false)">Refuser</button>
              <button class="btn btn-primary" data-testid="confirm-install" (click)="answer(req.id, true)">Installer</button>
            </div>
          }
        </div>
      </div>
    }
  `,
})
export class PromptDialog {
  protected readonly store = inject(AppStore);
  protected readonly prompt = this.store.currentPrompt;
  protected readonly prereqLabel = PREREQ_LABEL;
  private readonly names = computed(() => new Map(this.store.projects().map((p) => [p.id, p.name])));

  protected projectName(id: string): string {
    return this.names().get(id) ?? id;
  }

  protected answer(id: string, accepted: boolean): void {
    void this.store.answerPrompt(id, accepted);
  }
}

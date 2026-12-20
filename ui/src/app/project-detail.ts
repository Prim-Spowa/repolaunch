import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { describeSelfUpdate, describeStatus, runStateLabel, selfUpdateTone, statusTone } from '../../../shared/format';
import type { StepState } from '../../../shared/types';
import { AppStore } from './core/app-store';
import { ProjectLogo } from './project-logo';

const STEP_ICON: Record<StepState, string> = { pending: '○', running: '◌', done: '✓', skipped: '–', failed: '✕' };

/**
 * Détail d'un projet : actions (Lancer/Stop, Vérifier, Mettre à jour, commandes), étapes de
 * préparation (US-15) et consoles de logs par processus (US-17).
 */
@Component({
  selector: 'rl-project-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ProjectLogo],
  template: `
    @if (project(); as p) {
      <section class="detail">
        <header class="detail-head">
          <div class="detail-title">
            <rl-logo [name]="p.name" [size]="44" />
            <div>
              <h1>{{ p.name }}</h1>
              <div class="muted small">
                {{ p.owner }} · {{ p.defaultBranch }}
              </div>
            </div>
          </div>
          <div class="row">
            <button class="btn btn-ghost" (click)="store.openExternal(p.htmlUrl)">GitHub ↗</button>
            <button class="btn" data-testid="vscode" [disabled]="!p.cloned" [title]="p.cloned ? 'Ouvrir ' + (p.workdir || 'le projet') + ' dans VS Code' : 'Lance le projet une première fois pour le cloner'" (click)="store.openInVsCode(p.id)">
              ⌨ VS Code
            </button>
            @if (busy()) {
              <button class="btn btn-danger" data-testid="stop" (click)="store.stop(p.id)">■ Stop</button>
            } @else {
              <button
                class="btn btn-primary"
                data-testid="launch"
                [disabled]="p.isSelf"
                [title]="p.isSelf ? selfMessage : ''"
                (click)="store.launch(p.id)"
              >▶ Lancer</button>
            }
          </div>
        </header>

        <div class="detail-bar">
          <span class="badge" [class]="'badge ' + (p.cloned ? statusTone(p.status) : 'muted')">
            {{ p.cloned ? (p.status ? describeStatus(p.status) : 'Non vérifié') : 'Non cloné' }}
          </span>
          <span class="run-label"><span [class]="'run-dot ' + p.runState"></span> {{ runStateLabel(p.runState) }}</span>
          @if (p.detectedType) {
            <span class="type">{{ p.detectedType }}</span>
          }
          <span class="spacer"></span>
          @if (p.cloned) {
            <button class="btn btn-sm" (click)="store.check(p.id)">Vérifier</button>
          }
          @if (p.status && p.status.behind > 0) {
            <button class="btn btn-sm btn-accent" data-testid="pull" (click)="store.pull(p.id)">⇣ Mettre à jour</button>
          }
          <button class="btn btn-sm" (click)="store.openCustom(p.id)">{{ p.hasCustomCommands ? 'Mes commandes ✎' : 'Commandes…' }}</button>
        </div>
        @if (p.isSelf) {
          <p class="note small" data-testid="self-note">{{ selfMessage }} La vérification et la mise à jour restent possibles.</p>
          @if (p.selfUpdate; as u) {
            <p class="small" data-testid="self-version">
              <span class="badge" [class]="'badge ' + selfUpdateTone(u)">{{ describeSelfUpdate(u) }}</span>
              @if (u.state === 'behind' && u.installable) {
                <button class="btn btn-sm btn-accent" data-testid="update-self-detail" [disabled]="store.selfUpdating()" (click)="store.updateSelf()">
                  ⬆ Mettre à jour vers {{ u.latest }}
                </button>
                <span class="muted">Fonctionne dans l'application installée ; l'application se relance toute seule.</span>
              } @else if (u.state === 'behind') {
                <span class="muted" data-testid="self-not-published">
                  La version {{ u.latest }} n'est pas encore publiée dans les Releases GitHub : le bouton apparaîtra dès qu'elle le sera (quelques minutes après la mise en ligne).
                </span>
              }
              @if (u.error) {
                <span class="warn-text">{{ u.error }}</span>
              }
            </p>
          }
        }

        @if (!p.isPortfolio) {
          <label class="toggle small" data-testid="in-portfolio">
            <input type="checkbox" [checked]="p.inPortfolio" (change)="store.setInPortfolio(p.id, $any($event.target).checked)" />
            Afficher dans le portfolio
          </label>
        } @else {
          <p class="muted small">Ce dépôt est ton portfolio : utilise « Mettre à jour le portfolio » dans la barre du haut.</p>
        }

        <div class="folders" data-testid="folders">
          <div class="folder-row">
            <span class="folder-label">Emplacement</span>
            <span class="mono path-inline" [title]="p.targetPath">{{ p.targetPath }}</span>
            @if (!p.cloned) {
              <button class="btn btn-sm btn-ghost" data-testid="pick-clone" (click)="store.pickClonePath(p.id)">Emplacement…</button>
            }
          </div>
          <div class="folder-row">
            <span class="folder-label">Lancé depuis</span>
            <span class="mono path-inline">{{ p.workdir ? p.workdir : 'racine du projet' }}</span>
            @if (p.cloned) {
              <button class="btn btn-sm btn-ghost" data-testid="pick-workdir" (click)="store.pickWorkdir(p.id)">Changer…</button>
              @if (p.workdir) {
                <button class="btn btn-sm btn-ghost" (click)="store.resetWorkdir(p.id)">Racine</button>
              }
            } @else {
              <span class="muted small">(choix possible après le premier lancement)</span>
            }
          </div>
        </div>

        @if (p.status?.error) {
          <p class="warn-text small">{{ p.status?.error }}</p>
        }

        @if (steps().length > 0) {
          <ol class="steps" aria-label="Étapes du lancement">
            @for (s of steps(); track s.id) {
              <li [class]="'step ' + s.state">
                <span class="step-icon" [class.spin]="s.state === 'running'">{{ icon[s.state] }}</span>
                <span>{{ s.label }}</span>
                @if (s.error) {
                  <div class="step-error">{{ s.error }}</div>
                }
              </li>
            }
          </ol>
        }

        <div class="console">
          <div class="console-tabs" role="tablist">
            @for (c of channels(); track c) {
              <button role="tab" class="tab" [class.active]="c === activeChannel()" [attr.aria-selected]="c === activeChannel()" (click)="channel.set(c)">
                {{ c }}
              </button>
            }
            <span class="spacer"></span>
            @if (activeChannel()) {
              <button class="btn btn-sm btn-ghost" (click)="copyLogs()">{{ copied() ? 'Copié ✓' : 'Copier' }}</button>
              <button class="btn btn-sm btn-ghost" (click)="store.clearLogs(p.id, activeChannel()!)">Effacer</button>
            }
          </div>
          <pre class="console-body" #body (scroll)="onScroll()" data-testid="console">@for (l of lines(); track $index) {<span [class]="'log ' + l.stream">{{ l.text }}
</span>} @empty {<span class="muted">Les journaux apparaîtront ici au lancement.</span>}</pre>
        </div>
      </section>
    } @else {
      <section class="detail empty"><p class="muted">Sélectionne un projet.</p></section>
    }
  `,
})
export class ProjectDetail {
  protected readonly store = inject(AppStore);
  protected readonly icon = STEP_ICON;
  protected readonly selfMessage = "C'est RepoLaunch lui-même : l'application est déjà en cours d'utilisation, elle ne peut pas se relancer.";
  protected readonly describeStatus = describeStatus;
  protected readonly describeSelfUpdate = describeSelfUpdate;
  protected readonly selfUpdateTone = selfUpdateTone;
  protected readonly statusTone = statusTone;
  protected readonly runStateLabel = runStateLabel;
  protected readonly channel = signal<string | null>(null);
  protected readonly copied = signal(false);
  private readonly body = viewChild<ElementRef<HTMLPreElement>>('body');
  private stickToBottom = true;

  protected readonly project = this.store.selected;
  protected readonly busy = computed(() => {
    const s = this.project()?.runState;
    return s === 'running' || s === 'preparing';
  });
  protected readonly steps = computed(() => this.store.steps()[this.project()?.id ?? ''] ?? []);
  private readonly projectLogs = computed(() => this.store.logs()[this.project()?.id ?? ''] ?? {});
  protected readonly channels = computed(() => Object.keys(this.projectLogs()));
  /** Console affichée : celle choisie, sinon la dernière apparue (le service démarré). */
  protected readonly activeChannel = computed(() => {
    const chosen = this.channel();
    const all = this.channels();
    return chosen && all.includes(chosen) ? chosen : (all.at(-1) ?? null);
  });
  protected readonly lines = computed(() => this.projectLogs()[this.activeChannel() ?? ''] ?? []);

  constructor() {
    // Défilement automatique tant que l'utilisateur est en bas de la console.
    effect(() => {
      this.lines();
      const el = this.body()?.nativeElement;
      if (el && this.stickToBottom) queueMicrotask(() => (el.scrollTop = el.scrollHeight));
    });
    effect(() => {
      this.project();
      this.channel.set(null);
      this.stickToBottom = true;
    });
  }

  protected onScroll(): void {
    const el = this.body()?.nativeElement;
    if (el) this.stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  }

  protected async copyLogs(): Promise<void> {
    await navigator.clipboard?.writeText(this.lines().map((l) => l.text).join('\n')).catch(() => undefined);
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2000);
  }
}

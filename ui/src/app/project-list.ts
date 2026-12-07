import { ChangeDetectionStrategy, Component, ElementRef, HostListener, inject, viewChild } from '@angular/core';
import { KIND_LABELS, describeSelfUpdate, describeStatus, relativeDate, runStateLabel, selfUpdateTone, statusTone } from '../../../shared/format';
import type { ProjectKind } from '../../../shared/types';
import { AppStore } from './core/app-store';
import { ProjectLogo } from './project-logo';

/** Liste des projets (US-07, US-08) : une carte par dépôt, avec type, statut et état d'exécution. */
@Component({
  selector: 'rl-project-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ProjectLogo],
  template: `
    <div class="search">
      <input
        #searchBox
        class="input"
        type="search"
        placeholder="Rechercher un projet…  (Ctrl+K)"
        aria-label="Rechercher un projet"
        data-testid="search"
        [value]="store.search()"
        (input)="store.search.set($any($event.target).value)"
        (keydown.escape)="store.search.set('')"
      />
      @if (store.search()) {
        <span class="muted small search-count">{{ store.filteredProjects().length }} / {{ store.projects().length }}</span>
      }
    </div>
    <div class="kind-filter" role="group" aria-label="Filtrer par type">
      @for (k of kinds; track k.id) {
        <button
          class="kind-chip"
          [class.active]="store.kindFilter() === k.id"
          [attr.aria-pressed]="store.kindFilter() === k.id"
          [attr.data-testid]="'kind-' + k.id"
          (click)="store.kindFilter.set(k.id)"
        >{{ k.label }} <span class="kind-count">{{ store.kindCounts()[k.id] }}</span></button>
      }
    </div>
    <div class="kind-filter" role="group" aria-label="Filtrer par visibilité">
      @for (v of visibilities; track v.id) {
        <button
          class="kind-chip"
          [class.active]="store.visibilityFilter() === v.id"
          [attr.aria-pressed]="store.visibilityFilter() === v.id"
          [attr.data-testid]="'vis-' + v.id"
          (click)="store.visibilityFilter.set(v.id)"
        >{{ v.label }} <span class="kind-count">{{ store.visibilityCounts()[v.id] }}</span></button>
      }
    </div>
    <nav class="project-list" aria-label="Projets">
      @if (store.loadingProjects() && store.projects().length === 0) {
        <p class="muted pad"><span class="spinner"></span> Chargement de tes dépôts…</p>
      }
      @if (!store.loadingProjects() && store.projects().length === 0) {
        <div class="pad">
          <p>Aucun dépôt visible.</p>
          <p class="muted small">Vérifie que ta GitHub App est installée sur tes dépôts (Paramètres → Gérer les dépôts autorisés).</p>
        </div>
      }
      @if (store.projects().length > 0 && store.filteredProjects().length === 0) {
        <p class="muted pad" data-testid="no-match">
          Aucun projet ne correspond{{ store.search() ? ' à « ' + store.search() + ' »' : '' }}{{ store.kindFilter() !== 'all' ? ' dans le filtre ' + kindLabel(store.kindFilter()) : '' }}{{ store.visibilityFilter() !== 'all' ? ' (' + (store.visibilityFilter() === 'private' ? 'privés' : 'publics') + ')' : '' }}.
        </p>
      }
      @for (p of store.filteredProjects(); track p.id) {
        <button
          class="project-card"
          [class.selected]="p.id === store.selectedId()"
          [attr.aria-current]="p.id === store.selectedId()"
          [attr.data-testid]="'project-' + p.name"
          (click)="store.select(p.id)"
        >
          <div class="card-top">
            <span class="run-dot" [class]="'run-dot ' + p.runState" [title]="runStateLabel(p.runState)"></span>
            <rl-logo [name]="p.name" [size]="22" />
            <span class="card-name">{{ p.name }}</span>
            @if (p.private) {
              <span class="tag">Privé</span>
            }
            @if (p.archived) {
              <span class="tag">Archivé</span>
            }
            @if (p.isSelf) {
              <span class="tag">Cette application</span>
            }
            @if (p.inPortfolio) {
              <span class="tag tag-accent">Portfolio</span>
            }
            @if (p.isPortfolio) {
              <span class="tag tag-accent">Site portfolio</span>
            }
          </div>
          @if (p.description) {
            <div class="card-desc">{{ p.description }}</div>
          }
          <div class="card-meta">
            @if (p.language) {
              <span>{{ p.language }}</span>
            }
            <span>{{ relativeDate(p.pushedAt) }}</span>
          </div>
          <div class="card-bottom">
            @if (p.cloned) {
              <span class="type">{{ p.detectedType ?? 'Type inconnu' }}</span>
              <span class="badge" [class]="'badge ' + statusTone(p.status)">{{ p.status ? describeStatus(p.status) : 'Non vérifié' }}</span>
            } @else {
              <span class="badge muted">Non cloné</span>
            }
            @if (p.selfUpdate; as u) {
              <span class="badge" [class]="'badge ' + selfUpdateTone(u)" data-testid="self-update" [title]="u.error ?? ''">{{ describeSelfUpdate(u) }}</span>
            }
          </div>
        </button>
      }
    </nav>
    <p class="private-hint small" data-testid="private-hint" [class.warn-text]="store.projects().length > 0 && store.visibilityCounts().private === 0">
      @if (store.projects().length > 0 && store.visibilityCounts().private === 0) {
        Aucun dépôt privé visible.
      } @else {
        Un dépôt privé manque ?
      }
      <button class="link" (click)="store.openExternal('https://github.com/settings/installations')">Autoriser RepoLaunch sur mes dépôts ↗</button>
    </p>
  `,
})
export class ProjectList {
  protected readonly store = inject(AppStore);
  protected readonly describeStatus = describeStatus;
  protected readonly statusTone = statusTone;
  protected readonly relativeDate = relativeDate;
  protected readonly runStateLabel = runStateLabel;
  protected readonly describeSelfUpdate = describeSelfUpdate;
  protected readonly selfUpdateTone = selfUpdateTone;
  protected readonly visibilities: { id: 'all' | 'public' | 'private'; label: string }[] = [
    { id: 'all', label: 'Tous' },
    { id: 'public', label: 'Publics' },
    { id: 'private', label: 'Privés' },
  ];
  protected readonly kinds: { id: 'all' | ProjectKind; label: string }[] = [
    { id: 'all', label: 'Tous' },
    { id: 'web', label: KIND_LABELS.web },
    { id: 'cli', label: KIND_LABELS.cli },
    { id: 'action', label: KIND_LABELS.action },
  ];
  protected kindLabel(k: 'all' | ProjectKind): string {
    return k === 'all' ? '' : KIND_LABELS[k];
  }
  private readonly searchBox = viewChild<ElementRef<HTMLInputElement>>('searchBox');

  /** Ctrl+K (ou Ctrl+F) : place le curseur dans la recherche. */
  @HostListener('document:keydown', ['$event'])
  protected onKey(e: KeyboardEvent): void {
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'f')) {
      e.preventDefault();
      this.searchBox()?.nativeElement.focus();
    }
  }
}

import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { logoPath } from '../../../shared/format';

/** Logo d'un projet : l'image embarquée si elle existe, sinon une pastille avec l'initiale du dépôt. */
@Component({
  selector: 'rl-logo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (src(); as s) {
      <img class="logo-img" [src]="s" alt="" [style.width.px]="size()" [style.height.px]="size()" />
    } @else {
      <span class="logo-fallback" aria-hidden="true" [style.width.px]="size()" [style.height.px]="size()" [style.font-size.px]="size() * 0.5">{{ initial() }}</span>
    }
  `,
  styles: `
    :host { display: inline-flex; flex: none; }
    .logo-img { display: block; border-radius: 22%; }
    .logo-fallback {
      display: inline-flex; align-items: center; justify-content: center; border-radius: 22%;
      background: var(--panel, #1e242c); border: 1px solid var(--line, #2c343e); color: var(--muted, #8b95a1); font-weight: 700;
    }
  `,
})
export class ProjectLogo {
  readonly name = input.required<string>();
  readonly size = input(20);
  protected readonly src = computed(() => logoPath(this.name()));
  protected readonly initial = computed(() => this.name().charAt(0).toUpperCase());
}

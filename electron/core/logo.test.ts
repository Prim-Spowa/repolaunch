import { describe, expect, it } from 'vitest';
import { LOGO_NAMES, logoPath } from '../../shared/format';

describe('logoPath', () => {
  it('renvoie le chemin du logo en minuscules, quelle que soit la casse du dépôt', () => {
    expect(logoPath('FeuVert')).toBe('logos/feuvert.svg');
    expect(logoPath('Secu-Echo')).toBe('logos/secu-echo.svg');
  });

  it("renvoie null pour un dépôt sans logo", () => {
    expect(logoPath('inconnu')).toBeNull();
  });

  it('chaque logo déclaré existe dans ui/public/logos', async () => {
    const { existsSync } = await import('node:fs');
    for (const n of LOGO_NAMES) expect(existsSync(`ui/public/logos/${n}.svg`), n).toBe(true);
  });
});

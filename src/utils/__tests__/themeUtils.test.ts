import { describe, it, expect } from 'vitest';
import {
  ACCENT_PRESETS,
  DEFAULT_ACCENT_PRESET,
  isValidAccentPreset,
  getAccentPresetConfig,
  getAccentTokensForMode,
} from '../themeUtils';

describe('themeUtils', () => {
  it('defines all 5 brand accent presets with complete light and dark tokens', () => {
    const ids = Object.keys(ACCENT_PRESETS);
    expect(ids).toEqual(['amber', 'crimson', 'cobalt', 'emerald', 'teal']);

    for (const id of ids) {
      const cfg = ACCENT_PRESETS[id as keyof typeof ACCENT_PRESETS];
      expect(cfg.id).toBe(id);
      expect(cfg.swatchHex).toMatch(/^#[0-9a-f]{6}$/i);

      expect(cfg.light.accent).toMatch(/^#[0-9a-f]{6}$/i);
      expect(cfg.light.accent2).toMatch(/^#[0-9a-f]{6}$/i);
      expect(cfg.light.accentDim).toContain('rgba(');
      expect(cfg.light.accentFg).toMatch(/^#[0-9a-f]{6}$/i);

      expect(cfg.dark.accent).toMatch(/^#[0-9a-f]{6}$/i);
      expect(cfg.dark.accent2).toMatch(/^#[0-9a-f]{6}$/i);
      expect(cfg.dark.accentDim).toContain('rgba(');
      expect(cfg.dark.accentFg).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('uses dark foreground text for high-luminance dark mode accents (amber, emerald, teal)', () => {
    expect(getAccentTokensForMode('amber', true).accentFg).not.toBe('#ffffff');
    expect(getAccentTokensForMode('emerald', true).accentFg).not.toBe('#ffffff');
    expect(getAccentTokensForMode('teal', true).accentFg).not.toBe('#ffffff');

    expect(getAccentTokensForMode('crimson', true).accentFg).toBe('#ffffff');
    expect(getAccentTokensForMode('cobalt', true).accentFg).toBe('#ffffff');
  });

  it('validates accent preset IDs and falls back safely to default', () => {
    expect(isValidAccentPreset('amber')).toBe(true);
    expect(isValidAccentPreset('teal')).toBe(true);
    expect(isValidAccentPreset('purple')).toBe(false);
    expect(isValidAccentPreset(null)).toBe(false);
    expect(isValidAccentPreset(undefined)).toBe(false);

    expect(DEFAULT_ACCENT_PRESET).toBe('crimson');
    expect(ACCENT_PRESETS.crimson.light.accent).toBe('#92062a');
    expect(getAccentPresetConfig('cobalt').id).toBe('cobalt');
    expect(getAccentPresetConfig('unknown-preset').id).toBe(DEFAULT_ACCENT_PRESET);
    expect(getAccentPresetConfig(undefined).id).toBe(DEFAULT_ACCENT_PRESET);
  });
});

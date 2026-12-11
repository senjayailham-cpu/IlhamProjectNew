import { AccentPresetId } from '../types';

export type DensityMode = 'comfortable' | 'compact';

export interface AccentColorTokens {
  accent: string;
  accent2: string;
  accentDim: string;
  accentFg: string;
}

export interface AccentPresetConfig {
  id: AccentPresetId;
  label: string;
  description: string;
  swatchHex: string;
  light: AccentColorTokens;
  dark: AccentColorTokens;
}

export const DEFAULT_ACCENT_PRESET: AccentPresetId = 'amber';

export const ACCENT_PRESETS: Record<AccentPresetId, AccentPresetConfig> = {
  amber: {
    id: 'amber',
    label: 'Industrial Amber',
    description: 'High-visibility construction gold',
    swatchHex: '#d97706',
    light: {
      accent: '#d97706',
      accent2: '#b45309',
      accentDim: 'rgba(217, 119, 6, 0.11)',
      accentFg: '#ffffff',
    },
    dark: {
      accent: '#f59e0b',
      accent2: '#d97706',
      accentDim: 'rgba(245, 158, 11, 0.20)',
      accentFg: '#0f172a',
    },
  },
  crimson: {
    id: 'crimson',
    label: 'Engineering Crimson',
    description: 'Precision steel-works maroon',
    swatchHex: '#9b1c2e',
    light: {
      accent: '#9b1c2e',
      accent2: '#7a1422',
      accentDim: 'rgba(155, 28, 46, 0.10)',
      accentFg: '#ffffff',
    },
    dark: {
      accent: '#e11d48',
      accent2: '#be123c',
      accentDim: 'rgba(225, 29, 72, 0.22)',
      accentFg: '#ffffff',
    },
  },
  cobalt: {
    id: 'cobalt',
    label: 'Marine Cobalt',
    description: 'Crisp technical blueprint blue',
    swatchHex: '#2563eb',
    light: {
      accent: '#2563eb',
      accent2: '#1d4ed8',
      accentDim: 'rgba(37, 99, 235, 0.10)',
      accentFg: '#ffffff',
    },
    dark: {
      accent: '#3b82f6',
      accent2: '#2563eb',
      accentDim: 'rgba(59, 130, 246, 0.22)',
      accentFg: '#ffffff',
    },
  },
  emerald: {
    id: 'emerald',
    label: 'Site Emerald',
    description: 'Field operations & safety green',
    swatchHex: '#059669',
    light: {
      accent: '#059669',
      accent2: '#047857',
      accentDim: 'rgba(5, 150, 105, 0.10)',
      accentFg: '#ffffff',
    },
    dark: {
      accent: '#10b981',
      accent2: '#059669',
      accentDim: 'rgba(16, 185, 129, 0.20)',
      accentFg: '#052e16',
    },
  },
  teal: {
    id: 'teal',
    label: 'Offshore Teal',
    description: 'Deep ocean-rig cyan slate',
    swatchHex: '#0d9488',
    light: {
      accent: '#0d9488',
      accent2: '#0f766e',
      accentDim: 'rgba(13, 148, 136, 0.10)',
      accentFg: '#ffffff',
    },
    dark: {
      accent: '#14b8a6',
      accent2: '#0d9488',
      accentDim: 'rgba(20, 184, 166, 0.20)',
      accentFg: '#042f2e',
    },
  },
};

export function isValidAccentPreset(value: unknown): value is AccentPresetId {
  return (
    value === 'amber' ||
    value === 'crimson' ||
    value === 'cobalt' ||
    value === 'emerald' ||
    value === 'teal'
  );
}

export function getAccentPresetConfig(preset?: string | null): AccentPresetConfig {
  if (isValidAccentPreset(preset)) {
    return ACCENT_PRESETS[preset];
  }
  return ACCENT_PRESETS[DEFAULT_ACCENT_PRESET];
}

export function getAccentTokensForMode(
  preset: string | null | undefined,
  isDark: boolean
): AccentColorTokens {
  const cfg = getAccentPresetConfig(preset);
  return isDark ? cfg.dark : cfg.light;
}

export interface AppearanceOptions {
  isDark: boolean;
  accentPreset?: AccentPresetId;
  densityMode?: DensityMode;
  highContrast?: boolean;
}

export function applyAppearanceToDOM({
  isDark,
  accentPreset = DEFAULT_ACCENT_PRESET,
  densityMode = 'comfortable',
  highContrast = false,
}: AppearanceOptions): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const root = document.documentElement;

  if (isDark) {
    root.classList.add('dark');
    root.style.colorScheme = 'dark';
  } else {
    root.classList.remove('dark');
    root.style.colorScheme = 'light';
  }

  if (densityMode === 'compact') {
    root.classList.add('density-compact');
  } else {
    root.classList.remove('density-compact');
  }

  if (highContrast) {
    root.classList.add('high-contrast');
  } else {
    root.classList.remove('high-contrast');
  }

  const tokens = getAccentTokensForMode(accentPreset, isDark);
  root.style.setProperty('--accent', tokens.accent);
  root.style.setProperty('--accent2', tokens.accent2);
  root.style.setProperty('--accent-dim', tokens.accentDim);
  root.style.setProperty('--accent-fg', tokens.accentFg);
  root.dataset.accentPreset = getAccentPresetConfig(accentPreset).id;

  const metaThemeColors = document.querySelectorAll('meta[name="theme-color"]');
  const chromeColor = isDark ? '#090d16' : '#f1f5f9';
  metaThemeColors.forEach((el) => el.setAttribute('content', chromeColor));
}

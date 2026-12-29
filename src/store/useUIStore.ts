import { create } from 'zustand';
import { DeepLinkTarget, getMappedRootTab } from '../utils/deepLinkUtils';
import { AccentPresetId } from '../types';
import {
  applyAppearanceToDOM,
  DEFAULT_ACCENT_PRESET,
  DensityMode,
  isValidAccentPreset,
} from '../utils/themeUtils';
import { getLocalDateStr, getLocalMonthStr } from '../utils/pureHelpers';

export interface DeleteConfirmState {
  isOpen: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
}

export interface QuickOrderOptions {
  items?: Array<{ materialId: string; qty?: number }>;
  category?: 'all' | 'consumable' | 'material' | 'low_stock';
  projectId?: string;
  notes?: string;
}

interface UIStore {
  // Navigation & Tabs
  activeTab: string;
  setActiveTab: (tab: string) => void;

  // Contextual Cross-Module Deep Linking
  pendingDeepLink: DeepLinkTarget | null;
  navigateDeepLink: (target: DeepLinkTarget) => void;
  clearDeepLink: () => void;

  // Mobile Menu
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  toggleMobileMenu: () => void;

  // Filters & Search
  selectedMonth: string;
  setSelectedMonth: (month: string) => void;
  reportDate: string;
  setReportDate: (date: string) => void;
  projectSearchQuery: string;
  setProjectSearchQuery: (query: string) => void;
  currentTabMonthFilter: string;
  setCurrentTabMonthFilter: (filter: string) => void;

  // Modals & Dialogs
  deleteConfirm: DeleteConfirmState;
  setDeleteConfirm: (confirmState: DeleteConfirmState | ((prev: DeleteConfirmState) => DeleteConfirmState)) => void;
  closeDeleteConfirm: () => void;

  // Spotlight Modal State
  spotlightProjectId: string | null;
  isSpotlightOpen: boolean;
  openSpotlight: (projectId: string) => void;
  closeSpotlight: () => void;

  // QR Action Panel State
  qrProjectId: string | null;
  isQrPanelOpen: boolean;
  openQrPanel: (projectId: string) => void;
  closeQrPanel: () => void;
  isQrScannerOpen: boolean;
  setQrScannerOpen: (open: boolean) => void;

  // My Profile Modal State
  isProfileModalOpen: boolean;
  setProfileModalOpen: (open: boolean) => void;

  // Quick Order Modal State (Material & Consumable)
  isQuickOrderOpen: boolean;
  quickOrderOptions: QuickOrderOptions | null;
  openQuickOrder: (options?: QuickOrderOptions) => void;
  closeQuickOrder: () => void;

  // Shop Floor Mode (Tablet-Friendly)
  shopFloorMode: boolean;
  setShopFloorMode: (mode: boolean | ((prev: boolean) => boolean)) => void;
  toggleShopFloorMode: () => void;

  // Global Focus / Full-Screen Workspace Mode
  focusMode: boolean;
  setFocusMode: (enabled: boolean) => void;
  toggleFocusMode: () => void;
  isFullscreenGuideOpen: boolean;
  setFullscreenGuideOpen: (open: boolean) => void;
  fullscreenToast: string | null;
  setFullscreenToast: (msg: string | null) => void;

  // Dark / Light Theme, Brand Accent, View Density & High-Contrast Shop Floor Mode
  theme: 'dark' | 'light' | 'system';
  isDark: boolean;
  setTheme: (theme: 'dark' | 'light' | 'system') => void;
  toggleTheme: () => void;

  accentPreset: AccentPresetId;
  setAccentPreset: (preset: AccentPresetId) => void;

  densityMode: DensityMode;
  setDensityMode: (mode: DensityMode) => void;
  toggleDensityMode: () => void;

  highContrast: boolean;
  setHighContrast: (enabled: boolean) => void;
  toggleHighContrast: () => void;

  // Custom App Background
  backgroundImage: string;
  backgroundOpacity: number;
  setBackgroundImage: (image: string) => boolean;
  setBackgroundOpacity: (opacity: number) => void;
  resetBackground: () => void;
}

const getInitialTheme = (): 'dark' | 'light' | 'system' => {
  if (typeof window === 'undefined') return 'dark';
  try {
    const stored = localStorage.getItem('theme');
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      return stored;
    }
  } catch {}
  return 'dark';
};

const resolveIsDark = (theme: 'dark' | 'light' | 'system'): boolean => {
  if (typeof window === 'undefined') return true;
  if (theme === 'system') {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  return theme === 'dark';
};

const getInitialAccentPreset = (): AccentPresetId => {
  if (typeof window === 'undefined') return DEFAULT_ACCENT_PRESET;
  try {
    const stored = localStorage.getItem('epc_accent_preset');
    if (isValidAccentPreset(stored)) return stored;
  } catch {}
  return DEFAULT_ACCENT_PRESET;
};

const getInitialDensityMode = (): DensityMode => {
  if (typeof window === 'undefined') return 'comfortable';
  try {
    const stored = localStorage.getItem('epc_density_mode');
    if (stored === 'compact' || stored === 'comfortable') return stored;
  } catch {}
  return 'comfortable';
};

const getInitialHighContrast = (): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem('epc_high_contrast') === 'true';
  } catch {}
  return false;
};

const persistThemeStorage = (theme: 'dark' | 'light' | 'system') => {
  try {
    localStorage.setItem('theme', theme);
  } catch {}
};

const DEFAULT_BG = '';
const DEFAULT_BG_OPACITY = 0;

const getInitialBackground = (): string => {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem('app_background_image') || '';
  } catch {}
  return '';
};

const getInitialBackgroundOpacity = (): number => {
  if (typeof window === 'undefined') return DEFAULT_BG_OPACITY;
  try {
    const stored = localStorage.getItem('app_background_opacity');
    if (stored !== null) {
      const parsed = Number(stored);
      if (!isNaN(parsed) && parsed >= 0 && parsed <= 100) return parsed;
    }
  } catch {}
  return DEFAULT_BG_OPACITY;
};

const initialTheme = getInitialTheme();
const initialIsDark = resolveIsDark(initialTheme);
const initialAccentPreset = getInitialAccentPreset();
const initialDensityMode = getInitialDensityMode();
const initialHighContrast = getInitialHighContrast();

if (typeof window !== 'undefined') {
  applyAppearanceToDOM({
    isDark: initialIsDark,
    accentPreset: initialAccentPreset,
    densityMode: initialDensityMode,
    highContrast: initialHighContrast,
  });
}

export const useUIStore = create<UIStore>((set, get) => ({
  // Navigation & Tabs
  activeTab: 'dash',
  setActiveTab: (tab) => set({ activeTab: tab }),

  // Contextual Cross-Module Deep Linking
  pendingDeepLink: null,
  navigateDeepLink: (target) => {
    const mappedRoot = getMappedRootTab(target);
    set((state) => ({
      pendingDeepLink: target,
      activeTab: mappedRoot,
      projectSearchQuery:
        target.tab === 'projects' && target.searchQuery !== undefined
          ? target.searchQuery
          : state.projectSearchQuery,
      // Dismiss floating overlays so the destination page is immediately focused
      isSpotlightOpen:
        target.tab === 'projects' && target.openSpotlightProjectId
          ? true
          : false,
      spotlightProjectId:
        target.tab === 'projects' && target.openSpotlightProjectId
          ? target.openSpotlightProjectId
          : target.tab === 'projects'
            ? state.spotlightProjectId
            : null,
      isQrPanelOpen: false,
      qrProjectId: null,
      isQrScannerOpen: false,
      mobileMenuOpen: false,
    }));
  },
  clearDeepLink: () => set({ pendingDeepLink: null }),

  // Mobile Menu
  mobileMenuOpen: false,
  setMobileMenuOpen: (open) =>
    set((state) => ({
      mobileMenuOpen: typeof open === 'function' ? open(state.mobileMenuOpen) : open
    })),
  toggleMobileMenu: () => set((state) => ({ mobileMenuOpen: !state.mobileMenuOpen })),

  // Shop Floor Mode
  shopFloorMode: (() => {
    if (typeof window === 'undefined') return false;
    try {
      return (localStorage.getItem('epc_shopfloor_mode') ?? localStorage.getItem('austin_shopfloor_mode')) === 'true';
    } catch {
      return false;
    }
  })(),
  setShopFloorMode: (mode) =>
    set((state) => {
      const nextMode = typeof mode === 'function' ? mode(state.shopFloorMode) : mode;
      try {
        localStorage.setItem('epc_shopfloor_mode', nextMode ? 'true' : 'false');
      } catch {}
      return { shopFloorMode: nextMode };
    }),
  toggleShopFloorMode: () =>
    set((state) => {
      const nextMode = !state.shopFloorMode;
      try {
        localStorage.setItem('epc_shopfloor_mode', nextMode ? 'true' : 'false');
      } catch {}
      return { shopFloorMode: nextMode };
    }),

  // Global Focus / Full-Screen Workspace Mode
  focusMode: false,
  setFocusMode: (focusMode) => set({ focusMode }),
  toggleFocusMode: () => set((state) => ({ focusMode: !state.focusMode })),
  isFullscreenGuideOpen: false,
  setFullscreenGuideOpen: (isFullscreenGuideOpen) => set({ isFullscreenGuideOpen }),
  fullscreenToast: null,
  setFullscreenToast: (fullscreenToast) => set({ fullscreenToast }),

  // Filters & Search
  selectedMonth: getLocalMonthStr(),
  setSelectedMonth: (selectedMonth) => set({ selectedMonth }),
  reportDate: getLocalDateStr(),
  setReportDate: (reportDate) => set({ reportDate }),
  projectSearchQuery: '',
  setProjectSearchQuery: (projectSearchQuery) => set({ projectSearchQuery }),
  currentTabMonthFilter: '',
  setCurrentTabMonthFilter: (currentTabMonthFilter) => set({ currentTabMonthFilter }),

  // Modals & Dialogs
  deleteConfirm: {
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {}
  },
  setDeleteConfirm: (confirmState) =>
    set((state) => ({
      deleteConfirm: typeof confirmState === 'function' ? confirmState(state.deleteConfirm) : confirmState
    })),
  closeDeleteConfirm: () =>
    set({
      deleteConfirm: {
        isOpen: false,
        title: '',
        message: '',
        onConfirm: () => {}
      }
    }),

  // Spotlight Modal State
  spotlightProjectId: null,
  isSpotlightOpen: false,
  openSpotlight: (spotlightProjectId) => set({ spotlightProjectId, isSpotlightOpen: true }),
  closeSpotlight: () => set({ isSpotlightOpen: false, spotlightProjectId: null }),

  // QR Action Panel State
  qrProjectId: null,
  isQrPanelOpen: false,
  openQrPanel: (qrProjectId) => set({ qrProjectId, isQrPanelOpen: true }),
  closeQrPanel: () => set({ isQrPanelOpen: false, qrProjectId: null }),
  isQrScannerOpen: false,
  setQrScannerOpen: (isQrScannerOpen) => set({ isQrScannerOpen }),

  // My Profile Modal State
  isProfileModalOpen: false,
  setProfileModalOpen: (isProfileModalOpen) => set({ isProfileModalOpen }),

  // Quick Order Modal State
  isQuickOrderOpen: false,
  quickOrderOptions: null,
  openQuickOrder: (options) =>
    set({
      isQuickOrderOpen: true,
      quickOrderOptions: options || null,
    }),
  closeQuickOrder: () =>
    set({
      isQuickOrderOpen: false,
      quickOrderOptions: null,
    }),

  // Dark / Light Theme, Brand Accent, Density & High-Contrast Mode
  theme: initialTheme,
  isDark: initialIsDark,
  setTheme: (theme) => {
    const isDark = resolveIsDark(theme);
    const { accentPreset, densityMode, highContrast } = get();
    persistThemeStorage(theme);
    applyAppearanceToDOM({ isDark, accentPreset, densityMode, highContrast });
    set({ theme, isDark });
  },
  toggleTheme: () => {
    const { isDark: currentIsDark, accentPreset, densityMode, highContrast } = get();
    const nextTheme = currentIsDark ? 'light' : 'dark';
    const nextIsDark = !currentIsDark;
    persistThemeStorage(nextTheme);
    applyAppearanceToDOM({ isDark: nextIsDark, accentPreset, densityMode, highContrast });
    set({ theme: nextTheme, isDark: nextIsDark });
  },

  accentPreset: initialAccentPreset,
  setAccentPreset: (accentPreset) => {
    const safePreset = isValidAccentPreset(accentPreset) ? accentPreset : DEFAULT_ACCENT_PRESET;
    try {
      localStorage.setItem('epc_accent_preset', safePreset);
    } catch {}
    const { isDark, densityMode, highContrast } = get();
    applyAppearanceToDOM({ isDark, accentPreset: safePreset, densityMode, highContrast });
    set({ accentPreset: safePreset });
  },

  densityMode: initialDensityMode,
  setDensityMode: (densityMode) => {
    try {
      localStorage.setItem('epc_density_mode', densityMode);
    } catch {}
    const { isDark, accentPreset, highContrast } = get();
    applyAppearanceToDOM({ isDark, accentPreset, densityMode, highContrast });
    set({ densityMode });
  },
  toggleDensityMode: () => {
    const next: DensityMode = get().densityMode === 'compact' ? 'comfortable' : 'compact';
    get().setDensityMode(next);
  },

  highContrast: initialHighContrast,
  setHighContrast: (highContrast) => {
    try {
      localStorage.setItem('epc_high_contrast', highContrast ? 'true' : 'false');
    } catch {}
    const { isDark, accentPreset, densityMode } = get();
    applyAppearanceToDOM({ isDark, accentPreset, densityMode, highContrast });
    set({ highContrast });
  },
  toggleHighContrast: () => {
    get().setHighContrast(!get().highContrast);
  },

  // Custom App Background
  backgroundImage: getInitialBackground(),
  backgroundOpacity: getInitialBackgroundOpacity(),
  setBackgroundImage: (backgroundImage) => {
    try {
      if (backgroundImage) {
        localStorage.setItem('app_background_image', backgroundImage);
      } else {
        localStorage.removeItem('app_background_image');
      }
      const nextOpacity = backgroundImage && get().backgroundOpacity === 0 ? 20 : get().backgroundOpacity;
      if (backgroundImage && get().backgroundOpacity === 0) {
        localStorage.setItem('app_background_opacity', String(nextOpacity));
      }
      set({ backgroundImage, backgroundOpacity: nextOpacity });
      return true;
    } catch {
      return false;
    }
  },
  setBackgroundOpacity: (backgroundOpacity) => {
    try {
      localStorage.setItem('app_background_opacity', String(backgroundOpacity));
    } catch {}
    set({ backgroundOpacity });
  },
  resetBackground: () => {
    try {
      localStorage.removeItem('app_background_image');
      localStorage.setItem('app_background_opacity', String(DEFAULT_BG_OPACITY));
    } catch {}
    set({ backgroundImage: DEFAULT_BG, backgroundOpacity: DEFAULT_BG_OPACITY });
  }
}));

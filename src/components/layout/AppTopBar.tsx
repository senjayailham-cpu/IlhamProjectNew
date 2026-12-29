import React, { useState, useEffect, useMemo, useRef } from 'react';
import { User, Project, ActivityLog, Employee, MaterialItem, BomTemplate } from '../../types';
import { useAppStore, useUIStore } from '../../store';
import { can } from '../../utils/permissions';
import ThemeToggle from '../ThemeToggle';
import { FullscreenToggle } from './FullscreenToggle';
import { useFullscreen } from '../../hooks/useFullscreen';
import { 
  Search, 
  X, 
  Folder, 
  Users, 
  Package, 
  Clock, 
  ArrowRight, 
  ChevronRight, 
  AlertCircle,
  Command,
  ListTree,
  Factory,
  QrCode,
  PanelLeftClose,
  PanelLeftOpen,
  Compass,
  Key,
  LogOut,
  ChevronDown,
  Zap,
  Contrast,
  Rows3,
  UserCircle,
  Maximize2,
  Minimize2,
  PanelTopClose
} from 'lucide-react';

interface AppTopBarProps {
  activeTabLabel: string;
  currentUser: User | null;
  onLogout?: () => void;
  onDownload?: () => void;
  onChangePassword?: () => void;
  sidebarCollapsed?: boolean;
  isOffline: boolean;
  canExport: boolean;
  onExportCSV: () => void;
  projects: Project[];
  activities: ActivityLog[];
  employees?: Employee[];
  materials?: MaterialItem[];
  bomTemplates?: BomTemplate[];
  allowedTabs?: { id: string; label: string; icon: string; access: any }[];
  sectionGroups?: { title: string; items: string[] }[];
  activeTab?: string;
  setActiveTab?: (tabId: string) => void;
  toggleSidebar?: () => void;
  openSpotlight?: (id: string) => void;
  readNotificationIds?: string[];
  onMarkRead?: (ids: string[]) => void;
}

type SearchCategory = 'all' | 'actions' | 'menus' | 'projects' | 'personnel' | 'materials' | 'bom';

interface SearchResultItem {
  id: string;
  type: 'action' | 'menu' | 'project' | 'employee' | 'material' | 'bom';
  title: string;
  subtitle: string;
  badge?: string;
  badgeColor?: string;
  shortcut?: string;
  onExecute?: () => void;
  data: any;
}

export function AppTopBar({
  activeTabLabel,
  currentUser: propUser,
  onLogout,
  onDownload,
  onChangePassword,
  sidebarCollapsed,
  isOffline: propIsOffline,
  canExport,
  onExportCSV,
  projects: propProjects,
  activities: propActivities,
  employees: propEmployees,
  materials: propMaterials,
  bomTemplates: propBomTemplates,
  allowedTabs: propAllowedTabs,
  sectionGroups: propSectionGroups,
  activeTab: propActiveTab,
  toggleSidebar,
  setActiveTab: propSetActiveTab,
  openSpotlight: propOpenSpotlight,
  readNotificationIds,
  onMarkRead,
}: AppTopBarProps) {
  // Pull fallback values directly from Zustand stores
  const storeProjects = useAppStore((s) => s.projects);
  const storeActivities = useAppStore((s) => s.activities);
  const storeEmployees = useAppStore((s) => s.employees);
  const storeMaterials = useAppStore((s) => s.materials);
  const storeBomTemplates = useAppStore((s) => s.bomTemplates);
  const storeCurrentUser = useAppStore((s) => s.currentUser);
  const storeIsOffline = useAppStore((s) => s.isOffline);

  const storeActiveTab = useUIStore((s) => s.activeTab);
  const storeSetActiveTab = useUIStore((s) => s.setActiveTab);
  const storeOpenSpotlight = useUIStore((s) => s.openSpotlight);
  const shopFloorMode = useUIStore((s) => s.shopFloorMode);
  const toggleShopFloorMode = useUIStore((s) => s.toggleShopFloorMode);
  const setQrScannerOpen = useUIStore((s) => s.setQrScannerOpen);
  const navigateDeepLink = useUIStore((s) => s.navigateDeepLink);
  const densityMode = useUIStore((s) => s.densityMode);
  const toggleDensityMode = useUIStore((s) => s.toggleDensityMode);
  const highContrast = useUIStore((s) => s.highContrast);
  const toggleHighContrast = useUIStore((s) => s.toggleHighContrast);
  const isDark = useUIStore((s) => s.isDark);
  const toggleTheme = useUIStore((s) => s.toggleTheme);
  const setProfileModalOpen = useUIStore((s) => s.setProfileModalOpen);
  const {
    isAnyFullscreen,
    isFocusMode,
    toggleFullscreen,
    setFocusMode,
  } = useFullscreen();

  const projects = propProjects?.length ? propProjects : storeProjects;
  const activities = propActivities?.length ? propActivities : storeActivities;
  const employees = propEmployees?.length ? propEmployees : storeEmployees;
  const materials = propMaterials?.length ? propMaterials : storeMaterials;
  const bomTemplates = propBomTemplates?.length ? propBomTemplates : storeBomTemplates;
  const currentUser = propUser || storeCurrentUser;
  const isOffline = propIsOffline !== undefined ? propIsOffline : storeIsOffline;

  const setActiveTab = propSetActiveTab || storeSetActiveTab;
  const activeTab = propActiveTab || storeActiveTab;
  const openSpotlight = propOpenSpotlight || storeOpenSpotlight;



  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<SearchCategory>('all');
  const [selectedItem, setSelectedItem] = useState<SearchResultItem | null>(null);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  // Listen to global event from mobile header Search trigger
  useEffect(() => {
    const handleOpenSearch = () => setIsSearchOpen(true);
    window.addEventListener('open-global-search', handleOpenSearch);
    return () => window.removeEventListener('open-global-search', handleOpenSearch);
  }, []);

  // Close profile menu on outside click
  useEffect(() => {
    if (!profileMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [profileMenuOpen]);

  // Autofocus the input field when search modal is opened
  useEffect(() => {
    if (isSearchOpen) {
      setSearchQuery('');
      setSelectedItem(null);
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 100);
    }
  }, [isSearchOpen]);

  // Quick Command Actions for Ctrl+K Command Palette
  const quickActions = useMemo<SearchResultItem[]>(() => {
    const actions: SearchResultItem[] = [];
    const allowedSet = new Set((propAllowedTabs || []).map((t) => t.id));
    const canUseShopFloor =
      currentUser?.role === 'coordinator' ||
      currentUser?.role === 'admin' ||
      currentUser?.allowedFeatures?.includes('shopfloor');

    if (allowedSet.has('timesheet') || currentUser?.role === 'admin') {
      actions.push({
        id: 'act_bulk_ts',
        type: 'action',
        title: 'Log Bulk Timesheet',
        subtitle: 'Open batch attendance & man-hours logger for workshop crew',
        badge: 'ACTION',
        badgeColor: 'bg-base-accent-dim text-base-accent border border-base-accent/25',
        onExecute: () => {
          setActiveTab('timesheet');
          setTimeout(() => window.dispatchEvent(new CustomEvent('open-bulk-timesheet')), 80);
        },
        data: { keywords: 'timesheet absen crew hours jam kerja bulk log' },
      });
    }

    if (can(currentUser, 'addProject')) {
      actions.push({
        id: 'act_new_project',
        type: 'action',
        title: 'New Project / Work Order',
        subtitle: 'Create a new fabrication or engineering project record',
        badge: 'ACTION',
        badgeColor: 'bg-base-accent-dim text-base-accent border border-base-accent/25',
        onExecute: () => {
          setActiveTab('projects');
          setTimeout(() => window.dispatchEvent(new CustomEvent('open-new-project')), 80);
        },
        data: { keywords: 'new project work order wo create add buat proyek' },
      });
    }

    if (can(currentUser, 'requestInspection')) {
      actions.push({
        id: 'act_new_rfi',
        type: 'action',
        title: 'Request QC Inspection (RFI)',
        subtitle: 'Submit a new quality inspection request to QC team',
        badge: 'QC RFI',
        badgeColor: 'bg-base-blue-dim text-base-blue border border-base-blue/25',
        onExecute: () => {
          navigateDeepLink({ tab: 'inspections', openNewRfi: true });
        },
        data: { keywords: 'qc inspection rfi quality check inspeksi' },
      });
    }

    actions.push({
      id: 'act_scan_qr',
      type: 'action',
      title: 'Scan QR Traveler Tag',
      subtitle: 'Launch camera or traveler ID lookup for workshop unit',
      badge: 'FIELD',
      badgeColor: 'bg-base-surface3 text-base-text border border-base-border',
      onExecute: () => setQrScannerOpen(true),
      data: { keywords: 'qr scan camera barcode traveler' },
    });

    actions.push({
      id: 'act_toggle_theme',
      type: 'action',
      title: isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme',
      subtitle: `Currently using ${isDark ? 'Industrial Midnight Dark' : 'Precision Slate Light'} appearance`,
      badge: 'THEME',
      badgeColor: 'bg-base-surface3 text-base-text border border-base-border',
      onExecute: () => toggleTheme(),
      data: { keywords: 'theme dark light mode appearance warna tema' },
    });

    actions.push({
      id: 'act_toggle_density',
      type: 'action',
      title: densityMode === 'compact' ? 'Switch to Comfortable Density' : 'Switch to Compact Density',
      subtitle: densityMode === 'compact'
        ? 'Restore standard table padding and spacing'
        : 'Tighten tables and lists to fit more rows on screen',
      badge: densityMode === 'compact' ? 'COMPACT ON' : 'LAYOUT',
      badgeColor: 'bg-base-surface3 text-base-text border border-base-border',
      onExecute: () => toggleDensityMode(),
      data: { keywords: 'density compact comfortable table spacing padat' },
    });

    actions.push({
      id: 'act_toggle_hc',
      type: 'action',
      title: highContrast ? 'Disable High-Contrast Shop Floor Theme' : 'Enable High-Contrast Shop Floor Theme',
      subtitle: 'Boost border contrast and touch targets for workshop glare',
      badge: highContrast ? 'HC ON' : 'ACCESSIBILITY',
      badgeColor: highContrast ? 'bg-base-accent-dim text-base-accent border border-base-accent/25' : 'bg-base-surface3 text-base-text border border-base-border',
      onExecute: () => toggleHighContrast(),
      data: { keywords: 'high contrast accessibility glare shop floor terang kontras' },
    });

    actions.push({
      id: 'act_toggle_fullscreen',
      type: 'action',
      title: isAnyFullscreen ? 'Exit Full Screen Mode' : 'Enter Full Screen Mode',
      subtitle: isAnyFullscreen
        ? 'Restore browser bars and standard workspace layout'
        : 'Hide browser tabs & address bar for maximum screen area',
      badge: isAnyFullscreen ? 'FULL ON' : 'DISPLAY',
      badgeColor: isAnyFullscreen
        ? 'bg-base-accent-dim text-base-accent border border-base-accent/25'
        : 'bg-base-surface3 text-base-text border border-base-border',
      onExecute: () => {
        void toggleFullscreen();
      },
      data: { keywords: 'full screen fullscreen maximize layar penuh expand f11' },
    });

    actions.push({
      id: 'act_toggle_focus',
      type: 'action',
      title: isFocusMode ? 'Exit Focus Mode (Show Bars)' : 'Enter Focus Mode (Hide Sidebar & Header)',
      subtitle: 'Toggle edge-to-edge workspace by hiding app navigation chrome',
      badge: isFocusMode ? 'FOCUS ON' : 'WORKSPACE',
      badgeColor: isFocusMode
        ? 'bg-base-accent-dim text-base-accent border border-base-accent/25'
        : 'bg-base-surface3 text-base-text border border-base-border',
      onExecute: () => setFocusMode(!isFocusMode),
      data: { keywords: 'focus zen hide sidebar header workspace full layar penuh' },
    });

    if (canUseShopFloor) {
      actions.push({
        id: 'act_shopfloor',
        type: 'action',
        title: shopFloorMode ? 'Exit Shop Floor Tablet Mode' : 'Enter Shop Floor Tablet Mode',
        subtitle: 'Collapse rail and jump straight to shop floor kiosk controls',
        badge: shopFloorMode ? 'ACTIVE' : 'KIOSK',
        badgeColor: 'bg-base-warn-dim text-base-warn border border-base-warn/25',
        onExecute: () => {
          toggleShopFloorMode();
          if (!shopFloorMode) setActiveTab('shopfloor');
        },
        data: { keywords: 'shop floor tablet kiosk mode bengkel' },
      });
    }

    return actions;
  }, [
    propAllowedTabs,
    currentUser,
    isDark,
    densityMode,
    highContrast,
    shopFloorMode,
    setActiveTab,
    navigateDeepLink,
    setQrScannerOpen,
    toggleTheme,
    toggleDensityMode,
    toggleHighContrast,
    toggleShopFloorMode,
    isAnyFullscreen,
    isFocusMode,
    toggleFullscreen,
    setFocusMode,
  ]);

  // Combined Search & Command Palette generator
  const searchResults = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list: SearchResultItem[] = [];

    if (!query) {
      if (activeCategory === 'all' || activeCategory === 'actions') {
        list.push(...quickActions);
      }
      if ((activeCategory === 'all' || activeCategory === 'menus') && propAllowedTabs?.length) {
        propAllowedTabs.slice(0, activeCategory === 'menus' ? 20 : 5).forEach((t) => {
          list.push({
            id: `menu_${t.id}`,
            type: 'menu',
            title: t.label,
            subtitle: `Open ${t.label} page directly`,
            badge: 'MENU',
            badgeColor: 'bg-base-surface3 text-base-muted2 border border-base-border',
            data: t,
          });
        });
      }
      return list;
    }

    // 0a. Quick Actions
    if (activeCategory === 'all' || activeCategory === 'actions') {
      quickActions.forEach((act) => {
        const kw = String(act.data?.keywords || '');
        if (
          act.title.toLowerCase().includes(query) ||
          act.subtitle.toLowerCase().includes(query) ||
          kw.includes(query)
        ) {
          list.push(act);
        }
      });
    }

    // 0b. Quick Menu / View Navigation search
    if ((activeCategory === 'all' || activeCategory === 'menus') && propAllowedTabs?.length) {
      propAllowedTabs.forEach(t => {
        if ((t.label || '').toLowerCase().includes(query) || (t.id || '').toLowerCase().includes(query)) {
          list.push({
            id: `menu_${t.id}`,
            type: 'menu',
            title: t.label,
            subtitle: `Open ${t.label} page directly`,
            badge: 'MENU',
            badgeColor: 'bg-base-accent-dim text-base-accent border border-base-accent/20',
            data: t
          });
        }
      });
    }

    // 1. Projects search
    if (activeCategory === 'all' || activeCategory === 'projects') {
      projects.forEach(p => {
        const matchesName = (p.name || '').toLowerCase().includes(query);
        const matchesClient = (p.client || '').toLowerCase().includes(query);
        const matchesGa = (p.gaNumber || '').toLowerCase().includes(query);
        const matchesAssemblies = p.assemblies?.some(a => (a.name || '').toLowerCase().includes(query));
        
        if (matchesName || matchesClient || matchesGa || matchesAssemblies) {
          list.push({
            id: `proj_${p.id}`,
            type: 'project',
            title: p.name,
            subtitle: `Work Order: ${p.client} ${p.gaNumber ? `· GA: ${p.gaNumber}` : ''} · ${p.assemblies?.length || 0} Assemblies`,
            badge: (p.status || '').toUpperCase(),
            badgeColor: p.status === 'completed' ? 'bg-base-green-dim text-base-green' : p.status === 'active' ? 'bg-base-blue-dim text-base-blue' : 'bg-base-accent-dim text-base-accent',
            data: p
          });
        }
      });
    }

    // 2. Personnel search
    if (activeCategory === 'all' || activeCategory === 'personnel') {
      employees.forEach(e => {
        const matchesName = (e.name || '').toLowerCase().includes(query);
        const matchesPosition = e.position?.toLowerCase().includes(query);
        const matchesLoc = e.location?.toLowerCase().includes(query);
        const matchesNo = e.empNo?.toLowerCase().includes(query);

        if (matchesName || matchesPosition || matchesLoc || matchesNo) {
          list.push({
            id: `emp_${e.id}`,
            type: 'employee',
            title: e.name,
            subtitle: `${e.position || 'Personnel'} · Site: ${e.location || 'N/A'}`,
            badge: e.isExEmployee ? 'EX-EMPLOYEE' : 'ACTIVE',
            badgeColor: e.isExEmployee ? 'bg-base-red-dim text-base-red' : 'bg-base-green-dim text-base-green',
            data: e
          });
        }
      });
    }

    // 3. Materials search
    if (activeCategory === 'all' || activeCategory === 'materials') {
      materials.forEach(m => {
        const matchesName = (m.name || '').toLowerCase().includes(query);
        const matchesCategory = (m.category || '').toLowerCase().includes(query);
        const matchesLoc = m.location?.toLowerCase().includes(query);
        const matchesNotes = m.notes?.toLowerCase().includes(query);

        if (matchesName || matchesCategory || matchesLoc || matchesNotes) {
          const isLowStock = m.currentStock <= m.minStock;
          list.push({
            id: `mat_${m.id}`,
            type: 'material',
            title: m.name,
            subtitle: `${m.category} · Loc: ${m.location || 'Main Storage'}`,
            badge: isLowStock ? 'LOW STOCK' : 'IN STOCK',
            badgeColor: isLowStock ? 'bg-base-red-dim text-base-red' : 'bg-base-green-dim text-base-green',
            data: m
          });
        }
      });
    }

    // 4. BOM Templates & Items search
    if (activeCategory === 'all' || activeCategory === 'bom') {
      bomTemplates.forEach(t => {
        const matchesName = (t.name || '').toLowerCase().includes(query);
        const matchesGa = (t.gaNumber || '').toLowerCase().includes(query);
        const matchesModel = (t.model || '').toLowerCase().includes(query);
        const matchesDesc = (t.notes || '').toLowerCase().includes(query);
        const matchesItems = t.items?.some(i => 
          (i.partNumber || '').toLowerCase().includes(query) ||
          (i.description || '').toLowerCase().includes(query) ||
          (i.material || '').toLowerCase().includes(query) ||
          (i.subAssembly || '').toLowerCase().includes(query)
        );

        if (matchesName || matchesGa || matchesModel || matchesDesc || matchesItems) {
          list.push({
            id: `bom_${t.id}`,
            type: 'bom',
            title: t.name,
            subtitle: `GA: ${t.gaNumber || 'N/A'} · Model: ${t.model || 'Standard'} · ${t.items?.length || 0} Parts`,
            badge: `${t.items?.length || 0} ITEMS`,
            badgeColor: 'bg-base-info-dim text-base-info border border-base-info/20',
            data: t
          });
        }
      });
    }

    return list;
  }, [searchQuery, activeCategory, quickActions, propAllowedTabs, projects, employees, materials, bomTemplates]);

  // Auto-select first item on search change
  useEffect(() => {
    if (searchResults.length > 0) {
      setSelectedItem(searchResults[0]);
    } else {
      setSelectedItem(null);
    }
  }, [searchResults]);

  const executeItem = (item: SearchResultItem) => {
    if (item.type === 'action' && item.onExecute) {
      item.onExecute();
      setIsSearchOpen(false);
    } else if (item.type === 'menu' && setActiveTab) {
      setActiveTab(item.data.id);
      setIsSearchOpen(false);
    } else if (item.type === 'project' && openSpotlight) {
      openSpotlight(item.data.id);
      setIsSearchOpen(false);
    } else if (item.type === 'employee' && setActiveTab) {
      setActiveTab('employees');
      setIsSearchOpen(false);
    } else if (item.type === 'material' && setActiveTab) {
      setActiveTab('materials');
      setIsSearchOpen(false);
    } else if (item.type === 'bom' && setActiveTab) {
      setActiveTab('bom');
      setIsSearchOpen(false);
    }
  };

  // Keyboard navigation inside command palette
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // ⌘K or Ctrl+K toggle
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setIsSearchOpen(open => !open);
        return;
      }

      if (!isSearchOpen) return;

      if (e.key === 'Escape') {
        setIsSearchOpen(false);
        return;
      }

      if (searchResults.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedItem(prev => {
          if (!prev) return searchResults[0];
          const currentIndex = searchResults.findIndex(item => item.id === prev.id);
          const nextIndex = (currentIndex + 1) % searchResults.length;
          return searchResults[nextIndex];
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedItem(prev => {
          if (!prev) return searchResults[searchResults.length - 1];
          const currentIndex = searchResults.findIndex(item => item.id === prev.id);
          const prevIndex = (currentIndex - 1 + searchResults.length) % searchResults.length;
          return searchResults[prevIndex];
        });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (selectedItem) {
          executeItem(selectedItem);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSearchOpen, searchResults, selectedItem, openSpotlight, setActiveTab]);

  return (
    <>
      <header className="hidden md:flex h-14 bg-base-surface/90 backdrop-blur-md border-b border-base-border px-4 lg:px-6 items-center justify-between sticky top-0 z-30 select-none shrink-0 gap-4">
        {/* Left Zone: Sidebar Toggle + Clean Page Heading */}
        <div className="flex items-center gap-3 min-w-0">
          {toggleSidebar && (
            <button
              type="button"
              onClick={toggleSidebar}
              className="p-1.5 rounded-lg border border-base-border bg-base-surface2 hover:bg-base-surface3 text-base-muted hover:text-base-text transition-colors cursor-pointer shrink-0"
              title={sidebarCollapsed ? 'Expand Sidebar Menu' : 'Collapse Sidebar Menu'}
              aria-label={sidebarCollapsed ? 'Expand Sidebar Menu' : 'Collapse Sidebar Menu'}
            >
              {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          )}

          <h1 className="text-sm lg:text-base font-bold tracking-tight text-base-text truncate">
            {activeTabLabel}
          </h1>

          {isOffline && (
            <span className="px-2 py-0.5 rounded-md font-semibold text-[10px] uppercase bg-base-danger-dim text-base-danger border border-base-danger/30 tracking-wider shrink-0">
              Offline
            </span>
          )}
        </div>

        {/* Right Zone: Command Search + Field Shortcuts + Density/Contrast + Theme + Profile */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Global Command Search Trigger */}
          <button
            type="button"
            onClick={() => setIsSearchOpen(true)}
            className="hidden lg:flex items-center bg-base-surface2 hover:bg-base-surface3 border border-base-border rounded-xl px-3 py-1.5 gap-2 text-base-muted hover:text-base-text cursor-pointer transition-colors w-52 xl:w-60 shrink-0"
            title="Command Palette & Global Search (⌘K / Ctrl+K)"
          >
            <Search className="h-3.5 w-3.5 text-base-muted shrink-0" />
            <span className="text-xs text-base-muted select-none flex-1 text-left truncate">Search or command...</span>
            <kbd className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-base-surface border border-base-border text-[10px] font-mono text-base-muted select-none">
              ⌘K
            </kbd>
          </button>

          {/* Scan QR Traveler Button */}
          <button
            type="button"
            onClick={() => setQrScannerOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-base-surface2 hover:bg-base-surface3 border border-base-border text-base-text text-xs font-semibold transition-colors cursor-pointer"
            title="Scan Workshop Smart QR Traveler Tag"
          >
            <QrCode className="h-3.5 w-3.5 text-base-accent" />
            <span className="hidden sm:inline">Scan QR</span>
          </button>

          {/* Shop Floor Mode Toggle (Restricted to coordinator & admin) */}
          {(currentUser?.role === 'coordinator' || currentUser?.role === 'admin' || currentUser?.allowedFeatures?.includes('shopfloor')) && (
            <button
              type="button"
              onClick={() => {
                toggleShopFloorMode();
                if (!shopFloorMode) {
                  setActiveTab('shopfloor');
                }
              }}
              className={`px-2.5 py-1.5 border text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer transition-colors ${
                shopFloorMode
                  ? 'bg-base-accent text-base-accent-fg border-base-accent'
                  : 'bg-base-surface2 hover:bg-base-surface3 border-base-border text-base-text'
              }`}
              title={shopFloorMode ? 'Exit Shop Floor Tablet Mode' : 'Switch to Shop Floor Tablet Mode'}
            >
              <Factory className={`h-3.5 w-3.5 ${shopFloorMode ? 'text-base-accent-fg' : 'text-base-accent'}`} />
              <span className="hidden sm:inline">{shopFloorMode ? 'Exit Shop Floor' : 'Shop Floor'}</span>
            </button>
          )}

          <FullscreenToggle variant="topbar" />

          <ThemeToggle />

          {currentUser && (
            <div ref={profileMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileMenuOpen(o => !o)}
                className="flex items-center gap-2 px-2 py-1 rounded-xl bg-base-surface2 hover:bg-base-surface3 border border-base-border transition-colors cursor-pointer"
                title="Account & Security Menu"
              >
                <div className="w-6 h-6 rounded-md bg-base-accent-dim text-base-accent font-bold text-xs flex items-center justify-center border border-base-accent/30">
                  {currentUser.name ? currentUser.name.charAt(0).toUpperCase() : 'U'}
                </div>
                <div className="text-left hidden xl:block">
                  <p className="text-xs font-semibold text-base-text leading-tight max-w-[110px] truncate">{currentUser.name}</p>
                  <p className="text-[10px] uppercase tracking-wider text-base-muted leading-none">{currentUser.role}</p>
                </div>
                <ChevronDown className={`h-3.5 w-3.5 text-base-muted transition-transform ${profileMenuOpen ? 'rotate-180' : ''}`} />
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 mt-2 w-60 bg-base-surface border border-base-border rounded-xl shadow-2xl py-1.5 z-50 animate-in fade-in zoom-in-95 duration-150">
                  <div className="px-3 py-2 border-b border-base-border/60">
                    <p className="text-xs font-bold text-base-text truncate">{currentUser.name}</p>
                    <p className="text-[10px] uppercase tracking-wider text-base-accent font-semibold">{currentUser.role}</p>
                  </div>

                  <div className="py-1 border-b border-base-border/60">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setProfileModalOpen(true);
                      }}
                      className="w-full px-3 py-2 text-left text-xs font-semibold text-base-text hover:bg-base-surface2 flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <UserCircle className="h-3.5 w-3.5 text-base-accent shrink-0" />
                      <span>My Profile</span>
                    </button>
                  </div>

                  {/* Display Preferences */}
                  <div className="py-1 border-b border-base-border/60">
                    <button
                      type="button"
                      onClick={toggleDensityMode}
                      aria-pressed={densityMode === 'compact'}
                      className="w-full px-3 py-2 text-left text-xs font-semibold text-base-text hover:bg-base-surface2 flex items-center justify-between gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2">
                        <Rows3 className="h-3.5 w-3.5 text-base-muted shrink-0" />
                        <span>Compact Density</span>
                      </span>
                      <span className={`text-[10px] font-mono font-bold uppercase ${densityMode === 'compact' ? 'text-base-accent' : 'text-base-muted'}`}>
                        {densityMode === 'compact' ? 'On' : 'Off'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={toggleHighContrast}
                      aria-pressed={highContrast}
                      className="w-full px-3 py-2 text-left text-xs font-semibold text-base-text hover:bg-base-surface2 flex items-center justify-between gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2">
                        <Contrast className="h-3.5 w-3.5 text-base-muted shrink-0" />
                        <span>High-Contrast</span>
                      </span>
                      <span className={`text-[10px] font-mono font-bold uppercase ${highContrast ? 'text-base-accent' : 'text-base-muted'}`}>
                        {highContrast ? 'On' : 'Off'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setFocusMode(!isFocusMode);
                      }}
                      aria-pressed={isFocusMode}
                      className="w-full px-3 py-2 text-left text-xs font-semibold text-base-text hover:bg-base-surface2 flex items-center justify-between gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2">
                        <PanelTopClose className="h-3.5 w-3.5 text-base-muted shrink-0" />
                        <span>Focus Mode</span>
                      </span>
                      <span className={`text-[10px] font-mono font-bold uppercase ${isFocusMode ? 'text-base-accent' : 'text-base-muted'}`}>
                        {isFocusMode ? 'On' : 'Off'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        void toggleFullscreen();
                      }}
                      aria-pressed={isAnyFullscreen}
                      className="w-full px-3 py-2 text-left text-xs font-semibold text-base-text hover:bg-base-surface2 flex items-center justify-between gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2">
                        {isAnyFullscreen ? (
                          <Minimize2 className="h-3.5 w-3.5 text-base-accent shrink-0" />
                        ) : (
                          <Maximize2 className="h-3.5 w-3.5 text-base-muted shrink-0" />
                        )}
                        <span>{isAnyFullscreen ? 'Exit Full Screen' : 'Full Screen'}</span>
                      </span>
                      <span className={`text-[10px] font-mono font-bold uppercase ${isAnyFullscreen ? 'text-base-accent' : 'text-base-muted'}`}>
                        {isAnyFullscreen ? 'On' : 'Off'}
                      </span>
                    </button>
                  </div>

                  {onChangePassword && (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onChangePassword();
                      }}
                      className="w-full px-3 py-2 text-left text-xs font-semibold text-base-text hover:bg-base-surface2 flex items-center gap-2 cursor-pointer whitespace-nowrap"
                    >
                      <Key className="h-3.5 w-3.5 text-base-accent shrink-0" />
                      <span>Change Password</span>
                    </button>
                  )}
                  {onLogout && (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full px-3 py-2 text-left text-xs font-semibold text-base-danger hover:bg-base-danger-dim/40 flex items-center gap-2 cursor-pointer border-t border-base-border/40 whitespace-nowrap"
                    >
                      <LogOut className="h-3.5 w-3.5 shrink-0" />
                      <span>Log Out</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* GLOBAL SEARCH DIALOG OVERLAY */}
      {isSearchOpen && (
        <div 
          className="fixed inset-0 bg-black/75 backdrop-blur-xs z-[200] flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setIsSearchOpen(false)}
        >
          <div 
            className="bg-base-surface border border-base-border rounded-2xl shadow-2xl w-full max-w-4xl h-[80vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
              {/* Search Input Bar Header */}
            <div className="px-6 py-4 border-b border-base-border flex items-center gap-3 bg-base-surface2">
              <Search className="h-5 w-5 text-base-accent shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search menus, projects, crew, materials, or run a command..."
                className="bg-transparent border-0 ring-0 focus:ring-0 focus:outline-hidden text-base-text placeholder-base-muted text-sm flex-1 font-medium"
              />
              {searchQuery && (
                <button 
                  onClick={() => setSearchQuery('')}
                  className="p-1 rounded-md hover:bg-base-surface3 text-base-muted hover:text-base-text transition-colors cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <div className="text-[10px] font-condensed font-bold bg-base-surface3 border border-base-border text-base-muted px-2 py-1 rounded select-none uppercase tracking-wider shrink-0">
                ESC to close
              </div>
            </div>

            {/* Category Tabs */}
            <div className="px-6 py-2.5 border-b border-base-border bg-base-surface/50 flex items-center gap-2 overflow-x-auto shrink-0 scrollbar-none">
              {(['all', 'actions', 'menus', 'projects', 'personnel', 'materials', 'bom'] as SearchCategory[]).map((cat) => (
                <button
                  key={cat}
                  onClick={() => {
                    setActiveCategory(cat);
                    setSelectedItem(null);
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-condensed font-bold uppercase tracking-wider transition-all cursor-pointer border shrink-0 ${
                    activeCategory === cat
                      ? 'bg-base-accent text-base-accent-fg border-base-accent'
                      : 'bg-base-surface2 border-base-border text-base-muted hover:text-base-text hover:bg-base-surface3'
                  }`}
                >
                  {cat === 'all' && 'All'}
                  {cat === 'actions' && 'Quick Actions'}
                  {cat === 'menus' && 'Menus'}
                  {cat === 'projects' && 'Projects'}
                  {cat === 'personnel' && 'Personnel'}
                  {cat === 'materials' && 'Material Stock'}
                  {cat === 'bom' && 'BOM / Templates'}
                </button>
              ))}
            </div>

            {/* Split Screen Command Palette View */}
            <div className="flex-1 flex flex-col md:flex-row min-h-0 bg-base-surface">
              
              {/* Left Side: Results & Actions List */}
              <div className="w-full md:w-1/2 h-1/2 md:h-full border-b md:border-b-0 md:border-r border-base-border overflow-y-auto flex flex-col">
                {searchResults.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center p-8 gap-3">
                    <div className="w-10 h-10 rounded-lg bg-base-surface2 border border-base-border flex items-center justify-center text-base-muted">
                      <AlertCircle className="h-5 w-5" />
                    </div>
                    <div className="space-y-1">
                      <p className="font-condensed font-bold text-xs uppercase tracking-wider text-base-text">No results found</p>
                      <p className="text-[11px] text-base-muted">No commands or records match "{searchQuery}".</p>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-base-border">
                    {searchResults.map((item) => {
                      const isSelected = selectedItem?.id === item.id;
                      return (
                        <div
                          key={item.id}
                          onClick={() => setSelectedItem(item)}
                          onDoubleClick={() => executeItem(item)}
                          className={`p-3.5 flex items-center justify-between gap-3 cursor-pointer select-none transition-colors ${
                            isSelected 
                              ? 'bg-base-accent-dim' 
                              : 'hover:bg-base-surface2'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${
                              isSelected ? 'bg-base-accent text-base-accent-fg border-base-accent' : 'bg-base-surface3 text-base-muted border-base-border'
                            }`}>
                              {item.type === 'action' && <Zap className="h-4 w-4" />}
                              {item.type === 'menu' && <Compass className="h-4 w-4" />}
                              {item.type === 'project' && <Folder className="h-4 w-4" />}
                              {item.type === 'employee' && <Users className="h-4 w-4" />}
                              {item.type === 'material' && <Package className="h-4 w-4" />}
                              {item.type === 'bom' && <ListTree className="h-4 w-4" />}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-xs text-base-text truncate">{item.title}</p>
                              <p className="text-[10px] text-base-muted truncate mt-0.5">{item.subtitle}</p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {item.badge && (
                              <span className={`text-[9px] font-condensed font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider ${item.badgeColor || 'bg-base-surface3 text-base-muted'}`}>
                                {item.badge}
                              </span>
                            )}
                            <ChevronRight className="h-3.5 w-3.5 text-base-muted shrink-0" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Side: Detailed Preview / Execute Panel */}
              <div className="w-full md:w-1/2 h-1/2 md:h-full bg-base-surface2/50 overflow-y-auto p-4 md:p-6">
                {!selectedItem ? (
                  <div className="h-full flex flex-col items-center justify-center text-center text-base-muted">
                    <Command className="h-8 w-8 text-base-muted/40 mb-2" />
                    <p className="font-condensed font-bold uppercase text-xs tracking-wider">Command Preview</p>
                    <p className="text-[10px] text-base-muted max-w-xs">Select an action, menu, or record to preview details or run immediately.</p>
                  </div>
                ) : (
                  <div className="space-y-5 animate-in fade-in duration-150">
                    
                    {/* Entity Icon, Title, and Badges */}
                    <div className="flex items-start gap-4">
                      <div className="w-12 h-12 rounded-xl bg-base-surface border border-base-border flex items-center justify-center text-base-accent shrink-0">
                        {selectedItem.type === 'action' && <Zap className="h-6 w-6 text-base-accent" />}
                        {selectedItem.type === 'menu' && <Compass className="h-6 w-6 text-base-accent" />}
                        {selectedItem.type === 'project' && <Folder className="h-6 w-6 text-base-accent" />}
                        {selectedItem.type === 'employee' && <Users className="h-6 w-6 text-base-info" />}
                        {selectedItem.type === 'material' && <Package className="h-6 w-6 text-base-ok" />}
                        {selectedItem.type === 'bom' && <ListTree className="h-6 w-6 text-base-info" />}
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <span className="text-[9px] font-condensed font-black tracking-widest text-base-muted uppercase bg-base-surface border border-base-border px-2 py-0.5 rounded">
                          {selectedItem.type === 'action' ? 'QUICK COMMAND' : `${selectedItem.type.toUpperCase()} RECORD`}
                        </span>
                        <h4 className="font-condensed font-black text-lg text-base-text uppercase leading-tight tracking-wide">
                          {selectedItem.title}
                        </h4>
                        {selectedItem.badge && (
                          <span className={`inline-block text-[9px] font-condensed font-extrabold uppercase px-2 py-0.5 rounded tracking-wider mt-1 ${selectedItem.badgeColor}`}>
                            {selectedItem.badge}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Detailed Properties list */}
                    <div className="bg-base-surface border border-base-border rounded-xl p-4 space-y-4">

                      {/* 0a. QUICK ACTION VIEW */}
                      {selectedItem.type === 'action' && (
                        <div className="space-y-4">
                          <p className="text-xs text-base-muted leading-relaxed">
                            {selectedItem.subtitle}. Press <kbd className="px-1.5 py-0.5 bg-base-surface2 border border-base-border rounded font-mono text-[10px]">Enter</kbd> or click below to execute immediately.
                          </p>
                          <button
                            type="button"
                            onClick={() => executeItem(selectedItem)}
                            className="w-full py-2.5 bg-base-accent hover:bg-base-accent2 text-base-accent-fg font-condensed font-extrabold text-xs uppercase tracking-wider rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Zap className="h-4 w-4" />
                            <span>Run {selectedItem.title}</span>
                          </button>
                        </div>
                      )}

                      {/* 0b. MENU NAVIGATION VIEW */}
                      {selectedItem.type === 'menu' && (
                        <div className="space-y-4">
                          <p className="text-xs text-base-muted leading-relaxed">
                            Quick navigation to the <strong className="text-base-text">{selectedItem.title}</strong> module. Press <kbd className="px-1.5 py-0.5 bg-base-surface2 border border-base-border rounded font-mono text-[10px]">Enter</kbd> or click the button below to jump directly to this page.
                          </p>
                          {setActiveTab && (
                            <button
                              onClick={() => {
                                setActiveTab(selectedItem.data.id);
                                setIsSearchOpen(false);
                              }}
                              className="w-full py-2.5 bg-base-accent hover:bg-base-accent2 text-base-accent-fg font-condensed font-extrabold text-xs uppercase tracking-wider rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
                            >
                              <span>Open {selectedItem.title}</span>
                              <ArrowRight className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      )}
                      
                      {/* 1. PROJECT SPECIFIC VIEW */}
                      {selectedItem.type === 'project' && (
                        <div className="space-y-4">
                          <div className="grid grid-cols-2 gap-3.5 text-xs">
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Client / Work Order</p>
                              <p className="font-mono font-bold text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1 truncate">
                                {selectedItem.data.client}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Facility Location</p>
                              <p className="font-bold text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1 capitalize">
                                {selectedItem.data.location || 'N/A'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Start Date</p>
                              <p className="font-mono text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1">
                                {selectedItem.data.start || 'No start date'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Due Date</p>
                              <p className="font-mono text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1">
                                {selectedItem.data.due || 'No due date'}
                              </p>
                            </div>
                          </div>

                          <div className="border-t border-base-border pt-3.5">
                            <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted mb-2">Scope Assemblies ({selectedItem.data.assemblies?.length || 0})</p>
                            {selectedItem.data.assemblies && selectedItem.data.assemblies.length > 0 ? (
                              <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                                {selectedItem.data.assemblies.map((asm: any) => (
                                  <div key={asm.id} className="flex items-center justify-between p-2 bg-base-surface2 border border-base-border rounded text-[11px] font-medium text-base-text">
                                    <span className="truncate flex-1">{asm.name}</span>
                                    <span className="font-mono font-bold text-base-muted text-xs bg-base-surface3 border border-base-border rounded px-1.5 py-0.5">
                                      {asm.tasks?.length || 0} tasks
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p className="text-xs text-base-muted italic">No assemblies added to this project yet.</p>
                            )}
                          </div>

                          {selectedItem.data.notes && (
                            <div className="border-t border-base-border pt-3.5 space-y-1">
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Project Remarks</p>
                              <p className="text-xs text-base-text bg-base-surface3 border border-base-border p-2 rounded-lg italic">
                                "{selectedItem.data.notes}"
                              </p>
                            </div>
                          )}

                          {openSpotlight && (
                            <button
                              onClick={() => {
                                openSpotlight(selectedItem.data.id);
                                setIsSearchOpen(false);
                              }}
                              className="w-full py-2.5 bg-base-accent hover:bg-base-accent/90 text-white font-condensed font-extrabold text-xs uppercase tracking-wider rounded-lg shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
                            >
                              <span>Enter Project Spotlight</span>
                              <ArrowRight className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      )}

                      {/* 2. EMPLOYEE/PERSONNEL SPECIFIC VIEW */}
                      {selectedItem.type === 'employee' && (
                        <div className="space-y-4">
                          <div className="grid grid-cols-2 gap-3.5 text-xs">
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Employee No.</p>
                              <p className="font-mono font-bold text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1">
                                {selectedItem.data.empNo || 'N/A'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Position / Role</p>
                              <p className="font-bold text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1">
                                {selectedItem.data.position || 'Personnel'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Assigned Site</p>
                              <p className="font-bold text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1 capitalize">
                                {selectedItem.data.location || 'Not Specified'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Shift</p>
                              <p className="font-mono text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1 uppercase">
                                {selectedItem.data.shift || 'N/A'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Status</p>
                              <p className="font-bold text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1 capitalize">
                                {selectedItem.data.employmentStatus || 'Contract'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Join Date</p>
                              <p className="font-mono text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1">
                                {selectedItem.data.joinDate || 'N/A'}
                              </p>
                            </div>
                          </div>

                          {selectedItem.data.coordinator && (
                            <div className="border-t border-base-border pt-3.5 space-y-1">
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Coordinator / Supervisor</p>
                              <p className="font-bold text-xs text-base-text bg-base-surface2 border border-base-border rounded px-2 py-1">
                                {selectedItem.data.coordinator}
                              </p>
                            </div>
                          )}

                          {selectedItem.data.isExEmployee && (
                            <div className="border-t border-base-border pt-3.5 p-3 bg-base-danger-dim border border-base-danger/20 rounded-lg space-y-1.5">
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-danger">Resignation Dossier</p>
                              <p className="text-[11px] text-base-text font-semibold">Resigned Date: <span className="font-mono">{selectedItem.data.resignDate || 'N/A'}</span></p>
                              <p className="text-xs text-base-muted italic">Reason: "{selectedItem.data.resignReason || 'Not detailed.'}"</p>
                            </div>
                          )}

                          {setActiveTab && (
                            <button
                              onClick={() => {
                                setActiveTab('employees');
                                setIsSearchOpen(false);
                              }}
                              className="w-full py-2.5 bg-base-info hover:bg-base-info/90 text-white font-condensed font-extrabold text-xs uppercase tracking-wider rounded-lg shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer mt-2"
                            >
                              <span>Navigate to Employees Management</span>
                              <ChevronRight className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      )}

                      {/* 3. MATERIAL SPECIFIC VIEW */}
                      {selectedItem.type === 'material' && (
                        <div className="space-y-4">
                          <div className="grid grid-cols-2 gap-3.5 text-xs">
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Material Category</p>
                              <p className="font-bold text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1">
                                {selectedItem.data.category}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Unit of Measure</p>
                              <p className="font-mono text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1">
                                {selectedItem.data.unit}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Current Stock Level</p>
                              <p className={`font-mono font-bold text-sm mt-1 bg-base-surface2 border rounded px-2 py-1 ${
                                selectedItem.data.currentStock <= selectedItem.data.minStock ? 'text-base-danger border-base-danger/20' : 'text-base-ok border-base-border'
                              }`}>
                                {selectedItem.data.currentStock} {selectedItem.data.unit}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Safety Reorder Stock</p>
                              <p className="font-mono text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1">
                                {selectedItem.data.minStock} {selectedItem.data.unit}
                              </p>
                            </div>
                          </div>

                          <div className="border-t border-base-border pt-3.5">
                            <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Storage Location</p>
                            <p className="font-bold text-xs text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1 capitalize">
                              {selectedItem.data.location || 'Workshop Storage Room'}
                            </p>
                          </div>

                          {selectedItem.data.notes && (
                            <div className="border-t border-base-border pt-3.5 space-y-1">
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Inventory Remarks / Specs</p>
                              <p className="text-xs text-base-text bg-base-surface3 border border-base-border p-2 rounded-lg italic">
                                "{selectedItem.data.notes}"
                              </p>
                            </div>
                          )}

                          {setActiveTab && (
                            <button
                              onClick={() => {
                                setActiveTab('materials');
                                setIsSearchOpen(false);
                              }}
                              className="w-full py-2.5 bg-base-ok hover:bg-base-ok/90 text-white font-condensed font-extrabold text-xs uppercase tracking-wider rounded-lg shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer mt-2"
                            >
                              <span>Navigate to Material inventory</span>
                              <ChevronRight className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      )}

                      {/* 4. BOM SPECIFIC VIEW */}
                      {selectedItem.type === 'bom' && (
                        <div className="space-y-4">
                          <div className="grid grid-cols-2 gap-3.5 text-xs">
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">GA Number</p>
                              <p className="font-mono font-bold text-base-info mt-1 bg-base-surface2 border border-base-info/20 rounded px-2 py-1">
                                {selectedItem.data.gaNumber || 'N/A'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Model Type</p>
                              <p className="font-bold text-base-text mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1">
                                {selectedItem.data.model || 'Standard'}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Total Parts / Items</p>
                              <p className="font-mono font-bold text-sm mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1 text-base-text">
                                {selectedItem.data.items?.length || 0} items
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Estimated Total Mass</p>
                              <p className="font-mono font-bold text-sm mt-1 bg-base-surface2 border border-base-border rounded px-2 py-1 text-base-accent">
                                {(selectedItem.data.items || []).reduce((acc: number, cur: any) => acc + (Number(cur.weightPerUnit || 0) * Number(cur.quantity || 1)), 0).toLocaleString()} kg
                              </p>
                            </div>
                          </div>

                          {selectedItem.data.notes && (
                            <div className="border-t border-base-border pt-3.5 space-y-1">
                              <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">BOM Remarks / Notes</p>
                              <p className="text-xs text-base-text bg-base-surface3 border border-base-border p-2 rounded-lg italic">
                                "{selectedItem.data.notes}"
                              </p>
                            </div>
                          )}

                          {/* BOM Items Preview */}
                          {selectedItem.data.items?.length > 0 && (
                            <div className="border-t border-base-border pt-3.5 space-y-2">
                              <div className="flex items-center justify-between">
                                <p className="text-[10px] font-condensed font-extrabold uppercase tracking-widest text-base-muted">Sample Parts Preview</p>
                                <span className="text-[9px] text-base-muted font-mono">Top {Math.min(5, selectedItem.data.items.length)} of {selectedItem.data.items.length}</span>
                              </div>
                              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                                {selectedItem.data.items.slice(0, 5).map((item: any, idx: number) => (
                                  <div key={idx} className="flex items-center justify-between text-[11px] p-2 bg-base-surface3 border border-base-border rounded-lg">
                                    <div className="min-w-0 flex-1 pr-2">
                                      <p className="font-mono font-bold text-base-text truncate">{item.partNumber}</p>
                                      <p className="text-[10px] text-base-muted truncate">{item.description} ({item.subAssembly || 'General'})</p>
                                    </div>
                                    <div className="text-right shrink-0 font-mono">
                                      <p className="font-bold text-base-accent">{item.quantity} {item.unit || 'pcs'}</p>
                                      <p className="text-[9px] text-base-muted">{item.material || 'N/A'}</p>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {setActiveTab && (
                            <button
                              onClick={() => {
                                setActiveTab('bom');
                                setIsSearchOpen(false);
                              }}
                              className="w-full py-2.5 bg-purple-600 hover:bg-purple-500 text-white font-condensed font-extrabold text-xs uppercase tracking-wider rounded-lg shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer mt-2"
                            >
                              <span>Navigate to BOM Master Templates</span>
                              <ChevronRight className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      )}

                    </div>
                  </div>
                )}
              </div>

            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3 border-t border-base-border bg-base-surface2 flex items-center justify-between shrink-0 text-[10px] text-base-muted uppercase tracking-wider font-condensed font-bold">
              <div className="flex items-center gap-4">
                <span>⚡ Use Up/Down arrows to select</span>
                <span>⏎ to open</span>
              </div>
              <button 
                onClick={() => setIsSearchOpen(false)}
                className="px-4 py-2 bg-base-surface border border-base-border hover:bg-base-surface3 text-base-text transition-colors rounded-lg font-condensed font-bold text-xs uppercase tracking-wider cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

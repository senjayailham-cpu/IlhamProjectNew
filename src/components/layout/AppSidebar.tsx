import React, { useState, useCallback, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { User, Project, ProblemReport, InspectionRequest } from '../../types';
import { useAppStore, useUIStore } from '../../store';
import BrandLogo from '../common/BrandLogo';
import {
  ChevronLeft, ChevronRight, Folder, Key, LogOut, Wifi, WifiOff,
  LayoutGrid, AlertTriangle, Clock, CheckCircle, Archive, ClipboardCheck, Flame, FileText, FileBadge, ListTree, Users, UserCheck, ShieldCheck, BarChart2, Package, Layers, Database, Trophy, Calendar, TrendingUp, Factory, Settings, Droplets
} from 'lucide-react';

const IconMap: Record<string, React.ComponentType<any>> = {
  LayoutGrid,
  AlertTriangle,
  Folder,
  Clock,
  CheckCircle,
  Archive,
  ClipboardCheck,
  Flame,
  FileText,
  FileBadge,
  ListTree,
  Users,
  UserCheck,
  ShieldCheck,
  BarChart2,
  Package,
  Layers,
  Database,
  Trophy,
  Calendar,
  TrendingUp,
  Factory,
  Settings,
  Droplets
};

interface TooltipState {
  label: string;
  sublabel?: string;
  badge?: number;
  top: number;
  left: number;
}

interface AppSidebarProps {
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  allowedTabs: { id: string; label: string; icon: string; access: any }[];
  activeTab?: string;
  setActiveTab?: (id: string) => void;
  sectionGroups: { title: string; items: string[] }[];
  projects?: Project[];
  problemReports?: ProblemReport[];
  inspections?: InspectionRequest[];
  currentUser: User;
  onLogout: () => void;
  onChangePassword: () => void;
}

export function AppSidebar({
  sidebarCollapsed,
  toggleSidebar,
  allowedTabs,
  activeTab: propActiveTab,
  setActiveTab: propSetActiveTab,
  sectionGroups,
  inspections: propInspections,
  currentUser,
  onLogout,
  onChangePassword,
}: AppSidebarProps) {
  const storeActiveTab = useUIStore((s) => s.activeTab);
  const storeSetActiveTab = useUIStore((s) => s.setActiveTab);
  const shopFloorMode = useUIStore((s) => s.shopFloorMode);
  const toggleShopFloorMode = useUIStore((s) => s.toggleShopFloorMode);

  const storeInspections = useAppStore((s) => s.inspections);
  const isOffline = useAppStore((s) => s.isOffline);
  const lastSavedLabel = useAppStore((s) => s.lastSavedLabel);

  const activeTab = propActiveTab || storeActiveTab;
  const setActiveTab = propSetActiveTab || storeSetActiveTab;
  const inspections = propInspections?.length ? propInspections : storeInspections;

  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  const showTooltip = useCallback(
    (el: HTMLElement, label: string, sublabel?: string, badge?: number) => {
      if (!sidebarCollapsed) return;
      const rect = el.getBoundingClientRect();
      setTooltip({
        label,
        sublabel,
        badge,
        top: rect.top + rect.height / 2,
        left: rect.right + 12,
      });
    },
    [sidebarCollapsed]
  );

  const hideTooltip = useCallback(() => {
    setTooltip(null);
  }, []);

  // Clear tooltip whenever sidebar expands or scrolls
  useEffect(() => {
    if (!sidebarCollapsed) {
      setTooltip(null);
    }
  }, [sidebarCollapsed]);

  // Keyboard shortcut: Ctrl+B / Cmd+B to toggle sidebar on desktop
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement)?.isContentEditable) {
          return;
        }
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleSidebar]);

  const canUseShopFloor =
    currentUser.role === 'coordinator' ||
    currentUser.role === 'admin' ||
    currentUser.allowedFeatures?.includes('shopfloor');

  return (
    <>
      <aside
        aria-label="Primary Navigation"
        className={`hidden md:flex flex-col bg-base-surface border-r border-base-border fixed top-0 bottom-0 left-0 z-40 select-none transition-[width] duration-200 ease-out ${
          sidebarCollapsed ? 'w-16' : 'w-64'
        }`}
      >
        {/* Rail Collapse / Expand Handle on Right Border */}
        <button
          type="button"
          onClick={() => {
            hideTooltip();
            toggleSidebar();
          }}
          onMouseEnter={(e) =>
            showTooltip(
              e.currentTarget,
              sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar',
              'Ctrl+B'
            )
          }
          onMouseLeave={hideTooltip}
          onFocus={(e) =>
            showTooltip(
              e.currentTarget,
              sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar',
              'Ctrl+B'
            )
          }
          onBlur={hideTooltip}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!sidebarCollapsed}
          className="absolute -right-3 top-4 z-50 h-6 w-6 rounded-full bg-base-surface border border-base-border shadow-sm flex items-center justify-center text-base-muted hover:text-base-text hover:bg-base-surface2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-base-accent"
        >
          {sidebarCollapsed ? (
            <ChevronRight className="h-3.5 w-3.5" />
          ) : (
            <ChevronLeft className="h-3.5 w-3.5" />
          )}
        </button>

        {/* Header Branding Logo */}
        <div
          className={`h-14 border-b border-base-border flex items-center shrink-0 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          {!sidebarCollapsed ? (
            <BrandLogo variant="sidebar" />
          ) : (
            <div
              onMouseEnter={(e) => showTooltip(e.currentTarget, 'EPC Control System')}
              onMouseLeave={hideTooltip}
              className="flex items-center justify-center"
            >
              <BrandLogo variant="collapsed" />
            </div>
          )}
        </div>

        {/* Scrollable Nav Items grouped by Section */}
        <nav
          onScroll={hideTooltip}
          className={`flex-1 overflow-y-auto overflow-x-hidden py-4 scrollbar-none ${
            sidebarCollapsed ? 'px-2 space-y-2' : 'px-3 space-y-4'
          }`}
        >
          {sectionGroups.map((group, grpIdx) => {
            const groupTabs = allowedTabs.filter((t) => group.items.includes(t.id));
            if (groupTabs.length === 0) return null;

            return (
              <div key={grpIdx} className="space-y-1">
                {!sidebarCollapsed ? (
                  <div className="px-3 text-[10px] font-semibold uppercase tracking-wider text-base-muted/70 py-1 select-none">
                    {group.title}
                  </div>
                ) : (
                  grpIdx > 0 && (
                    <div className="w-7 mx-auto border-t border-base-border/70 my-2" />
                  )
                )}

                {groupTabs.map((t) => {
                  const IconComponent = IconMap[t.icon] || Folder;
                  const isTabActive = activeTab === t.id;

                  const pendingInspCount =
                    t.id === 'inspections'
                      ? inspections.filter((ins) => ins.status === 'Requested').length
                      : 0;

                  const badgeCount = pendingInspCount;
                  const badgeBg =
                    'bg-base-warn-dim text-base-warn border border-base-warn/20';

                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setActiveTab(t.id)}
                      onMouseEnter={(e) =>
                        showTooltip(
                          e.currentTarget,
                          t.label,
                          undefined,
                          badgeCount > 0 ? badgeCount : undefined
                        )
                      }
                      onMouseLeave={hideTooltip}
                      onFocus={(e) =>
                        showTooltip(
                          e.currentTarget,
                          t.label,
                          undefined,
                          badgeCount > 0 ? badgeCount : undefined
                        )
                      }
                      onBlur={hideTooltip}
                      aria-label={t.label}
                      aria-current={isTabActive ? 'page' : undefined}
                      className={`flex items-center rounded-xl text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-base-accent ${
                        sidebarCollapsed
                          ? 'w-10 h-10 mx-auto justify-center relative'
                          : 'w-full gap-3 px-3 py-2.5'
                      } ${
                        isTabActive
                          ? 'bg-base-accent/12 text-base-accent font-bold'
                          : 'text-base-muted hover:text-base-text hover:bg-base-surface2'
                      }`}
                    >
                      <div className="relative flex items-center justify-center shrink-0">
                        <IconComponent className="h-4 w-4 shrink-0" />
                        {sidebarCollapsed && badgeCount > 0 && (
                          <span className="absolute -top-1.5 -right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-amber-600 text-white text-[9px] font-mono font-bold tabular-nums flex items-center justify-center border border-base-surface leading-none">
                            {badgeCount > 9 ? '9+' : badgeCount}
                          </span>
                        )}
                      </div>

                      {!sidebarCollapsed && (
                        <span className="flex-1 text-left truncate whitespace-nowrap">
                          {t.label}
                        </span>
                      )}

                      {!sidebarCollapsed && badgeCount > 0 && (
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono font-bold tabular-nums text-[10px] ${badgeBg}`}
                        >
                          {badgeCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        {/* Footer Profile User Card / Icon-Only Controls */}
        <div className="border-t border-base-border p-3 shrink-0 space-y-2">
          {!sidebarCollapsed && (
            <div className="flex items-center justify-between px-2 text-[10px] font-condensed font-bold uppercase tracking-wider text-base-muted select-none">
              <span className="inline-flex items-center gap-1.5">
                {isOffline ? (
                  <WifiOff className="h-3 w-3 text-base-danger shrink-0" />
                ) : (
                  <Wifi className="h-3 w-3 text-base-ok shrink-0" />
                )}
                <span className={isOffline ? 'text-base-danger' : 'text-base-muted'}>
                  {lastSavedLabel || (isOffline ? 'Offline cached' : 'Synced')}
                </span>
              </span>
            </div>
          )}

          {!sidebarCollapsed ? (
            <div className="flex flex-col space-y-2.5 bg-base-surface2 p-3 rounded-xl border border-base-border">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-lg bg-base-accent text-base-accent-fg flex items-center justify-center font-bold text-xs uppercase shrink-0">
                  {currentUser.name.slice(0, 2)}
                </div>
                <div className="flex-1 min-w-0 leading-none">
                  <h4 className="text-xs font-bold text-base-text truncate">
                    {currentUser.name}
                  </h4>
                  <span className="text-[10px] font-semibold text-base-accent uppercase tracking-wider block mt-1">
                    {currentUser.role}
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-base-border/60 pt-2 text-[11px] font-semibold select-none">
                {canUseShopFloor && (
                  <button
                    type="button"
                    onClick={() => {
                      toggleShopFloorMode();
                      if (!shopFloorMode) {
                        setActiveTab('shopfloor');
                      }
                    }}
                    className={`flex items-center gap-1 cursor-pointer transition-colors ${
                      shopFloorMode
                        ? 'text-amber-600 dark:text-amber-400 font-bold'
                        : 'text-base-muted hover:text-amber-600 dark:hover:text-amber-400'
                    }`}
                  >
                    <Factory className="h-3.5 w-3.5" />
                    <span>{shopFloorMode ? 'Exit SF' : 'Shop Floor'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onChangePassword}
                  className="flex items-center gap-1 text-base-muted hover:text-base-text cursor-pointer transition-colors"
                >
                  <Key className="h-3.5 w-3.5" />
                  <span>Password</span>
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="flex items-center gap-1 text-base-muted hover:text-red-600 dark:hover:text-red-400 cursor-pointer transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Log Out</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center space-y-2 py-0.5">
              <div
                tabIndex={0}
                onMouseEnter={(e) =>
                  showTooltip(e.currentTarget, currentUser.name, `${currentUser.role} · ${isOffline ? 'Offline' : 'Synced'}`)
                }
                onMouseLeave={hideTooltip}
                onFocus={(e) =>
                  showTooltip(e.currentTarget, currentUser.name, `${currentUser.role} · ${isOffline ? 'Offline' : 'Synced'}`)
                }
                onBlur={hideTooltip}
                aria-label={`${currentUser.name} (${currentUser.role})`}
                className="h-9 w-9 rounded-lg bg-base-accent text-base-accent-fg flex items-center justify-center font-bold text-xs uppercase cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-base-accent"
              >
                {currentUser.name.slice(0, 2)}
              </div>

              <div className="w-7 border-t border-base-border/70 my-1" />

              {canUseShopFloor && (
                <button
                  type="button"
                  onClick={() => {
                    toggleShopFloorMode();
                    if (!shopFloorMode) {
                      setActiveTab('shopfloor');
                    }
                  }}
                  onMouseEnter={(e) =>
                    showTooltip(
                      e.currentTarget,
                      shopFloorMode ? 'Exit Shop Floor Mode' : 'Shop Floor Mode'
                    )
                  }
                  onMouseLeave={hideTooltip}
                  onFocus={(e) =>
                    showTooltip(
                      e.currentTarget,
                      shopFloorMode ? 'Exit Shop Floor Mode' : 'Shop Floor Mode'
                    )
                  }
                  onBlur={hideTooltip}
                  aria-label={shopFloorMode ? 'Exit Shop Floor Mode' : 'Shop Floor Mode'}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-base-accent ${
                    shopFloorMode
                      ? 'bg-amber-600 text-white'
                      : 'hover:bg-base-surface2 text-base-muted hover:text-amber-600 dark:hover:text-amber-400'
                  }`}
                >
                  <Factory className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={onChangePassword}
                onMouseEnter={(e) => showTooltip(e.currentTarget, 'Change Password')}
                onMouseLeave={hideTooltip}
                onFocus={(e) => showTooltip(e.currentTarget, 'Change Password')}
                onBlur={hideTooltip}
                aria-label="Change Password"
                className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-base-surface2 text-base-muted hover:text-base-text transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-base-accent"
              >
                <Key className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={onLogout}
                onMouseEnter={(e) => showTooltip(e.currentTarget, 'Log Out')}
                onMouseLeave={hideTooltip}
                onFocus={(e) => showTooltip(e.currentTarget, 'Log Out')}
                onBlur={hideTooltip}
                aria-label="Log Out"
                className="w-9 h-9 rounded-xl flex items-center justify-center hover:bg-base-surface2 text-base-muted hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-base-accent"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Portal Tooltip (never clipped by overflow-y-auto in icon-only mode) */}
      {sidebarCollapsed &&
        tooltip &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            style={{ top: tooltip.top, left: tooltip.left }}
            className="fixed -translate-y-1/2 z-[120] pointer-events-none px-2.5 py-1.5 rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 shadow-lg border border-black/10 dark:border-white/10 whitespace-nowrap flex items-center gap-2 animate-in fade-in duration-100"
          >
            <div className="flex flex-col leading-tight">
              <span className="text-xs font-semibold">{tooltip.label}</span>
              {tooltip.sublabel && (
                <span className="text-[10px] opacity-75 uppercase tracking-wider mt-0.5">
                  {tooltip.sublabel}
                </span>
              )}
            </div>
            {tooltip.badge !== undefined && tooltip.badge > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500 text-white font-mono text-[10px] font-bold tabular-nums leading-none">
                {tooltip.badge}
              </span>
            )}
          </div>,
          document.body
        )}
    </>
  );
}

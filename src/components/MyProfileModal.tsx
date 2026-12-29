import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityLog,
  Employee,
  ProblemReport,
  TimesheetEntry,
  User,
} from '../types';
import { useUIStore } from '../store';
import { getLocalDateStr } from '../utils/helpers';
import {
  X,
  Key,
  LogOut,
  Sun,
  Moon,
  Monitor,
  Rows3,
  Contrast,
  Copy,
  Check,
  Users,
  ArrowRight,
  Clock,
  AlertTriangle,
  LayoutGrid,
  Shield,
  Briefcase,
} from 'lucide-react';
import { showToast } from './Toast';

interface MyProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User;
  employees: Employee[];
  activities: ActivityLog[];
  problemReports: ProblemReport[];
  timesheets: TimesheetEntry[];
  allowedTabs: { id: string; label: string; icon: string; access: any }[];
  onNavigate: (tabId: string) => void;
  onChangePassword: () => void;
  onLogout: () => void;
}

function getInitials(name?: string | null): string {
  const clean = (name || '').trim();
  if (!clean) return 'U';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

function getReadableRole(role?: string | null): string {
  const norm = (role || '').trim().toLowerCase();
  switch (norm) {
    case 'admin':
      return 'Administrator';
    case 'manager':
      return 'Manager';
    case 'coordinator':
      return 'Coordinator';
    case 'project control':
      return 'Project Control';
    case 'quality control':
      return 'Quality Control';
    case 'facility maintanance':
    case 'facility maintenance':
      return 'Facility Maintenance';
    case 'safety':
      return 'Safety / HSE';
    case 'viewer':
      return 'Viewer';
    default:
      return role || 'User';
  }
}

export function MyProfileModal({
  isOpen,
  onClose,
  currentUser,
  employees,
  activities,
  problemReports,
  timesheets,
  allowedTabs,
  onNavigate,
  onChangePassword,
  onLogout,
}: MyProfileModalProps) {
  const [copiedId, setCopiedId] = useState(false);

  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const densityMode = useUIStore((s) => s.densityMode);
  const setDensityMode = useUIStore((s) => s.setDensityMode);
  const highContrast = useUIStore((s) => s.highContrast);
  const toggleHighContrast = useUIStore((s) => s.toggleHighContrast);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  const todayStr = getLocalDateStr();
  const normUserName = (currentUser.name || '').trim().toLowerCase();

  const matchedEmployee = useMemo(() => {
    if (!normUserName) return null;
    return (
      employees.find(
        (e) => !e.isExEmployee && (e.name || '').trim().toLowerCase() === normUserName
      ) || null
    );
  }, [employees, normUserName]);

  const stats = useMemo(() => {
    const todayMs = new Date(`${todayStr}T23:59:59`).getTime();
    const sevenDaysAgoMs = todayMs - 7 * 24 * 60 * 60 * 1000;
    const thirtyDaysAgoStr = new Date(todayMs - 30 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const actions7d = activities.filter((a) => {
      const sameUser =
        (a.userId && a.userId === currentUser.id) ||
        ((a.userName || '').trim().toLowerCase() === normUserName && Boolean(normUserName));
      if (!sameUser) return false;
      const ms = new Date(a.ts || `${a.date}T00:00:00`).getTime();
      return Number.isFinite(ms) && ms >= sevenDaysAgoMs;
    }).length;

    const openIssues = problemReports.filter(
      (r) =>
        r.status === 'Open' &&
        (r.reportedBy || '').trim().toLowerCase() === normUserName &&
        Boolean(normUserName)
    ).length;

    let hours30d = 0;
    if (matchedEmployee) {
      for (const ts of timesheets) {
        if (
          ts.empId === matchedEmployee.id &&
          ts.date >= thirtyDaysAgoStr &&
          ts.date <= todayStr
        ) {
          hours30d += Number(ts.totalHours) || 0;
        }
      }
    }

    return {
      actions7d,
      openIssues,
      hours30d: Math.round(hours30d * 10) / 10,
    };
  }, [activities, problemReports, timesheets, currentUser.id, normUserName, matchedEmployee, todayStr]);

  const teamSnapshot = useMemo(() => {
    const activeEmps = employees.filter((e) => !e.isExEmployee);
    const directCrew = activeEmps
      .filter((e) => {
        const c = (e.coordinator || '').trim().toLowerCase();
        return (
          e.id !== matchedEmployee?.id &&
          Boolean(c) &&
          (c === normUserName ||
            (matchedEmployee && c === (matchedEmployee.name || '').trim().toLowerCase()))
        );
      })
      .sort((a, b) => a.name.localeCompare(b.name));

    const coordCounts = new Map<string, number>();
    for (const e of activeEmps) {
      const key = (e.coordinator || '').trim();
      if (!key) continue;
      coordCounts.set(key, (coordCounts.get(key) || 0) + 1);
    }
    const topCoordinators = Array.from(coordCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 4);

    return {
      reportsTo: (matchedEmployee?.coordinator || '').trim() || null,
      directCrew,
      topCoordinators,
      totalActive: activeEmps.length,
    };
  }, [employees, matchedEmployee, normUserName]);

  if (!isOpen) return null;

  const initials = getInitials(currentUser.name);
  const roleLabel = getReadableRole(currentUser.role);
  const identityMeta = [
    roleLabel,
    matchedEmployee?.position || null,
    matchedEmployee?.location || null,
    matchedEmployee?.shift ? `${matchedEmployee.shift} Shift` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const handleCopyId = async () => {
    const value = matchedEmployee?.empNo
      ? `${matchedEmployee.empNo} (${currentUser.id})`
      : currentUser.id;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(true);
      showToast('Account ID copied', 'success');
      window.setTimeout(() => setCopiedId(false), 1600);
    } catch {
      showToast('Unable to copy ID', 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[180] flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs profile-backdrop-enter"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="my-profile-modal-title"
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] bg-base-surface border border-base-border rounded-2xl shadow-modal overflow-hidden flex flex-col profile-modal-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Austin Crimson Banner Header */}
        <div className="relative h-24 sm:h-28 bg-gradient-to-br from-[#520418] via-[#8a0628] to-[#0f172a] shrink-0 overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0 opacity-20"
            style={{
              backgroundImage:
                'linear-gradient(125deg, rgba(255,255,255,0.22) 1px, transparent 1px), linear-gradient(35deg, rgba(255,255,255,0.12) 1px, transparent 1px)',
              backgroundSize: '32px 32px',
            }}
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close My Profile"
            className="absolute top-3.5 right-3.5 h-8 w-8 rounded-lg bg-black/30 hover:bg-black/50 text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto px-5 sm:px-6 pb-6 space-y-5">
          {/* Identity Row */}
          <div
            className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-4 border-b border-base-border profile-card-enter"
            style={{ animationDelay: '30ms' }}
          >
            <div className="flex items-end gap-3.5 min-w-0">
              <div className="-mt-10 relative z-10 h-16 w-16 sm:h-[72px] sm:w-[72px] rounded-2xl bg-gradient-to-br from-[#92062a] to-[#560419] dark:from-[#e11d48] dark:to-[#881337] text-white ring-4 ring-base-surface shadow-elevated flex items-center justify-center font-condensed font-black text-2xl sm:text-3xl tracking-tight shrink-0 select-none">
                {initials}
              </div>
              <div className="min-w-0 pt-2">
                <h2
                  id="my-profile-modal-title"
                  className="font-condensed font-black text-2xl sm:text-[28px] text-base-text leading-none truncate"
                >
                  {currentUser.name}
                </h2>
                <p className="text-xs sm:text-sm text-base-muted mt-1 truncate">
                  {identityMeta}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleCopyId}
              className="self-start sm:self-end inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-base-surface2 hover:bg-base-surface3 border border-base-border text-xs font-mono tabular-nums text-base-muted hover:text-base-text transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              {copiedId ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Copied ID</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>ID {currentUser.id}</span>
                </>
              )}
            </button>
          </div>

          {/* Staggered KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              {
                label: 'Actions (7d)',
                value: String(stats.actions7d),
                sub: 'Logged updates',
                icon: Briefcase,
                valueClass: 'text-base-text',
                delay: '65ms',
              },
              {
                label: 'Open Issues',
                value: String(stats.openIssues),
                sub: 'Reported by you',
                icon: AlertTriangle,
                valueClass: stats.openIssues > 0 ? 'text-base-danger' : 'text-base-text',
                delay: '100ms',
              },
              {
                label: 'Modules',
                value: String(allowedTabs.length),
                sub: 'Accessible views',
                icon: LayoutGrid,
                valueClass: 'text-base-accent',
                delay: '135ms',
              },
              {
                label: 'Hours (30d)',
                value: matchedEmployee ? `${stats.hours30d}h` : '—',
                sub: matchedEmployee ? matchedEmployee.empNo || 'Matched' : 'No emp match',
                icon: Clock,
                valueClass: 'text-base-text',
                delay: '170ms',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.label}
                  className="bg-base-surface2 border border-base-border rounded-xl p-3.5 profile-card-enter profile-card-lift"
                  style={{ animationDelay: card.delay }}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-base-muted">
                    <span className="truncate">{card.label}</span>
                    <Icon className="h-3.5 w-3.5 opacity-70 shrink-0" />
                  </div>
                  <div
                    className={`text-2xl font-mono font-bold tabular-nums mt-1.5 leading-none ${card.valueClass}`}
                  >
                    {card.value}
                  </div>
                  <div className="text-[11px] text-base-muted mt-1 truncate">
                    {card.sub}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Team & Reporting Card */}
          <div
            className="bg-base-surface2 border border-base-border rounded-xl p-4 space-y-3 profile-card-enter profile-card-lift"
            style={{ animationDelay: '205ms' }}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-base-text flex items-center gap-2">
                <Users className="h-4 w-4 text-base-accent" />
                <span>Team &amp; Reporting</span>
              </h3>
              <span className="text-xs font-mono tabular-nums text-base-muted">
                {teamSnapshot.totalActive} active staff
              </span>
            </div>

            {teamSnapshot.reportsTo || teamSnapshot.directCrew.length > 0 ? (
              <div className="space-y-2 text-xs">
                {teamSnapshot.reportsTo && (
                  <div className="flex items-center justify-between gap-3 py-1.5 border-b border-base-border/70">
                    <span className="text-base-muted">Reports to</span>
                    <span className="font-semibold text-base-text">
                      {teamSnapshot.reportsTo}
                    </span>
                  </div>
                )}
                {teamSnapshot.directCrew.length > 0 && (
                  <div className="flex items-center justify-between gap-3 py-1">
                    <span className="text-base-muted">Direct crew</span>
                    <span className="font-mono tabular-nums font-semibold text-base-text">
                      {teamSnapshot.directCrew.length} member
                      {teamSnapshot.directCrew.length !== 1 ? 's' : ''}
                    </span>
                  </div>
                )}
              </div>
            ) : teamSnapshot.topCoordinators.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {teamSnapshot.topCoordinators.map((coord) => (
                  <div
                    key={coord.name}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-base-surface border border-base-border/80 text-xs"
                  >
                    <span className="font-semibold text-base-text truncate">
                      {coord.name}
                    </span>
                    <span className="font-mono tabular-nums text-base-muted shrink-0">
                      {coord.count} crew
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-base-muted">
                No coordinator hierarchy configured in Employees directory yet.
              </p>
            )}
          </div>

          {/* Display Preferences Cards */}
          <div
            className="space-y-2.5 profile-card-enter"
            style={{ animationDelay: '240ms' }}
          >
            <h3 className="text-sm font-bold text-base-text px-0.5">Display Preferences</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                { id: 'light' as const, label: 'Light', icon: Sun },
                { id: 'dark' as const, label: 'Dark', icon: Moon },
                { id: 'system' as const, label: 'System', icon: Monitor },
              ].map((opt) => {
                const Icon = opt.icon;
                const active = theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTheme(opt.id)}
                    className={`flex items-center justify-between gap-2 px-3.5 py-3 rounded-xl border text-xs font-semibold cursor-pointer profile-card-lift ${
                      active
                        ? 'bg-base-accent text-base-accent-fg border-base-accent'
                        : 'bg-base-surface2 text-base-text border-base-border hover:bg-base-surface3'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Icon className="h-4 w-4" />
                      <span>{opt.label}</span>
                    </span>
                    {active && <Check className="h-3.5 w-3.5" />}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  setDensityMode(densityMode === 'compact' ? 'comfortable' : 'compact')
                }
                aria-pressed={densityMode === 'compact'}
                className="flex items-center justify-between gap-2 px-3.5 py-3 rounded-xl bg-base-surface2 hover:bg-base-surface3 border border-base-border text-xs font-semibold text-base-text cursor-pointer profile-card-lift"
              >
                <span className="flex items-center gap-2">
                  <Rows3 className="h-4 w-4 text-base-accent" />
                  <span>Compact Density</span>
                </span>
                <span
                  className={`font-mono tabular-nums ${
                    densityMode === 'compact' ? 'text-base-accent' : 'text-base-muted'
                  }`}
                >
                  {densityMode === 'compact' ? 'On' : 'Off'}
                </span>
              </button>

              <button
                type="button"
                onClick={toggleHighContrast}
                aria-pressed={highContrast}
                className="flex items-center justify-between gap-2 px-3.5 py-3 rounded-xl bg-base-surface2 hover:bg-base-surface3 border border-base-border text-xs font-semibold text-base-text cursor-pointer profile-card-lift"
              >
                <span className="flex items-center gap-2">
                  <Contrast className="h-4 w-4 text-base-accent" />
                  <span>High-Contrast Mode</span>
                </span>
                <span
                  className={`font-mono tabular-nums ${
                    highContrast ? 'text-base-accent' : 'text-base-muted'
                  }`}
                >
                  {highContrast ? 'On' : 'Off'}
                </span>
              </button>
            </div>
          </div>

          {/* Quick Jump Modules */}
          {allowedTabs.length > 0 && (
            <div
              className="space-y-2.5 profile-card-enter"
              style={{ animationDelay: '275ms' }}
            >
              <h3 className="text-sm font-bold text-base-text px-0.5">Quick Jump</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {allowedTabs.slice(0, 6).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      onNavigate(tab.id);
                      onClose();
                    }}
                    className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-base-surface2 hover:bg-base-surface3 border border-base-border text-xs font-semibold text-base-text cursor-pointer profile-card-lift"
                  >
                    <span className="truncate">{tab.label}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-base-muted shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Security Actions */}
          <div
            className="pt-3 border-t border-base-border flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 profile-card-enter"
            style={{ animationDelay: '310ms' }}
          >
            <div className="flex items-center gap-2 text-xs text-base-muted">
              <Shield className="h-4 w-4 text-base-accent shrink-0" />
              <span>Signed in as {roleLabel}</span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onChangePassword();
                }}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-base-accent text-base-accent-fg hover:bg-base-accent2 cursor-pointer whitespace-nowrap profile-card-lift"
              >
                <Key className="h-3.5 w-3.5" />
                <span>Change Password</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLogout();
                }}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-base-surface2 hover:bg-base-danger-dim text-base-danger border border-base-border cursor-pointer whitespace-nowrap profile-card-lift"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>Log Out</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccentPresetId, Employee, OrgSettings, Project, User } from '../types';
import { can } from '../utils/permissions';
import { ACCENT_PRESETS, DEFAULT_ACCENT_PRESET } from '../utils/themeUtils';
import {
  areOrgSettingsEqual,
  findOrgSettingUsageCount,
  generateUniqueSettingKey,
  resolveColorHex,
  slugifySettingKey,
  validateOrgSettings,
} from '../utils/orgSettingsUtils';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Building2,
  Check,
  Contrast,
  Eye,
  Image as ImageIcon,
  Layers,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Rows3,
  Save,
  Settings,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import { useUIStore } from '../store';

type OrgSectionTab = 'profile' | 'workflow' | 'catalogs' | 'appearance';

interface OrgSettingsPageProps {
  orgSettings: OrgSettings;
  currentUser?: User | null;
  projects?: Project[];
  employees?: Employee[];
  onSave: (settings: Partial<OrgSettings>) => Promise<void>;
  onApplyTemplate: (templateKey: string) => Promise<void>;
  showToast?: (msg: string, type?: 'success' | 'error') => void;
}

async function compressImageDataUrl(file: File, maxDim = 1920, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = (ev) => {
      const dataUrl = ev.target?.result as string;
      if (!dataUrl) {
        reject(new Error('Empty image data'));
        return;
      }
      // Keep small SVGs or tiny files (< 450KB) crisp without rasterizing
      if (file.type === 'image/svg+xml' || dataUrl.length < 450 * 1024) {
        resolve(dataUrl);
        return;
      }
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const compressed = canvas.toDataURL('image/jpeg', quality);
        resolve(compressed.length < dataUrl.length ? compressed : dataUrl);
      };
      img.onerror = () => reject(new Error('Invalid image file'));
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function OrgSettingsPage({
  orgSettings,
  currentUser,
  projects = [],
  employees = [],
  onSave,
  onApplyTemplate,
  showToast,
}: OrgSettingsPageProps) {
  const [activeSection, setActiveSection] = useState<OrgSectionTab>('profile');
  const [formData, setFormData] = useState<OrgSettings>(orgSettings);
  const [isSaving, setIsSaving] = useState(false);
  const [templateConfirm, setTemplateConfirm] = useState<string | null>(null);
  const [remoteChangedWhileDirty, setRemoteChangedWhileDirty] = useState(false);
  const [pendingDeleteConfirm, setPendingDeleteConfirm] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);
  const [catalogDrafts, setCatalogDrafts] = useState<Record<string, string>>({});
  const [catalogErrors, setCatalogErrors] = useState<Record<string, string>>({});
  const [isCompressingBg, setIsCompressingBg] = useState(false);

  const {
    theme,
    setTheme,
    setAccentPreset,
    densityMode,
    setDensityMode,
    highContrast,
    setHighContrast,
    backgroundImage,
    backgroundOpacity,
    setBackgroundImage,
    setBackgroundOpacity,
    resetBackground,
  } = useUIStore();
  const bgFileInputRef = useRef<HTMLInputElement>(null);

  const hasAccess = useMemo(() => {
    return can(currentUser ?? null, 'manageOrgSettings') || currentUser?.role === 'admin';
  }, [currentUser]);

  const isDirty = useMemo(() => !areOrgSettingsEqual(formData, orgSettings), [formData, orgSettings]);
  const validation = useMemo(() => validateOrgSettings(formData), [formData]);

  // Only overwrite formData from remote Firestore updates if user has no unsaved local edits
  const lastRemoteTimestampRef = useRef<string>(orgSettings.updatedAt);
  useEffect(() => {
    if (!isDirty) {
      setFormData(orgSettings);
      setRemoteChangedWhileDirty(false);
      lastRemoteTimestampRef.current = orgSettings.updatedAt;
    } else if (orgSettings.updatedAt !== lastRemoteTimestampRef.current) {
      setRemoteChangedWhileDirty(true);
      lastRemoteTimestampRef.current = orgSettings.updatedAt;
    }
  }, [orgSettings, isDirty]);

  const notify = (msg: string, type: 'success' | 'error' = 'success') => {
    if (showToast) {
      showToast(msg, type);
    } else {
      window.dispatchEvent(
        new CustomEvent('app-toast', {
          detail: { message: msg, type },
        })
      );
    }
  };

  const handleDiscard = () => {
    setFormData(orgSettings);
    setRemoteChangedWhileDirty(false);
    setCatalogErrors({});
  };

  const handleSave = async () => {
    if (!hasAccess) {
      notify('You do not have permission to update organization settings.', 'error');
      return;
    }
    if (!validation.valid) {
      notify(validation.errors[0] || 'Please fix validation errors before saving.', 'error');
      return;
    }
    try {
      setIsSaving(true);
      const cleaned: Partial<OrgSettings> = {
        ...formData,
        companyName: (formData.companyName || '').trim() || 'EPC Control System',
        companyShortCode: (formData.companyShortCode || '').trim().toUpperCase() || 'EPC',
        workOrderPrefix: (formData.workOrderPrefix || '').trim().toUpperCase() || 'WO',
        defaultShiftHours: Number(formData.defaultShiftHours ?? 8),
        accentPreset: formData.accentPreset || DEFAULT_ACCENT_PRESET,
        processingStages: formData.processingStages.map((s, idx) => ({
          ...s,
          key: slugifySettingKey(s.key, `stage_${idx + 1}`),
          label: s.label.trim(),
          order: idx + 1,
        })),
        tradePositions: formData.tradePositions.map((t, idx) => ({
          ...t,
          key: slugifySettingKey(t.key, `trade_${idx + 1}`),
          label: t.label.trim(),
        })),
        inspectionTypes: formData.inspectionTypes.map((v) => v.trim()).filter(Boolean),
        projectCategories: formData.projectCategories.map((v) => v.trim()).filter(Boolean),
        projectLocations: formData.projectLocations.map((v) => v.trim()).filter(Boolean),
        issueCategories: formData.issueCategories.map((v) => v.trim()).filter(Boolean),
        terminology: {
          gaNumberLabel: formData.terminology.gaNumberLabel.trim(),
          materialProcessingLabel: formData.terminology.materialProcessingLabel.trim(),
          wireConsumableLabel: formData.terminology.wireConsumableLabel.trim(),
        },
      };
      await onSave(cleaned);
      setRemoteChangedWhileDirty(false);
      notify('Organization settings saved successfully!', 'success');
    } catch (err) {
      console.error(err);
      notify('Failed to save organization settings. Check your permissions.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleBgFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      notify('Source image is too large (max 10 MB before compression).', 'error');
      return;
    }
    try {
      setIsCompressingBg(true);
      const compressed = await compressImageDataUrl(file);
      const persisted = setBackgroundImage(compressed);
      if (!persisted) {
        notify('Image still exceeds browser storage quota. Please pick a smaller image.', 'error');
        return;
      }
      notify('Workspace wallpaper updated for this browser.', 'success');
    } catch (err) {
      console.error(err);
      notify('Could not process selected image file.', 'error');
    } finally {
      setIsCompressingBg(false);
    }
  };

  const handleTemplateChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (!hasAccess) return;
    const val = e.target.value;
    if (val === 'custom') {
      setFormData((prev) => ({ ...prev, industryTemplate: 'custom' }));
      return;
    }
    setTemplateConfirm(val);
  };

  const confirmApplyTemplate = async (templateKey: string) => {
    if (!hasAccess) return;
    try {
      setIsSaving(true);
      await onApplyTemplate(templateKey);
      setTemplateConfirm(null);
      setRemoteChangedWhileDirty(false);
      notify(`Applied ${templateKey.toUpperCase()} template defaults.`, 'success');
    } catch (err) {
      console.error(err);
      notify('Failed to apply template.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Processing Stages helpers
  const handleStageChange = (idx: number, field: string, val: any) => {
    if (!hasAccess) return;
    setFormData((prev) => {
      const stages = [...prev.processingStages];
      stages[idx] = { ...stages[idx], [field]: val };
      return { ...prev, processingStages: stages, industryTemplate: 'custom' };
    });
  };

  const addStage = () => {
    if (!hasAccess) return;
    setFormData((prev) => {
      const nextKey = generateUniqueSettingKey(
        prev.processingStages.map((s) => s.key),
        'stage'
      );
      const numMatch = nextKey.match(/(\d+)$/);
      const suffix = numMatch ? numMatch[1] : String(prev.processingStages.length + 1);
      const stages = [
        ...prev.processingStages,
        {
          key: nextKey,
          label: `Stage ${suffix}`,
          color: '#3b82f6',
          order: prev.processingStages.length + 1,
        },
      ];
      return { ...prev, processingStages: stages, industryTemplate: 'custom' };
    });
  };

  const removeStage = (idx: number) => {
    if (!hasAccess) return;
    const stage = formData.processingStages[idx];
    const usageCount = stage ? findOrgSettingUsageCount('stage', stage.key, projects, employees) : 0;
    const execRemove = () => {
      setFormData((prev) => {
        const stages = prev.processingStages
          .filter((_, i) => i !== idx)
          .map((s, i) => ({ ...s, order: i + 1 }));
        return { ...prev, processingStages: stages, industryTemplate: 'custom' };
      });
    };
    if (usageCount > 0 && stage) {
      setPendingDeleteConfirm({
        title: `Remove Stage "${stage.label}"?`,
        message: `${usageCount} active project material item(s) currently track "${stage.label}". Removing this stage will hide its column in processing trackers until reassigned.`,
        onConfirm: execRemove,
      });
      return;
    }
    execRemove();
  };

  const moveStage = (idx: number, dir: -1 | 1) => {
    if (!hasAccess) return;
    setFormData((prev) => {
      const stages = [...prev.processingStages];
      const targetIdx = idx + dir;
      if (targetIdx < 0 || targetIdx >= stages.length) return prev;
      const temp = stages[idx];
      stages[idx] = stages[targetIdx];
      stages[targetIdx] = temp;
      return {
        ...prev,
        processingStages: stages.map((s, i) => ({ ...s, order: i + 1 })),
        industryTemplate: 'custom',
      };
    });
  };

  // Trade Positions helpers
  const handleTradeChange = (idx: number, field: string, val: any) => {
    if (!hasAccess) return;
    setFormData((prev) => {
      const trades = [...prev.tradePositions];
      trades[idx] = { ...trades[idx], [field]: val };
      return { ...prev, tradePositions: trades, industryTemplate: 'custom' };
    });
  };

  const addTrade = () => {
    if (!hasAccess) return;
    setFormData((prev) => {
      const nextKey = generateUniqueSettingKey(
        prev.tradePositions.map((t) => t.key),
        'trade'
      );
      const numMatch = nextKey.match(/(\d+)$/);
      const suffix = numMatch ? numMatch[1] : String(prev.tradePositions.length + 1);
      const trades = [
        ...prev.tradePositions,
        { key: nextKey, label: `Role ${suffix}`, color: '#10b981' },
      ];
      return { ...prev, tradePositions: trades, industryTemplate: 'custom' };
    });
  };

  const removeTrade = (idx: number) => {
    if (!hasAccess) return;
    const trade = formData.tradePositions[idx];
    const usageCount = trade
      ? Math.max(
          findOrgSettingUsageCount('trade', trade.label, projects, employees),
          findOrgSettingUsageCount('trade', trade.key, projects, employees)
        )
      : 0;
    const execRemove = () => {
      setFormData((prev) => ({
        ...prev,
        tradePositions: prev.tradePositions.filter((_, i) => i !== idx),
        industryTemplate: 'custom',
      }));
    };
    if (usageCount > 0 && trade) {
      setPendingDeleteConfirm({
        title: `Remove Trade Role "${trade.label}"?`,
        message: `${usageCount} employee record(s) currently reference "${trade.label}". Removing it may affect manpower filtering.`,
        onConfirm: execRemove,
      });
      return;
    }
    execRemove();
  };

  // String List Helper with inline quick-add & duplicate prevention
  const renderStringListEditor = (
    catalogKey: 'inspectionTypes' | 'projectCategories' | 'projectLocations' | 'issueCategories',
    title: string,
    description: string,
    list: string[],
    usageType?: 'category' | 'location',
    onUpdate?: (newList: string[]) => void
  ) => {
    const draft = catalogDrafts[catalogKey] || '';
    const errMsg = catalogErrors[catalogKey] || validation.fieldErrors[catalogKey];

    const commitDraft = () => {
      if (!hasAccess || !onUpdate) return;
      const trimmed = draft.trim();
      if (!trimmed) {
        setCatalogErrors((prev) => ({ ...prev, [catalogKey]: 'Please enter a name before adding.' }));
        return;
      }
      if (list.some((item) => item.trim().toLowerCase() === trimmed.toLowerCase())) {
        setCatalogErrors((prev) => ({ ...prev, [catalogKey]: `"${trimmed}" already exists in this list.` }));
        return;
      }
      setCatalogErrors((prev) => ({ ...prev, [catalogKey]: '' }));
      setCatalogDrafts((prev) => ({ ...prev, [catalogKey]: '' }));
      onUpdate([...list, trimmed]);
    };

    const handleRemoveCatalogItem = (idx: number) => {
      if (!hasAccess || !onUpdate) return;
      const val = list[idx];
      const usageCount = usageType ? findOrgSettingUsageCount(usageType, val, projects, employees) : 0;
      const execRemove = () => onUpdate(list.filter((_, i) => i !== idx));
      if (usageCount > 0) {
        setPendingDeleteConfirm({
          title: `Remove "${val}"?`,
          message: `${usageCount} project(s) currently use "${val}". Existing records will keep the text, but it will no longer appear in dropdown options.`,
          onConfirm: execRemove,
        });
        return;
      }
      execRemove();
    };

    return (
      <div className="bg-base-surface border border-base-border rounded-xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="font-condensed font-extrabold text-base text-base-text uppercase tracking-wide">
              {title}
            </h3>
            <p className="text-xs text-base-muted">{description}</p>
          </div>
          <span className="text-xs font-mono text-base-muted tabular-nums shrink-0">
            {list.length} items
          </span>
        </div>

        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
          {list.length === 0 ? (
            <p className="text-xs text-base-muted italic py-2">No entries configured yet.</p>
          ) : (
            list.map((item, idx) => {
              const usageCount = usageType ? findOrgSettingUsageCount(usageType, item, projects, employees) : 0;
              return (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    disabled={!hasAccess}
                    value={item}
                    onChange={(e) => {
                      if (!onUpdate) return;
                      const copy = [...list];
                      copy[idx] = e.target.value;
                      onUpdate(copy);
                    }}
                    className="flex-1 bg-base-bg border border-base-border text-base-text px-3 py-1.5 rounded-lg text-sm focus:outline-none focus:border-base-accent disabled:opacity-60"
                  />
                  {usageCount > 0 && (
                    <span className="text-[11px] font-mono text-base-muted tabular-nums shrink-0" title={`Used by ${usageCount} project(s)`}>
                      {usageCount} proj
                    </span>
                  )}
                  {hasAccess && (
                    <button
                      type="button"
                      onClick={() => handleRemoveCatalogItem(idx)}
                      className="p-1.5 text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer"
                      title="Remove item"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {hasAccess && (
          <div className="space-y-1.5 pt-2 border-t border-base-border/60">
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draft}
                onChange={(e) => {
                  setCatalogDrafts((prev) => ({ ...prev, [catalogKey]: e.target.value }));
                  if (catalogErrors[catalogKey]) {
                    setCatalogErrors((prev) => ({ ...prev, [catalogKey]: '' }));
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitDraft();
                  }
                }}
                placeholder="Type new item and press Enter..."
                className="flex-1 bg-base-surface2 border border-base-border text-base-text px-3 py-1.5 rounded-lg text-xs focus:outline-none focus:border-base-accent"
              />
              <button
                type="button"
                onClick={commitDraft}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-base-surface2 hover:bg-base-surface3 text-base-text rounded-lg text-xs font-bold transition-colors border border-base-border cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </div>
            {errMsg && <p className="text-[11px] text-red-400 font-medium">{errMsg}</p>}
          </div>
        )}
      </div>
    );
  };

  const sectionTabs: Array<{
    id: OrgSectionTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'profile', label: 'Profile & Template', icon: Building2 },
    { id: 'workflow', label: 'Workflow & Roles', icon: Layers },
    { id: 'catalogs', label: 'Catalogs & Labels', icon: Tag },
    { id: 'appearance', label: 'Appearance (Local)', icon: ImageIcon },
  ];

  const isPlainWorkspace = !backgroundImage || backgroundOpacity === 0;

  return (
    <div className="max-w-6xl mx-auto space-y-5 pb-24">
      {/* Header Bar */}
      <div className="bg-base-surface p-5 rounded-xl border border-base-border space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-base-accent/10 text-base-accent rounded-xl shrink-0">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-condensed font-extrabold text-xl text-base-text uppercase tracking-wider">
                Organization Settings
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-base-muted mt-0.5">
                <span>Configure company profile, processing stages, trade roles, catalogs, and terminology.</span>
                {activeSection !== 'appearance' && (
                  <>
                    <span aria-hidden="true">·</span>
                    {isDirty ? (
                      <span className="text-amber-500 font-semibold">Unsaved changes</span>
                    ) : (
                      <span className="text-emerald-500 font-medium">Synced with workspace</span>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          {hasAccess && activeSection !== 'appearance' && (
            <div className="flex items-center gap-2 shrink-0">
              {isDirty && (
                <button
                  type="button"
                  onClick={handleDiscard}
                  disabled={isSaving}
                  className="px-3.5 py-2 bg-base-surface2 hover:bg-base-surface3 border border-base-border text-base-text text-xs font-bold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Discard
                </button>
              )}
              <button
                type="button"
                onClick={handleSave}
                disabled={isSaving || !isDirty || !validation.valid}
                className="flex items-center justify-center gap-2 px-5 py-2 bg-base-accent hover:bg-base-accent/90 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Sub-section Navigation */}
        <div className="flex flex-wrap items-center gap-1 bg-base-surface2 border border-base-border p-1 rounded-xl w-fit">
          {sectionTabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-base-surface text-base-text shadow-xs border border-base-border/80'
                    : 'text-base-muted hover:text-base-text'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Permission Read-Only Alert */}
      {!hasAccess && activeSection !== 'appearance' && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 text-xs text-amber-400 flex items-center gap-2.5">
          <Lock className="w-4 h-4 shrink-0" />
          <span>
            Read-only mode. Only administrators or users granted <strong>Manage System Settings</strong> permission can modify organization configuration.
          </span>
        </div>
      )}

      {/* Remote Change Conflict Notice */}
      {remoteChangedWhileDirty && (
        <div className="bg-blue-500/10 border border-blue-500/30 rounded-xl px-4 py-3 text-xs text-blue-300 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 shrink-0" />
            <span>Another administrator updated Organization Settings while you were editing.</span>
          </div>
          <button
            type="button"
            onClick={handleDiscard}
            className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold text-xs cursor-pointer whitespace-nowrap shrink-0"
          >
            Reload Latest
          </button>
        </div>
      )}

      {/* Validation Summary Alert */}
      {!validation.valid && activeSection !== 'appearance' && (
        <div className="bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 text-xs text-red-400 space-y-1">
          <div className="font-bold flex items-center gap-1.5">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Fix {validation.errors.length} configuration issue(s) before saving:</span>
          </div>
          <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
            {validation.errors.slice(0, 4).map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 1: PROFILE & INDUSTRY TEMPLATE                           */}
      {/* ============================================================ */}
      {activeSection === 'profile' && (
        <div className="space-y-5">
          <div className="bg-base-surface border border-base-border rounded-xl p-5 space-y-4">
            <div>
              <h2 className="font-condensed font-extrabold text-lg text-base-text uppercase tracking-wide">
                Company Profile &amp; Operating Defaults
              </h2>
              <p className="text-xs text-base-muted">
                Organization identity displayed on console footers, QR labels, and report headers.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-bold text-base-text block">Company Name</label>
                <input
                  type="text"
                  disabled={!hasAccess}
                  value={formData.companyName ?? ''}
                  onChange={(e) => setFormData((prev) => ({ ...prev, companyName: e.target.value }))}
                  placeholder="e.g. EPC Control System"
                  className="w-full bg-base-bg border border-base-border text-base-text px-3 py-2 rounded-lg text-sm font-semibold focus:outline-none focus:border-base-accent disabled:opacity-60"
                />
                {validation.fieldErrors.companyName && (
                  <p className="text-[11px] text-red-400">{validation.fieldErrors.companyName}</p>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-base-text block">Short Code</label>
                <input
                  type="text"
                  disabled={!hasAccess}
                  maxLength={10}
                  value={formData.companyShortCode ?? ''}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, companyShortCode: e.target.value.toUpperCase() }))
                  }
                  placeholder="e.g. EPC"
                  className="w-full bg-base-bg border border-base-border text-base-text px-3 py-2 rounded-lg text-sm font-mono uppercase focus:outline-none focus:border-base-accent disabled:opacity-60"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-base-text block">Work Order Prefix</label>
                <input
                  type="text"
                  disabled={!hasAccess}
                  maxLength={8}
                  value={formData.workOrderPrefix ?? ''}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, workOrderPrefix: e.target.value.toUpperCase() }))
                  }
                  placeholder="e.g. WO"
                  className="w-full bg-base-bg border border-base-border text-base-text px-3 py-2 rounded-lg text-sm font-mono uppercase focus:outline-none focus:border-base-accent disabled:opacity-60"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-base-text block">Standard Shift (Hours/Day)</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  step={0.5}
                  disabled={!hasAccess}
                  value={formData.defaultShiftHours ?? 8}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      defaultShiftHours: Number(e.target.value),
                    }))
                  }
                  className="w-full bg-base-bg border border-base-border text-base-text px-3 py-2 rounded-lg text-sm font-mono tabular-nums focus:outline-none focus:border-base-accent disabled:opacity-60"
                />
                {validation.fieldErrors.defaultShiftHours && (
                  <p className="text-[11px] text-red-400">{validation.fieldErrors.defaultShiftHours}</p>
                )}
              </div>
            </div>
          </div>

          {/* Organization Brand Accent Palette */}
          <div className="bg-base-surface border border-base-border rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-condensed font-extrabold text-lg text-base-text uppercase tracking-wide flex items-center gap-2">
                  <Palette className="w-4 h-4 text-base-accent" />
                  <span>Workspace Brand Accent Palette</span>
                </h2>
                <p className="text-xs text-base-muted">
                  Applies a cohesive primary accent across navigation, badges, logos, and buttons organization-wide.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {(Object.keys(ACCENT_PRESETS) as AccentPresetId[]).map((presetId) => {
                const preset = ACCENT_PRESETS[presetId];
                const isSelected = (formData.accentPreset || DEFAULT_ACCENT_PRESET) === presetId;
                return (
                  <button
                    key={presetId}
                    type="button"
                    disabled={!hasAccess}
                    onClick={() => {
                      setFormData((prev) => ({ ...prev, accentPreset: presetId }));
                      setAccentPreset(presetId);
                    }}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-60 flex flex-col gap-2 ${
                      isSelected
                        ? 'bg-base-accent-dim border-base-accent ring-1 ring-base-accent/40'
                        : 'bg-base-surface2 border-base-border hover:bg-base-surface3'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="w-6 h-6 rounded-lg border border-black/15 dark:border-white/20 shrink-0"
                        style={{ backgroundColor: preset.swatchHex }}
                      />
                      {isSelected && (
                        <Check className="w-4 h-4 text-base-accent shrink-0" />
                      )}
                    </div>
                    <div>
                      <div className="text-xs font-bold text-base-text">{preset.label}</div>
                      <div className="text-[10px] text-base-muted leading-snug mt-0.5">{preset.description}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-base-surface border border-base-border rounded-xl p-5 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="font-condensed font-extrabold text-lg text-base-text uppercase tracking-wide">
                  Industry Template Preset
                </h2>
                <p className="text-xs text-base-muted">
                  Load pre-configured stages, trade roles, inspection types, and terminology while preserving your company identity.
                </p>
              </div>

              <select
                disabled={!hasAccess}
                value={formData.industryTemplate || 'custom'}
                onChange={handleTemplateChange}
                className="bg-base-bg border border-base-border text-base-text px-4 py-2 rounded-lg text-sm font-semibold focus:outline-none focus:border-base-accent cursor-pointer min-w-[230px] disabled:opacity-60"
              >
                <option value="fabrication">Fabrication &amp; Manufacturing</option>
                <option value="construction">Construction &amp; Building</option>
                <option value="it">IT &amp; Software Development</option>
                <option value="general">General Project Management</option>
                <option value="custom">Custom Configuration</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 2: WORKFLOW STAGES & TRADE ROLES                         */}
      {/* ============================================================ */}
      {activeSection === 'workflow' && (
        <div className="space-y-5">
          {/* Processing Stages */}
          <div className="bg-base-surface border border-base-border rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-condensed font-extrabold text-lg text-base-text uppercase tracking-wide">
                  Work Processing Stages ({formData.processingStages.length})
                </h2>
                <p className="text-xs text-base-muted">
                  Stages appear across Material Processing and Project Spotlight tracking columns.
                </p>
              </div>
              {hasAccess && (
                <button
                  type="button"
                  onClick={addStage}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-base-accent text-white rounded-lg text-xs font-bold hover:bg-base-accent/90 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Stage</span>
                </button>
              )}
            </div>

            {validation.fieldErrors.processingStages && (
              <p className="text-xs text-red-400 font-medium">{validation.fieldErrors.processingStages}</p>
            )}

            <div className="space-y-2.5">
              {formData.processingStages.map((stage, idx) => {
                const hexColor = resolveColorHex(stage.color, '#3b82f6');
                const stageErr = validation.stageErrors[idx];
                const usageCount = findOrgSettingUsageCount('stage', stage.key, projects, employees);

                return (
                  <div
                    key={idx}
                    className={`p-3 bg-base-bg/60 border rounded-xl space-y-2 ${
                      stageErr ? 'border-red-500/60' : 'border-base-border'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                      {hasAccess && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => moveStage(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 text-base-muted hover:text-base-text disabled:opacity-25 cursor-pointer"
                            title="Move Up"
                          >
                            <ArrowUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveStage(idx, 1)}
                            disabled={idx === formData.processingStages.length - 1}
                            className="p-1 text-base-muted hover:text-base-text disabled:opacity-25 cursor-pointer"
                            title="Move Down"
                          >
                            <ArrowDown className="w-4 h-4" />
                          </button>
                        </div>
                      )}

                      <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="text-[11px] font-bold text-base-muted block mb-1">
                            Stage Key
                          </label>
                          <input
                            type="text"
                            disabled={!hasAccess}
                            value={stage.key}
                            onChange={(e) =>
                              handleStageChange(
                                idx,
                                'key',
                                e.target.value.toLowerCase().replace(/[^a-z0-9_-]+/g, '_')
                              )
                            }
                            className="w-full bg-base-surface border border-base-border text-base-text px-3 py-1.5 rounded-lg text-xs font-mono disabled:opacity-60"
                            placeholder="stage_key"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-base-muted block mb-1">
                            Display Label
                          </label>
                          <input
                            type="text"
                            disabled={!hasAccess}
                            value={stage.label}
                            onChange={(e) => handleStageChange(idx, 'label', e.target.value)}
                            className="w-full bg-base-surface border border-base-border text-base-text px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-60"
                            placeholder="Display Name"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-base-muted block mb-1">
                            Color
                          </label>
                          <div className="flex items-center gap-2">
                            <input
                              type="color"
                              disabled={!hasAccess}
                              value={hexColor}
                              onChange={(e) => handleStageChange(idx, 'color', e.target.value)}
                              className="w-8 h-8 rounded border border-base-border cursor-pointer bg-transparent disabled:opacity-60 shrink-0"
                            />
                            <input
                              type="text"
                              disabled={!hasAccess}
                              value={stage.color}
                              onChange={(e) => handleStageChange(idx, 'color', e.target.value)}
                              className="flex-1 bg-base-surface border border-base-border text-base-text px-2.5 py-1.5 rounded-lg text-xs font-mono disabled:opacity-60"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                        <span className="text-[11px] font-mono text-base-muted tabular-nums">
                          {usageCount > 0 ? `${usageCount} active` : `#${idx + 1}`}
                        </span>
                        {hasAccess && (
                          <button
                            type="button"
                            onClick={() => removeStage(idx)}
                            className="p-2 text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer"
                            title="Remove Stage"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    {stageErr && <p className="text-[11px] text-red-400 font-medium">{stageErr}</p>}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Trade / Position Roles */}
          <div className="bg-base-surface border border-base-border rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-condensed font-extrabold text-lg text-base-text uppercase tracking-wide">
                  Trade &amp; Position Roles ({formData.tradePositions.length})
                </h2>
                <p className="text-xs text-base-muted">
                  Personnel trades used for Manpower allocation and Focus 24 categorization.
                </p>
              </div>
              {hasAccess && (
                <button
                  type="button"
                  onClick={addTrade}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-base-accent text-white rounded-lg text-xs font-bold hover:bg-base-accent/90 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Trade</span>
                </button>
              )}
            </div>

            {validation.fieldErrors.tradePositions && (
              <p className="text-xs text-red-400 font-medium">{validation.fieldErrors.tradePositions}</p>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {formData.tradePositions.map((trade, idx) => {
                const hexColor = resolveColorHex(trade.color, '#2c6eb3');
                const tradeErr = validation.tradeErrors[idx];
                const usageCount = Math.max(
                  findOrgSettingUsageCount('trade', trade.label, projects, employees),
                  findOrgSettingUsageCount('trade', trade.key, projects, employees)
                );

                return (
                  <div
                    key={idx}
                    className={`p-3 bg-base-bg/60 border rounded-xl space-y-2 ${
                      tradeErr ? 'border-red-500/60' : 'border-base-border'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex-1 grid grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-bold text-base-muted block mb-1">
                            Role Key
                          </label>
                          <input
                            type="text"
                            disabled={!hasAccess}
                            value={trade.key}
                            onChange={(e) =>
                              handleTradeChange(
                                idx,
                                'key',
                                e.target.value.toLowerCase().replace(/[^a-z0-9_-]+/g, '_')
                              )
                            }
                            className="w-full bg-base-surface border border-base-border text-base-text px-3 py-1.5 rounded-lg text-xs font-mono disabled:opacity-60"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] font-bold text-base-muted block mb-1">
                            Display Label
                          </label>
                          <input
                            type="text"
                            disabled={!hasAccess}
                            value={trade.label}
                            onChange={(e) => handleTradeChange(idx, 'label', e.target.value)}
                            className="w-full bg-base-surface border border-base-border text-base-text px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-60"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-base-muted block mb-1">Color</label>
                        <input
                          type="color"
                          disabled={!hasAccess}
                          value={hexColor}
                          onChange={(e) => handleTradeChange(idx, 'color', e.target.value)}
                          className="w-8 h-8 rounded border border-base-border cursor-pointer bg-transparent block disabled:opacity-60"
                        />
                      </div>

                      {hasAccess && (
                        <button
                          type="button"
                          onClick={() => removeTrade(idx)}
                          className="p-2 text-red-400 hover:text-red-300 hover:bg-red-500/10 rounded-lg transition-colors cursor-pointer self-end"
                          title={usageCount > 0 ? `Assigned to ${usageCount} employee(s)` : 'Remove Role'}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      {tradeErr ? (
                        <span className="text-red-400 font-medium">{tradeErr}</span>
                      ) : (
                        <span className="text-base-muted font-mono tabular-nums">
                          {usageCount > 0 ? `${usageCount} employee(s) assigned` : 'Unassigned'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 3: CATALOGS & TERMINOLOGY LABELS                         */}
      {/* ============================================================ */}
      {activeSection === 'catalogs' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {renderStringListEditor(
              'inspectionTypes',
              'Inspection & Quality Types',
              'Options available in Quality Control inspection requests.',
              formData.inspectionTypes,
              undefined,
              (list) => setFormData((prev) => ({ ...prev, inspectionTypes: list, industryTemplate: 'custom' }))
            )}

            {renderStringListEditor(
              'projectCategories',
              'Project Categories',
              'Categories for grouping projects in list views and filters.',
              formData.projectCategories,
              'category',
              (list) => setFormData((prev) => ({ ...prev, projectCategories: list, industryTemplate: 'custom' }))
            )}

            {renderStringListEditor(
              'projectLocations',
              'Project Locations & Worksites',
              'Worksite, workshop, or bay location options.',
              formData.projectLocations,
              'location',
              (list) => setFormData((prev) => ({ ...prev, projectLocations: list, industryTemplate: 'custom' }))
            )}

            {renderStringListEditor(
              'issueCategories',
              'Problem / Issue Categories',
              'Categories for field problem reports and safety/quality logs.',
              formData.issueCategories,
              undefined,
              (list) => setFormData((prev) => ({ ...prev, issueCategories: list, industryTemplate: 'custom' }))
            )}
          </div>

          <div className="bg-base-surface border border-base-border rounded-xl p-5 space-y-4">
            <div>
              <h2 className="font-condensed font-extrabold text-lg text-base-text uppercase tracking-wide">
                Domain Terminology Labels
              </h2>
              <p className="text-xs text-base-muted">
                Relabel core domain concepts across navigation links, forms, and headers.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="text-xs font-bold text-base-text block mb-1">GA Number Label</label>
                <input
                  type="text"
                  disabled={!hasAccess}
                  value={formData.terminology.gaNumberLabel}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      industryTemplate: 'custom',
                      terminology: { ...prev.terminology, gaNumberLabel: e.target.value },
                    }))
                  }
                  className="w-full bg-base-bg border border-base-border text-base-text px-3 py-2 rounded-lg text-sm font-semibold focus:outline-none focus:border-base-accent disabled:opacity-60"
                  placeholder="e.g. GA Number"
                />
                {validation.fieldErrors.gaNumberLabel ? (
                  <p className="text-[11px] text-red-400 mt-1">{validation.fieldErrors.gaNumberLabel}</p>
                ) : (
                  <p className="text-[11px] text-base-muted mt-1">Default: "GA Number"</p>
                )}
              </div>

              <div>
                <label className="text-xs font-bold text-base-text block mb-1">
                  Material Processing Label
                </label>
                <input
                  type="text"
                  disabled={!hasAccess}
                  value={formData.terminology.materialProcessingLabel}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      industryTemplate: 'custom',
                      terminology: { ...prev.terminology, materialProcessingLabel: e.target.value },
                    }))
                  }
                  className="w-full bg-base-bg border border-base-border text-base-text px-3 py-2 rounded-lg text-sm font-semibold focus:outline-none focus:border-base-accent disabled:opacity-60"
                  placeholder="e.g. Material Processing"
                />
                {validation.fieldErrors.materialProcessingLabel ? (
                  <p className="text-[11px] text-red-400 mt-1">
                    {validation.fieldErrors.materialProcessingLabel}
                  </p>
                ) : (
                  <p className="text-[11px] text-base-muted mt-1">Default: "Material Processing"</p>
                )}
              </div>

              <div>
                <label className="text-xs font-bold text-base-text block mb-1">Consumable Label</label>
                <input
                  type="text"
                  disabled={!hasAccess}
                  value={formData.terminology.wireConsumableLabel}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      industryTemplate: 'custom',
                      terminology: { ...prev.terminology, wireConsumableLabel: e.target.value },
                    }))
                  }
                  className="w-full bg-base-bg border border-base-border text-base-text px-3 py-2 rounded-lg text-sm font-semibold focus:outline-none focus:border-base-accent disabled:opacity-60"
                  placeholder="e.g. Consumable"
                />
                {validation.fieldErrors.wireConsumableLabel ? (
                  <p className="text-[11px] text-red-400 mt-1">
                    {validation.fieldErrors.wireConsumableLabel}
                  </p>
                ) : (
                  <p className="text-[11px] text-base-muted mt-1">Default: "Consumable"</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* TAB 4: PERSONAL BROWSER APPEARANCE                           */}
      {/* ============================================================ */}
      {activeSection === 'appearance' && (
        <div className="space-y-5">
          {/* Theme Mode Selector */}
          <div className="bg-base-surface border border-base-border rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-condensed font-extrabold text-lg text-base-text uppercase tracking-wide">
                Interface Theme (This Browser)
              </h2>
              <p className="text-xs text-base-muted">
                Saved locally to your browser preferences; changes apply immediately without affecting other team members.
              </p>
            </div>
            <div className="inline-flex bg-base-surface2 border border-base-border p-1 rounded-xl shrink-0">
              {(['dark', 'light', 'system'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setTheme(mode)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold capitalize transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    theme === mode
                      ? 'bg-base-accent text-base-accent-fg shadow-xs'
                      : 'text-base-muted hover:text-base-text'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {/* View Density & High-Contrast Shop Floor Controls */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-base-surface border border-base-border rounded-xl p-5 flex items-center justify-between gap-4">
              <div>
                <h3 className="font-condensed font-extrabold text-base text-base-text uppercase tracking-wide flex items-center gap-2">
                  <Rows3 className="w-4 h-4 text-base-accent" />
                  <span>Workspace Density</span>
                </h3>
                <p className="text-xs text-base-muted mt-0.5">
                  Compact mode tightens data tables to display more rows per screen.
                </p>
              </div>
              <div className="inline-flex bg-base-surface2 border border-base-border p-1 rounded-xl shrink-0">
                {(['comfortable', 'compact'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setDensityMode(mode)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold capitalize transition-colors cursor-pointer ${
                      densityMode === mode
                        ? 'bg-base-accent text-base-accent-fg'
                        : 'text-base-muted hover:text-base-text'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div className="bg-base-surface border border-base-border rounded-xl p-5 flex items-center justify-between gap-4">
              <div>
                <h3 className="font-condensed font-extrabold text-base text-base-text uppercase tracking-wide flex items-center gap-2">
                  <Contrast className="w-4 h-4 text-base-accent" />
                  <span>High-Contrast Shop Floor</span>
                </h3>
                <p className="text-xs text-base-muted mt-0.5">
                  Boosts border weight and focus contrast for bright workshop environments.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={highContrast}
                onClick={() => setHighContrast(!highContrast)}
                className={`px-3.5 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                  highContrast
                    ? 'bg-base-accent text-base-accent-fg border-base-accent'
                    : 'bg-base-surface2 border-base-border text-base-muted hover:text-base-text'
                }`}
              >
                {highContrast ? 'Enabled' : 'Standard'}
              </button>
            </div>
          </div>

          {/* Workspace Wallpaper */}
          <div className="bg-base-surface border border-base-border rounded-xl p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-base-border/60 pb-3">
              <div>
                <h2 className="font-condensed font-extrabold text-lg text-base-text uppercase tracking-wide">
                  Workspace Wallpaper (This Browser)
                </h2>
                <p className="text-xs text-base-muted mt-0.5">
                  Optional ambient backdrop behind workspace panels. Images are automatically compressed for browser storage.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  ref={bgFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleBgFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isCompressingBg}
                  onClick={() => bgFileInputRef.current?.click()}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-base-surface2 hover:bg-base-accent/15 border border-base-border hover:border-base-accent/50 text-xs font-bold text-base-text hover:text-base-accent rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isCompressingBg ? 'Processing...' : 'Upload Image'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const ok = setBackgroundImage('/images/mining_truck_bg.svg');
                    if (ok) {
                      if (backgroundOpacity === 0) setBackgroundOpacity(20);
                      notify('Applied built-in haul truck backdrop.', 'success');
                    }
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-base-surface2 hover:bg-base-surface3 border border-base-border text-xs font-bold text-base-text rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Use Haul Truck Backdrop</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetBackground();
                    notify('Workspace wallpaper cleared.', 'success');
                  }}
                  className="flex items-center gap-1 px-3 py-1.5 bg-base-surface2 hover:bg-base-surface3 border border-base-border text-xs font-bold text-base-muted hover:text-base-text rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
              {/* Accurate Visual Preview */}
              <div className="md:col-span-1 relative h-36 rounded-xl overflow-hidden border border-base-border bg-base-bg">
                {backgroundImage ? (
                  <>
                    <img
                      src={backgroundImage}
                      alt="Active workspace wallpaper preview"
                      className="w-full h-full object-cover"
                      style={{ opacity: Math.max(0.15, backgroundOpacity / 100) }}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-transparent flex flex-col justify-end p-2.5">
                      <span className="text-xs font-condensed font-bold text-white uppercase tracking-wider">
                        {isPlainWorkspace ? 'Hidden (0% opacity)' : 'Active Wallpaper'}
                      </span>
                      <span className="text-[11px] text-white/75 font-mono tabular-nums">
                        Opacity: {backgroundOpacity}%
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-center p-4 space-y-1.5 text-base-muted">
                    <ImageIcon className="w-6 h-6 opacity-50" />
                    <span className="text-xs font-semibold text-base-text">Plain Workspace</span>
                    <span className="text-[11px]">No wallpaper active</span>
                  </div>
                )}
              </div>

              {/* Opacity Control */}
              <div className="md:col-span-2 space-y-3 bg-base-surface2/60 p-4 rounded-xl border border-base-border/60">
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-bold text-base-text flex items-center gap-1.5">
                      <Eye className="w-4 h-4 text-base-accent" />
                      Workspace Opacity
                    </span>
                    <span className="font-mono font-bold text-sm text-base-accent bg-base-surface px-2 py-0.5 rounded border border-base-border tabular-nums">
                      {backgroundOpacity}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="60"
                    step="2"
                    disabled={!backgroundImage}
                    value={backgroundOpacity}
                    onChange={(e) => setBackgroundOpacity(Number(e.target.value))}
                    className="w-full accent-base-accent cursor-pointer h-2 bg-base-surface rounded-lg disabled:opacity-40"
                  />
                  <div className="flex justify-between text-[11px] text-base-muted font-mono mt-1 tabular-nums">
                    <span>0% (Off)</span>
                    <span className="text-base-accent font-semibold">15% - 24% (Recommended)</span>
                    <span>40%</span>
                    <span>60%</span>
                  </div>
                </div>
                <p className="text-[11px] text-base-muted leading-relaxed">
                  Keep opacity at 24% or lower so tables, forms, and text keep high contrast across light and dark themes.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Sticky Bottom Save Bar when unsaved changes exist */}
      {hasAccess && isDirty && activeSection !== 'appearance' && (
        <div className="fixed bottom-20 md:bottom-5 left-4 right-4 md:left-auto md:right-8 z-40 max-w-xl ml-auto bg-base-surface border border-base-accent/50 rounded-xl px-4 py-2.5 shadow-xl flex items-center justify-between gap-4">
          <div className="text-xs min-w-0">
            <span className="font-bold text-base-text block truncate">Unsaved organization changes</span>
            <span className="text-[11px] text-base-muted">
              {validation.valid ? 'Ready to sync across all users.' : `${validation.errors.length} validation issue(s) to fix.`}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDiscard}
              disabled={isSaving}
              className="px-3 py-1.5 bg-base-surface2 hover:bg-base-surface3 border border-base-border text-base-text text-xs font-bold rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              Discard
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || !validation.valid}
              className="flex items-center gap-1.5 px-4 py-1.5 bg-base-accent hover:bg-base-accent2 text-base-accent-fg text-xs font-bold rounded-lg cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Template Confirmation Modal */}
      {templateConfirm && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-base-surface border border-base-border rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex items-center gap-3 text-amber-500">
              <AlertCircle className="w-6 h-6 shrink-0" />
              <h3 className="font-condensed font-extrabold text-lg text-base-text uppercase tracking-wider">
                Apply Template Defaults?
              </h3>
            </div>
            <p className="text-xs text-base-muted leading-relaxed">
              This will replace your current processing stages, trade lists, inspection types, categories, and terminology with the{' '}
              <strong className="text-base-text uppercase">{templateConfirm}</strong> template defaults. Your company profile remains unchanged. Continue?
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setTemplateConfirm(null)}
                className="px-4 py-2 bg-base-surface2 hover:bg-base-surface3 text-base-text text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => confirmApplyTemplate(templateConfirm)}
                className="px-4 py-2 bg-base-accent text-white text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                Yes, Apply Defaults
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-Use Deletion Confirmation Modal */}
      {pendingDeleteConfirm && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-base-surface border border-base-border rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex items-center gap-3 text-amber-500">
              <AlertCircle className="w-6 h-6 shrink-0" />
              <h3 className="font-condensed font-extrabold text-lg text-base-text uppercase tracking-wider">
                {pendingDeleteConfirm.title}
              </h3>
            </div>
            <p className="text-xs text-base-muted leading-relaxed">{pendingDeleteConfirm.message}</p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteConfirm(null)}
                className="px-4 py-2 bg-base-surface2 hover:bg-base-surface3 text-base-text text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  pendingDeleteConfirm.onConfirm();
                  setPendingDeleteConfirm(null);
                }}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 text-white text-xs font-bold rounded-xl transition-colors cursor-pointer"
              >
                Remove Anyway
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

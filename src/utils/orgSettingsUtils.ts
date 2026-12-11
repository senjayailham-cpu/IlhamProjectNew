import { Employee, OrgSettings, Project } from '../types';

export interface OrgSettingsValidationResult {
  valid: boolean;
  errors: string[];
  stageErrors: Record<number, string>;
  tradeErrors: Record<number, string>;
  fieldErrors: Record<string, string>;
}

const CSS_VAR_HEX_MAP: Record<string, string> = {
  'var(--green)': '#22c55e',
  'var(--accent)': '#e8a020',
  'var(--blue)': '#3b82f6',
  'var(--red)': '#ef4444',
  'var(--amber)': '#f59e0b',
  'var(--muted)': '#64748b',
};

export function resolveColorHex(color?: string, fallback = '#3b82f6'): string {
  const raw = (color || '').trim();
  if (!raw) return fallback;
  const lower = raw.toLowerCase();
  if (CSS_VAR_HEX_MAP[lower]) {
    return CSS_VAR_HEX_MAP[lower];
  }
  if (/^#[0-9a-f]{6}$/i.test(raw)) {
    return raw.toLowerCase();
  }
  if (/^#[0-9a-f]{3}$/i.test(raw)) {
    const r = raw[1];
    const g = raw[2];
    const b = raw[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function slugifySettingKey(input: string, fallbackPrefix = 'item'): string {
  const clean = (input || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || fallbackPrefix;
}

export function generateUniqueSettingKey(existingKeys: string[], prefix: string): string {
  const used = new Set(existingKeys.map((k) => (k || '').trim().toLowerCase()));
  let idx = 1;
  while (used.has(`${prefix}_${idx}`)) {
    idx += 1;
  }
  return `${prefix}_${idx}`;
}

export function validateOrgSettings(settings: OrgSettings): OrgSettingsValidationResult {
  const errors: string[] = [];
  const stageErrors: Record<number, string> = {};
  const tradeErrors: Record<number, string> = {};
  const fieldErrors: Record<string, string> = {};

  if (settings.companyName !== undefined && !settings.companyName.trim()) {
    fieldErrors.companyName = 'Company name cannot be empty.';
    errors.push('Company name cannot be empty.');
  }

  if (settings.defaultShiftHours !== undefined) {
    const h = Number(settings.defaultShiftHours);
    if (isNaN(h) || h < 1 || h > 24) {
      fieldErrors.defaultShiftHours = 'Standard shift hours must be between 1 and 24.';
      errors.push('Standard shift hours must be between 1 and 24.');
    }
  }

  // Processing stages
  if (!settings.processingStages || settings.processingStages.length === 0) {
    fieldErrors.processingStages = 'At least 1 processing stage is required.';
    errors.push('At least 1 processing stage is required.');
  } else {
    const seenKeys = new Map<string, number>();
    const seenLabels = new Map<string, number>();
    settings.processingStages.forEach((stage, idx) => {
      const k = (stage.key || '').trim().toLowerCase();
      const l = (stage.label || '').trim().toLowerCase();
      if (!k) {
        stageErrors[idx] = 'Stage key is required.';
        errors.push(`Stage #${idx + 1}: Stage key is required.`);
        return;
      }
      if (!/^[a-z0-9_-]+$/.test(k)) {
        stageErrors[idx] = 'Key may only contain lowercase letters, numbers, underscores, or hyphens.';
        errors.push(`Stage #${idx + 1}: Invalid key "${stage.key}".`);
        return;
      }
      if (!l) {
        stageErrors[idx] = 'Display label is required.';
        errors.push(`Stage #${idx + 1}: Display label is required.`);
        return;
      }
      if (seenKeys.has(k)) {
        stageErrors[idx] = `Duplicate stage key "${k}".`;
        errors.push(`Stage #${idx + 1}: Duplicate stage key "${k}".`);
        return;
      }
      if (seenLabels.has(l)) {
        stageErrors[idx] = `Duplicate stage label "${stage.label.trim()}".`;
        errors.push(`Stage #${idx + 1}: Duplicate stage label "${stage.label.trim()}".`);
        return;
      }
      seenKeys.set(k, idx);
      seenLabels.set(l, idx);
    });
  }

  // Trade positions
  if (!settings.tradePositions || settings.tradePositions.length === 0) {
    fieldErrors.tradePositions = 'At least 1 trade/position role is required.';
    errors.push('At least 1 trade/position role is required.');
  } else {
    const seenKeys = new Map<string, number>();
    const seenLabels = new Map<string, number>();
    settings.tradePositions.forEach((trade, idx) => {
      const k = (trade.key || '').trim().toLowerCase();
      const l = (trade.label || '').trim().toLowerCase();
      if (!k) {
        tradeErrors[idx] = 'Role key is required.';
        errors.push(`Trade Role #${idx + 1}: Role key is required.`);
        return;
      }
      if (!/^[a-z0-9_-]+$/.test(k)) {
        tradeErrors[idx] = 'Key may only contain lowercase letters, numbers, underscores, or hyphens.';
        errors.push(`Trade Role #${idx + 1}: Invalid key "${trade.key}".`);
        return;
      }
      if (!l) {
        tradeErrors[idx] = 'Display label is required.';
        errors.push(`Trade Role #${idx + 1}: Display label is required.`);
        return;
      }
      if (seenKeys.has(k)) {
        tradeErrors[idx] = `Duplicate role key "${k}".`;
        errors.push(`Trade Role #${idx + 1}: Duplicate role key "${k}".`);
        return;
      }
      if (seenLabels.has(l)) {
        tradeErrors[idx] = `Duplicate role label "${trade.label.trim()}".`;
        errors.push(`Trade Role #${idx + 1}: Duplicate role label "${trade.label.trim()}".`);
        return;
      }
      seenKeys.set(k, idx);
      seenLabels.set(l, idx);
    });
  }

  // Catalog string lists
  const listChecks: Array<{ key: keyof Pick<OrgSettings, 'inspectionTypes' | 'projectCategories' | 'projectLocations' | 'issueCategories'>; title: string }> = [
    { key: 'inspectionTypes', title: 'Inspection & Quality Types' },
    { key: 'projectCategories', title: 'Project Categories' },
    { key: 'projectLocations', title: 'Project Locations' },
    { key: 'issueCategories', title: 'Problem / Issue Categories' },
  ];

  listChecks.forEach(({ key, title }) => {
    const list = settings[key] || [];
    const seen = new Set<string>();
    list.forEach((raw, idx) => {
      const val = (raw || '').trim();
      if (!val) {
        const msg = `${title} item #${idx + 1} cannot be empty.`;
        fieldErrors[key] = msg;
        errors.push(msg);
      } else if (seen.has(val.toLowerCase())) {
        const msg = `${title} contains duplicate entry "${val}".`;
        fieldErrors[key] = msg;
        errors.push(msg);
      } else {
        seen.add(val.toLowerCase());
      }
    });
  });

  // Terminology labels
  if (!settings.terminology?.gaNumberLabel?.trim()) {
    fieldErrors.gaNumberLabel = 'GA Number label cannot be empty.';
    errors.push('GA Number label cannot be empty.');
  }
  if (!settings.terminology?.materialProcessingLabel?.trim()) {
    fieldErrors.materialProcessingLabel = 'Material Processing label cannot be empty.';
    errors.push('Material Processing label cannot be empty.');
  }
  if (!settings.terminology?.wireConsumableLabel?.trim()) {
    fieldErrors.wireConsumableLabel = 'Consumable label cannot be empty.';
    errors.push('Consumable label cannot be empty.');
  }

  return {
    valid: errors.length === 0,
    errors,
    stageErrors,
    tradeErrors,
    fieldErrors,
  };
}

export function findOrgSettingUsageCount(
  type: 'stage' | 'trade' | 'category' | 'location',
  keyOrLabel: string,
  projects: Project[] = [],
  employees: Employee[] = []
): number {
  const target = (keyOrLabel || '').trim().toLowerCase();
  if (!target) return 0;

  if (type === 'stage') {
    let count = 0;
    projects.forEach((p) => {
      (p.materialProcessing || []).forEach((mp) => {
        if (mp.activeStages?.some((s) => s.toLowerCase() === target)) {
          count += 1;
        }
      });
    });
    return count;
  }

  if (type === 'trade') {
    return employees.filter((e) => (e.position || '').trim().toLowerCase() === target).length;
  }

  if (type === 'category') {
    return projects.filter((p) => (p.category || '').trim().toLowerCase() === target).length;
  }

  if (type === 'location') {
    return projects.filter((p) => (p.location || '').trim().toLowerCase() === target).length;
  }

  return 0;
}

export function normalizeOrgSettingsForCompare(s: OrgSettings) {
  return {
    industryTemplate: s.industryTemplate,
    companyName: (s.companyName || '').trim(),
    companyShortCode: (s.companyShortCode || '').trim(),
    workOrderPrefix: (s.workOrderPrefix || '').trim(),
    defaultShiftHours: s.defaultShiftHours ?? 8,
    accentPreset: s.accentPreset || 'amber',
    processingStages: (s.processingStages || []).map((st) => ({
      key: (st.key || '').trim(),
      label: (st.label || '').trim(),
      color: (st.color || '').trim(),
      order: st.order,
    })),
    tradePositions: (s.tradePositions || []).map((tr) => ({
      key: (tr.key || '').trim(),
      label: (tr.label || '').trim(),
      color: (tr.color || '').trim(),
    })),
    inspectionTypes: (s.inspectionTypes || []).map((v) => v.trim()),
    projectCategories: (s.projectCategories || []).map((v) => v.trim()),
    projectLocations: (s.projectLocations || []).map((v) => v.trim()),
    issueCategories: (s.issueCategories || []).map((v) => v.trim()),
    terminology: {
      gaNumberLabel: (s.terminology?.gaNumberLabel || '').trim(),
      materialProcessingLabel: (s.terminology?.materialProcessingLabel || '').trim(),
      wireConsumableLabel: (s.terminology?.wireConsumableLabel || '').trim(),
    },
  };
}

export function areOrgSettingsEqual(a: OrgSettings, b: OrgSettings): boolean {
  return (
    JSON.stringify(normalizeOrgSettingsForCompare(a)) ===
    JSON.stringify(normalizeOrgSettingsForCompare(b))
  );
}

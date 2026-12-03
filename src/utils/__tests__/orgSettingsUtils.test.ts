import { describe, expect, it } from 'vitest';
import {
  areOrgSettingsEqual,
  findOrgSettingUsageCount,
  generateUniqueSettingKey,
  resolveColorHex,
  validateOrgSettings,
} from '../orgSettingsUtils';
import { Employee, INDUSTRY_TEMPLATES, OrgSettings, Project } from '../../types';

function makeBaseSettings(): OrgSettings {
  return {
    id: 'orgSettings',
    ...INDUSTRY_TEMPLATES.fabrication,
    companyName: 'EPC Control System',
    companyShortCode: 'EPC',
    workOrderPrefix: 'WO',
    defaultShiftHours: 8,
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

describe('orgSettingsUtils', () => {
  it('resolves CSS variables and shorthand hex values into valid 6-char hex', () => {
    expect(resolveColorHex('var(--green)')).toBe('#22c55e');
    expect(resolveColorHex('var(--accent)')).toBe('#e8a020');
    expect(resolveColorHex('#abc')).toBe('#aabbcc');
    expect(resolveColorHex('#123456')).toBe('#123456');
    expect(resolveColorHex('invalid', '#64748b')).toBe('#64748b');
  });

  it('generates collision-free unique keys even when middle items were deleted', () => {
    expect(generateUniqueSettingKey(['stage_1', 'stage_3'], 'stage')).toBe('stage_2');
    expect(generateUniqueSettingKey(['stage_1', 'stage_2', 'stage_3'], 'stage')).toBe('stage_4');
  });

  it('validates duplicate stage keys, empty labels, and shift hour bounds', () => {
    const base = makeBaseSettings();
    expect(validateOrgSettings(base).valid).toBe(true);

    const invalid: OrgSettings = {
      ...base,
      defaultShiftHours: 30,
      processingStages: [
        { key: 'cnc', label: 'CNC', color: '#f00', order: 1 },
        { key: 'cnc', label: 'Duplicate', color: '#0f0', order: 2 },
      ],
      inspectionTypes: ['NDT', 'ndt'],
    };

    const res = validateOrgSettings(invalid);
    expect(res.valid).toBe(false);
    expect(res.fieldErrors.defaultShiftHours).toBeTruthy();
    expect(res.stageErrors[1]).toContain('Duplicate');
    expect(res.fieldErrors.inspectionTypes).toContain('duplicate');
  });

  it('detects active usage references in projects and employees', () => {
    const projects = [
      {
        id: 'p1',
        name: 'Tray A',
        category: 'Tray',
        location: 'Workshop 1',
        materialProcessing: [
          {
            id: 'mp1',
            activeStages: ['nesting', 'cnc'],
          },
        ],
      } as unknown as Project,
    ];
    const employees = [
      { id: 'e1', name: 'Budi', position: 'Welder' } as unknown as Employee,
    ];

    expect(findOrgSettingUsageCount('stage', 'cnc', projects, employees)).toBe(1);
    expect(findOrgSettingUsageCount('trade', 'Welder', projects, employees)).toBe(1);
    expect(findOrgSettingUsageCount('category', 'Tray', projects, employees)).toBe(1);
    expect(findOrgSettingUsageCount('location', 'Workshop 2', projects, employees)).toBe(0);
  });

  it('ignores updatedAt timestamp differences in areOrgSettingsEqual', () => {
    const a = makeBaseSettings();
    const b = { ...makeBaseSettings(), updatedAt: '2026-12-02T12:00:00.000Z' };
    expect(areOrgSettingsEqual(a, b)).toBe(true);

    const c = { ...b, companyName: 'Updated Corp' };
    expect(areOrgSettingsEqual(a, c)).toBe(false);
  });
});

import { OrgSettings } from '../types';

export function getCompanyDisplayName(orgSettings?: Partial<OrgSettings> | null): string {
  const name = orgSettings?.companyName?.trim();
  return name && name.length > 0 ? name : 'EPC Control System';
}

export function getCompanyPdfHeader(orgSettings?: Partial<OrgSettings> | null): string {
  const name = orgSettings?.companyName?.trim();
  return (name && name.length > 0 ? name : 'EPC CONTROL SYSTEM').toUpperCase();
}

export function getCompanyShortCode(orgSettings?: Partial<OrgSettings> | null): string {
  const code = orgSettings?.companyShortCode?.trim();
  if (code && code.length > 0) return code.toUpperCase();
  const name = orgSettings?.companyName?.trim();
  if (name && name.length > 0) {
    const words = name.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return words.slice(0, 3).map(w => w[0]).join('').toUpperCase();
    }
    return name.slice(0, 4).toUpperCase();
  }
  return 'EPC';
}

export function getCompanyLocationsLabel(orgSettings?: Partial<OrgSettings> | null): string {
  const locs = (orgSettings?.projectLocations || [])
    .map(l => (typeof l === 'string' ? l.trim() : ''))
    .filter(Boolean);
  return locs.length > 0 ? locs.join(', ') : 'Main Fabrication Workshop';
}

export function getSafeFilePrefix(orgSettings?: Partial<OrgSettings> | null): string {
  const raw = orgSettings?.companyShortCode?.trim() || orgSettings?.companyName?.trim() || 'EPC';
  const cleaned = raw.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return cleaned || 'EPC';
}

import { describe, it, expect } from 'vitest';
import {
  getCompanyDisplayName,
  getCompanyPdfHeader,
  getCompanyShortCode,
  getCompanyLocationsLabel,
  getSafeFilePrefix,
} from '../orgBrandingUtils';

describe('orgBrandingUtils', () => {
  it('returns configured company name uppercase for PDF headers', () => {
    expect(getCompanyPdfHeader({ companyName: 'PT Marine Fab Batam' })).toBe('PT MARINE FAB BATAM');
    expect(getCompanyDisplayName({ companyName: '  PT Marine Fab Batam  ' })).toBe('PT Marine Fab Batam');
  });

  it('falls back cleanly when orgSettings is missing or empty', () => {
    expect(getCompanyPdfHeader(undefined)).toBe('EPC CONTROL SYSTEM');
    expect(getCompanyDisplayName({ companyName: '   ' })).toBe('EPC Control System');
    expect(getCompanyLocationsLabel(undefined)).toBe('Main Fabrication Workshop');
    expect(getSafeFilePrefix(undefined)).toBe('EPC');
  });

  it('derives short code and safe file prefix properly', () => {
    expect(getCompanyShortCode({ companyShortCode: 'mfb' })).toBe('MFB');
    expect(getCompanyShortCode({ companyName: 'PT Austin Batam' })).toBe('PAB');
    expect(getCompanyShortCode({ companyName: 'Fabrication' })).toBe('FABR');
    expect(getSafeFilePrefix({ companyShortCode: 'PT MFB #1' })).toBe('PT_MFB_1');
  });

  it('formats configured project locations cleanly', () => {
    expect(
      getCompanyLocationsLabel({ projectLocations: ['Workshop 1', ' ', 'Jetty Yard'] })
    ).toBe('Workshop 1, Jetty Yard');
  });
});

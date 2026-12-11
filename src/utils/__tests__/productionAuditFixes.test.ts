import { describe, expect, it } from 'vitest';
import {
  csvSafeCell,
  getLocalDateStr,
  getLocalMonthStr,
  isAustinEmailDomain,
} from '../pureHelpers';
import { addDaysToDateStr, esc } from '../projectUtils';
import { escapeCsvCell } from '../warehouseUtils';

describe('Production audit security & timezone utilities', () => {
  describe('csvSafeCell & escapeCsvCell', () => {
    it('neutralizes formula-triggering cells while preserving quotes and commas', () => {
      expect(csvSafeCell('=1+1')).toBe("'=1+1");
      expect(csvSafeCell('+1+1')).toBe("'+1+1");
      expect(csvSafeCell('@SUM(1,2)')).toBe('"\'@SUM(1,2)"');
      expect(csvSafeCell('-cmd|calc')).toBe("'-cmd|calc");
      expect(csvSafeCell('\t=2+2')).toBe("'\t=2+2");
      expect(csvSafeCell('\r=2+2')).toBe('"\'\r=2+2"');
      expect(escapeCsvCell('=HYPERLINK("http://evil.example","Click")')).toBe(
        '"\'=HYPERLINK(""http://evil.example"",""Click"")"'
      );
    });

    it('preserves negative numeric values without formula prefixing', () => {
      expect(csvSafeCell(-86)).toBe('-86');
      expect(csvSafeCell('-2.8')).toBe('-2.8');
      expect(escapeCsvCell(-42.5)).toBe('"-42.5"');
      expect(escapeCsvCell('He said "OK"')).toBe('"He said ""OK"""');
    });
  });

  describe('esc HTML escaper', () => {
    it('escapes HTML special characters including single quotes', () => {
      expect(esc(`<img src=x onerror='alert("1")'>&`)).toBe(
        '&lt;img src=x onerror=&#39;alert(&quot;1&quot;)&#39;&gt;&amp;'
      );
      expect(esc(undefined)).toBe('');
    });
  });

  describe('isAustinEmailDomain', () => {
    it('accepts official austinbatam.xyz domain and direct subdomains', () => {
      expect(isAustinEmailDomain('admin@austinbatam.xyz')).toBe(true);
      expect(isAustinEmailDomain('rizki@default.austinbatam.xyz')).toBe(true);
      expect(isAustinEmailDomain('  Rizki@Sub.AustinBatam.XYZ  ')).toBe(true);
    });

    it('rejects lookalike domains, nested spoofs, and invalid formats', () => {
      expect(isAustinEmailDomain('attacker@austinbatam.xyz.evil.com')).toBe(false);
      expect(isAustinEmailDomain('attacker@fakaustinbatam.xyz')).toBe(false);
      expect(isAustinEmailDomain('user@gmail.com')).toBe(false);
      expect(isAustinEmailDomain('noatsign')).toBe(false);
      expect(isAustinEmailDomain('')).toBe(false);
      expect(isAustinEmailDomain(null)).toBe(false);
    });
  });

  describe('Local date helpers & schedule day arithmetic', () => {
    it('formats local dates and months using calendar components', () => {
      const sample = new Date(2026, 2, 5, 23, 55, 0); // March 5, 2026 local late night
      expect(getLocalDateStr(sample)).toBe('2026-03-05');
      expect(getLocalMonthStr(sample)).toBe('2026-03');
    });

    it('adds and subtracts days cleanly across month boundaries', () => {
      expect(addDaysToDateStr('2026-01-31', 1)).toBe('2026-02-01');
      expect(addDaysToDateStr('2026-03-01', -1)).toBe('2026-02-28');
      expect(addDaysToDateStr('', 5)).toBe('');
      expect(addDaysToDateStr('invalid-date', 5)).toBe('');
    });
  });
});

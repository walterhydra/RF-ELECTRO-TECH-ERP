import { BadRequestException } from '@nestjs/common';
import {
  assertCategoryMatches,
  CATEGORY_MISMATCH_MESSAGE,
  detectCategoryFromFlowName,
  detectCategoryFromPartCode,
  resolveEffectiveJobCategory,
  resolveRequestCategory,
} from './job-category.util';

describe('Job Category (D / S / M) Validation Matrix', () => {
  it('detects category from R.F.E. Part Code prefix', () => {
    expect(detectCategoryFromPartCode('D3625')).toBe('D');
    expect(detectCategoryFromPartCode('s1002')).toBe('S');
    expect(detectCategoryFromPartCode(' M4401 ')).toBe('M');
    expect(detectCategoryFromPartCode('X999')).toBeNull();
    expect(detectCategoryFromPartCode('')).toBeNull();
  });

  it('detects category from Process Flow name', () => {
    expect(detectCategoryFromFlowName('PF-01')).toBe('D');
    expect(detectCategoryFromFlowName('SF-01')).toBe('S');
    expect(detectCategoryFromFlowName('SF-02')).toBe('S');
    expect(detectCategoryFromFlowName('MF-01')).toBe('M');
  });

  it('treats legacy job cards without explicit category/prefix as D Number', () => {
    expect(resolveEffectiveJobCategory({})).toBe('D');
    expect(resolveEffectiveJobCategory({ category: null, rfePartCode: '' })).toBe('D');
  });

  it('enforces strict D / S / M Category Validation Matrix with exact mismatch message', () => {
    const dCard = { category: 'D', rfePartCode: 'D3625' };
    const sCard = { category: 'S', rfePartCode: 'S1001' };
    const mCard = { category: 'M', rfePartCode: 'M2001' };

    // Allowed combinations
    expect(assertCategoryMatches('D', dCard)).toBe('D');
    expect(assertCategoryMatches('S', sCard)).toBe('S');
    expect(assertCategoryMatches('M', mCard)).toBe('M');

    // Rejected combinations
    const mismatches: Array<[string, { category: string; rfePartCode: string }]> = [
      ['D', sCard],
      ['D', mCard],
      ['S', dCard],
      ['S', mCard],
      ['M', dCard],
      ['M', sCard],
    ];

    for (const [flowCategory, card] of mismatches) {
      expect(() => assertCategoryMatches(flowCategory, card)).toThrow(BadRequestException);
      try {
        assertCategoryMatches(flowCategory, card);
      } catch (err: any) {
        const res = err.getResponse();
        expect(res.message).toBe(CATEGORY_MISMATCH_MESSAGE);
      }
    }
  });

  it('resolves request category from query first and X-Active-Category header second', () => {
    expect(resolveRequestCategory('S', { headers: { 'x-active-category': 'D' } })).toBe('S');
    expect(resolveRequestCategory(undefined, { headers: { 'x-active-category': 'M' } })).toBe('M');
    expect(resolveRequestCategory('ALL', { headers: { 'x-active-category': 'S' } })).toBe('S');
    expect(resolveRequestCategory(null, { headers: { 'X-Active-Category': ['D', 'M'] } })).toBe('D');
    expect(resolveRequestCategory(undefined, { headers: { 'x-active-category': 'INVALID' } })).toBeNull();
    expect(resolveRequestCategory(undefined, undefined)).toBeNull();
  });
});

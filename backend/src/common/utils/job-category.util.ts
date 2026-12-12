import { BadRequestException } from '@nestjs/common';

export type JobCategory = 'D' | 'S' | 'M';

export const JOB_CATEGORIES: JobCategory[] = ['D', 'S', 'M'];

export const CATEGORY_MISMATCH_MESSAGE =
  'Job Card Category Mismatch! This job card does not belong to the selected process flow. Please select the correct job card category.';

export const CATEGORY_FLOW_DEFINITIONS: Record<
  JobCategory,
  Array<{ name: string; label: string; stageNames: string[] }>
> = {
  D: [
    {
      name: 'PF-01',
      label: 'PF-01 (D Number Standard 20-Stage Flow)',
      stageNames: [
        '1. SHEARING',
        '2. DRILLING',
        '3. DRL-QC',
        '4. DML',
        '5. PIT',
        '6. PIT-QC',
        '7. PLATING',
        '8. ETCHING',
        '9. PREMASK-QC/AOI',
        '10. PISM',
        '11. PISM-QC',
        '12. LEGEND PRINT',
        '13. HASL',
        '14. HASL-QC',
        '15. ROUTING',
        '16. VG',
        '17. BBT',
        '18. FQC (AI)',
        '19. PDI-AQL',
        '20. PACKING',
      ],
    },
  ],
  S: [
    {
      name: 'SF-01',
      label: 'SF-01 (S Number Process Flow 1 - Standard SS)',
      stageNames: [
        '1. SHEARING',
        '2. DRILLING',
        '3. DRL-QC',
        '5. PIT',
        '6. PIT-QC',
        '8. ETCHING',
        '9. PREMASK-QC/AOI',
        '10. PISM',
        '11. PISM-QC',
        '12. LEGEND PRINT',
        '13. HASL',
        '14. HASL-QC',
        '15. ROUTING',
        '16. VG',
        '17. BBT',
        '18. FQC (AI)',
        '19. PDI-AQL',
        '20. PACKING',
      ],
    },
    {
      name: 'SF-02',
      label: 'SF-02 (S Number Process Flow 2 - Express SS)',
      stageNames: [
        '1. SHEARING',
        '5. PIT',
        '8. ETCHING',
        '9. PREMASK-QC/AOI',
        '10. PISM',
        '11. PISM-QC',
        '12. LEGEND PRINT',
        '13. HASL',
        '14. HASL-QC',
        '15. ROUTING',
        '16. VG',
        '18. FQC (AI)',
        '19. PDI-AQL',
        '20. PACKING',
      ],
    },
  ],
  M: [
    {
      name: 'MF-01',
      label: 'MF-01 (M Number Process Flow)',
      stageNames: [
        '1. SHEARING',
        '2. DRILLING',
        '3. DRL-QC',
        '4. DML',
        '5. PIT',
        '6. PIT-QC',
        '7. PLATING',
        '8. ETCHING',
        '9. PREMASK-QC/AOI',
        '10. PISM',
        '11. PISM-QC',
        '12. LEGEND PRINT',
        '13. HASL',
        '14. HASL-QC',
        '15. ROUTING',
        '16. VG',
        '17. BBT',
        '18. FQC (AI)',
        '19. PDI-AQL',
        '20. PACKING',
      ],
    },
  ],
};

export function normalizeCategory(value?: string | null): JobCategory | null {
  if (!value) return null;
  const trimmed = String(value).trim().toUpperCase();
  if (trimmed === 'D' || trimmed.startsWith('D ') || trimmed === 'D_NUMBER' || trimmed === 'D-NUMBER') {
    return 'D';
  }
  if (trimmed === 'S' || trimmed.startsWith('S ') || trimmed === 'S_NUMBER' || trimmed === 'S-NUMBER') {
    return 'S';
  }
  if (trimmed === 'M' || trimmed.startsWith('M ') || trimmed === 'M_NUMBER' || trimmed === 'M-NUMBER') {
    return 'M';
  }
  return null;
}

export function detectCategoryFromPartCode(rfePartCode?: string | null): JobCategory | null {
  const code = String(rfePartCode || '').trim().toUpperCase();
  if (!code) return null;
  const firstChar = code.charAt(0);
  if (firstChar === 'D' || firstChar === 'S' || firstChar === 'M') {
    return firstChar;
  }
  return null;
}

export function detectCategoryFromFlowName(flowName?: string | null): JobCategory | null {
  const upper = String(flowName || '').trim().toUpperCase();
  if (!upper) return null;
  if (upper.startsWith('SF-') || upper.startsWith('S-') || upper.startsWith('S ')) return 'S';
  if (upper.startsWith('MF-') || upper.startsWith('M-') || upper.startsWith('M ')) return 'M';
  if (upper.startsWith('PF-') || upper.startsWith('DF-') || upper.startsWith('D-') || upper.startsWith('D ')) return 'D';
  return null;
}

export function resolveEffectiveJobCategory(card?: {
  category?: string | null;
  rfePartCode?: string | null;
  product?: { specCardNo?: string | null } | null;
  processFlowMaster?: { category?: string | null; name?: string | null } | null;
}): JobCategory {
  return (
    detectCategoryFromPartCode(card?.rfePartCode || card?.product?.specCardNo) ||
    normalizeCategory(card?.category) ||
    normalizeCategory(card?.processFlowMaster?.category) ||
    detectCategoryFromFlowName(card?.processFlowMaster?.name) ||
    'D'
  );
}

export function assertCategoryMatches(
  expectedCategoryInput: string | null | undefined,
  card: {
    category?: string | null;
    rfePartCode?: string | null;
    product?: { specCardNo?: string | null } | null;
    processFlowMaster?: { category?: string | null; name?: string | null } | null;
  },
): JobCategory {
  const actual = resolveEffectiveJobCategory(card);
  const expected = normalizeCategory(expectedCategoryInput);
  if (expected && expected !== actual) {
    throw new BadRequestException({
      statusCode: 400,
      error: 'JOB_CARD_CATEGORY_MISMATCH',
      message: CATEGORY_MISMATCH_MESSAGE,
      expectedCategory: expected,
      actualCategory: actual,
    });
  }
  return actual;
}

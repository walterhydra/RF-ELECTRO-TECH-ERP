import { BadRequestException } from '@nestjs/common';

export type JobCategory = 'D' | 'S' | 'M';

export const JOB_CATEGORIES: JobCategory[] = ['D', 'S', 'M'];

export const CATEGORY_MISMATCH_MESSAGE =
  'Job Card Category Mismatch! This job card does not belong to the selected process flow. Please select the correct job card category.';

export const M_FLOW_EXTRA_STAGES: Array<{ name: string; code: string; order: number; description: string }> = [
  { name: 'IL SHEARING', code: 'IL-SHR', order: 21, description: 'Inner Layer Shearing' },
  { name: 'TOOLING HOLE DRILL', code: 'THD', order: 22, description: 'Inner Layer Tooling Hole Drill' },
  { name: 'IL PIT', code: 'IL-PIT', order: 23, description: 'Inner Layer Photo Image Transfer' },
  { name: 'IL ETCHING', code: 'IL-ETC', order: 24, description: 'Inner Layer Etching' },
  { name: 'IL AOI', code: 'IL-AOI', order: 25, description: 'Inner Layer Automated Optical Inspection' },
  { name: 'IL BROWN OXIDE', code: 'IL-BO', order: 26, description: 'Inner Layer Brown Oxide Treatment' },
  { name: 'MULTILAYER PRESS', code: 'ML-PRS', order: 27, description: 'Multilayer Lamination Press' },
  { name: 'DESMEAR', code: 'DSM', order: 28, description: 'Desmear & Hole Cleaning' },
  { name: 'PREMASK-QC', code: 'PM-QC-M', order: 29, description: 'Premask Quality Control (Multilayer)' },
  { name: 'V-CUT', code: 'VCUT', order: 30, description: 'V-Cut Scoring' },
  { name: 'DISPATCH', code: 'DSP', order: 31, description: 'Final Outbound Dispatch' },
];

export const S_FLOW_EXTRA_STAGES: Array<{ name: string; code: string; order: number; description: string }> = [
  { name: 'CIRCUIT PRINT', code: 'CIR-PRT', order: 32, description: 'Single Side Circuit Printing' },
  { name: 'CCD', code: 'CCD', order: 33, description: 'CCD Registration / Inspection (S1 MCPCB)' },
  { name: 'AVI / QC', code: 'AVI-QC', order: 34, description: 'Automated Visual Inspection / QC (S1 MCPCB)' },
  { name: 'MASKING PRINT', code: 'MSK-PRT', order: 35, description: 'Single Side Masking Print' },
  { name: 'TOOL / ROUTING', code: 'TL-RTE', order: 36, description: 'Tooling / CNC Routing (Single Side)' },
  { name: 'OSP / LACQUER', code: 'OSP-LAC', order: 37, description: 'OSP / Protective Lacquer Coating' },
  { name: 'CIRCUIT PRINT & ETCH', code: 'CIR-ETC', order: 38, description: 'Circuit Print & Etching (S2 FR-4 & CEM-I)' },
  { name: 'QC', code: 'S-QC', order: 39, description: 'Quality Control (S2 FR-4 & CEM-I)' },
];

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
      label: 'S1 - MCPCB (13 Stages)',
      stageNames: [
        '1. SHEARING',
        '2. CIRCUIT PRINT',
        '3. CCD',
        '4. AVI / QC',
        '5. MASKING PRINT',
        '6. LEGEND PRINT',
        '7. TOOL / ROUTING',
        '8. V-CUT',
        '9. OSP / LACQUER',
        '10. FQC (AI)',
        '11. PDI-AQL',
        '12. PACKING',
        '13. DISPATCH',
      ],
    },
    {
      name: 'SF-02',
      label: 'S2 - FR-4 & CEM-I (15 Stages)',
      stageNames: [
        '1. SHEARING',
        '2. DRILLING',
        '3. CIRCUIT PRINT',
        '4. CIRCUIT PRINT & ETCH',
        '5. QC',
        '6. MASKING PRINT',
        '7. LEGEND PRINT',
        '8. TOOL / ROUTING',
        '9. V-CUT',
        '10. BBT',
        '11. OSP / LACQUER',
        '12. FQC (AI)',
        '13. PDI-AQL',
        '14. PACKING',
        '15. DISPATCH',
      ],
    },
  ],
  M: [
    {
      name: 'MF-01',
      label: 'MF-01 / M1 (Multilayer PCB FR-4 - 28 Stages)',
      stageNames: [
        '1. IL SHEARING',
        '2. TOOLING HOLE DRILL',
        '3. IL PIT',
        '4. IL ETCHING',
        '5. IL AOI',
        '6. IL BROWN OXIDE',
        '7. MULTILAYER PRESS',
        '8. DRILLING',
        '9. DRL-QC',
        '10. DESMEAR',
        '11. DML',
        '12. PIT',
        '13. PIT-QC',
        '14. PLATING',
        '15. ETCHING',
        '16. PREMASK-QC',
        '17. PISM',
        '18. PISM-QC',
        '19. HASL',
        '20. HASL-QC',
        '21. LEGEND PRINT',
        '22. ROUTING',
        '23. V-CUT',
        '24. BBT',
        '25. FQC (AI)',
        '26. PDI-AQL',
        '27. PACKING',
        '28. DISPATCH',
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
  if (!code || code.startsWith('SPEC-')) return null;
  const firstChar = code.charAt(0);
  if (firstChar === 'D' || firstChar === 'S' || firstChar === 'M') {
    return firstChar;
  }
  return null;
}

export function detectCategoryFromFlowName(flowName?: string | null): JobCategory | null {
  const upper = String(flowName || '').trim().toUpperCase();
  if (!upper) return null;
  if (
    upper.startsWith('SF-') ||
    upper.startsWith('S1') ||
    upper.startsWith('S2') ||
    upper.startsWith('S-') ||
    upper.startsWith('S ')
  ) {
    return 'S';
  }
  if (upper.startsWith('MF-') || upper.startsWith('M1') || upper.startsWith('M2') || upper.startsWith('M-') || upper.startsWith('M ')) return 'M';
  if (upper.startsWith('PF-') || upper.startsWith('PF01') || upper.startsWith('DF-') || upper.startsWith('D1') || upper.startsWith('D-') || upper.startsWith('D ')) return 'D';
  return null;
}

export function normalizeSFlowName(flowName?: string | null): string {
  const raw = String(flowName || '').trim();
  const upper = raw.toUpperCase();
  if (!upper) return '';
  if (upper === 'S1' || upper.startsWith('S1 ') || upper.startsWith('S1-')) return 'SF-01';
  if (upper === 'S2' || upper.startsWith('S2 ') || upper.startsWith('S2-')) return 'SF-02';
  return raw;
}

export function getSFlowDefinition(flowName?: string | null): { name: string; label: string; stageNames: string[] } {
  const normalized = normalizeSFlowName(flowName).toUpperCase();
  if (normalized.startsWith('SF-02')) {
    return CATEGORY_FLOW_DEFINITIONS.S[1];
  }
  return CATEGORY_FLOW_DEFINITIONS.S[0];
}

export function doesFlowStepsMatchDefinition(
  steps: Array<{ stage?: { name?: string | null } | null }> | null | undefined,
  expectedStageNames: string[],
): boolean {
  if (!Array.isArray(steps) || steps.length !== expectedStageNames.length) return false;
  const clean = (val?: string | null) =>
    String(val || '')
      .toLowerCase()
      .replace(/^\d+[\.\s\-]+/, '')
      .replace(/[^a-z0-9]/g, '')
      .trim();
  for (let i = 0; i < expectedStageNames.length; i++) {
    if (clean(steps[i]?.stage?.name) !== clean(expectedStageNames[i])) {
      return false;
    }
  }
  return true;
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

export function resolveRequestCategory(
  queryCategory?: string | null,
  req?: { headers?: Record<string, string | string[] | undefined> } | null,
): JobCategory | null {
  const fromQuery = normalizeCategory(queryCategory);
  if (fromQuery) return fromQuery;

  const rawHeader =
    req?.headers?.['x-active-category'] ?? req?.headers?.['X-Active-Category'];
  const headerValue = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  return normalizeCategory(headerValue);
}

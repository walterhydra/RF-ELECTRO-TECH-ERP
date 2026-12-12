export type JobCategory = 'D' | 'S' | 'M';

export const CATEGORY_MISMATCH_ERROR =
  'Job Card Category Mismatch! This job card does not belong to the selected process flow. Please select the correct job card category.';

export interface CategoryMeta {
  code: JobCategory;
  label: string;
  shortLabel: string;
  flowTitle: string;
  dispatchTitle: string;
  partPrefix: JobCategory;
  defaultFlow: string;
  flows: Array<{ id: string; label: string; stages: string[] }>;
  badgeClass: string;
  activeTabClass: string;
}

export const PF01_DEFAULT_STAGES = [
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
];

export const SF01_DEFAULT_STAGES = [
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
];

export const SF02_DEFAULT_STAGES = [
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
];

export const MF01_DEFAULT_STAGES = [...PF01_DEFAULT_STAGES];

export const JOB_CATEGORY_META: Record<JobCategory, CategoryMeta> = {
  D: {
    code: 'D',
    label: 'D Number Job Card',
    shortLabel: 'D Number',
    flowTitle: 'D Number Process Flow',
    dispatchTitle: 'D Number Job Dispatch',
    partPrefix: 'D',
    defaultFlow: 'PF-01',
    flows: [
      {
        id: 'PF-01',
        label: 'PF-01 Standard Flow (20 Stages)',
        stages: PF01_DEFAULT_STAGES,
      },
    ],
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
    activeTabClass: 'bg-blue-600 text-white border-blue-600 shadow-sm',
  },
  S: {
    code: 'S',
    label: 'S Number Job Card',
    shortLabel: 'S Number',
    flowTitle: 'S Number Process Flow',
    dispatchTitle: 'S Number Job Dispatch',
    partPrefix: 'S',
    defaultFlow: 'SF-01',
    flows: [
      {
        id: 'SF-01',
        label: 'SF-01 (S Number Flow 1 - Standard SS, 18 Stages)',
        stages: SF01_DEFAULT_STAGES,
      },
      {
        id: 'SF-02',
        label: 'SF-02 (S Number Flow 2 - Express SS, 14 Stages)',
        stages: SF02_DEFAULT_STAGES,
      },
    ],
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    activeTabClass: 'bg-emerald-600 text-white border-emerald-600 shadow-sm',
  },
  M: {
    code: 'M',
    label: 'M Number Job Card',
    shortLabel: 'M Number',
    flowTitle: 'M Number Process Flow',
    dispatchTitle: 'M Number Job Dispatch',
    partPrefix: 'M',
    defaultFlow: 'MF-01',
    flows: [
      {
        id: 'MF-01',
        label: 'MF-01 (M Number Flow - 20 Stages)',
        stages: MF01_DEFAULT_STAGES,
      },
    ],
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
    activeTabClass: 'bg-purple-600 text-white border-purple-600 shadow-sm',
  },
};

export function normalizeJobCategory(val?: string | null): JobCategory | null {
  if (!val) return null;
  const upper = String(val).trim().toUpperCase();
  if (upper === 'D' || upper.startsWith('D ')) return 'D';
  if (upper === 'S' || upper.startsWith('S ')) return 'S';
  if (upper === 'M' || upper.startsWith('M ')) return 'M';
  return null;
}

export function detectCategoryFromPartCode(rfePartCode?: string | null): JobCategory | null {
  const trimmed = String(rfePartCode || '').trim().toUpperCase();
  if (!trimmed) return null;
  const ch = trimmed.charAt(0);
  if (ch === 'D' || ch === 'S' || ch === 'M') return ch;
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

export function getCardCategory(card?: {
  category?: string | null;
  rfePartCode?: string | null;
  product?: { specCardNo?: string | null } | null;
  jobFlowSelection?: string | null;
  processFlowMaster?: { category?: string | null; name?: string | null } | null;
} | null): JobCategory {
  if (!card) return 'D';
  return (
    detectCategoryFromPartCode(card.rfePartCode || card.product?.specCardNo) ||
    normalizeJobCategory(card.category) ||
    normalizeJobCategory(card.processFlowMaster?.category) ||
    detectCategoryFromFlowName(card.processFlowMaster?.name || card.jobFlowSelection) ||
    'D'
  );
}

export function isCategoryMatched(
  activeCategory: JobCategory,
  card?: {
    category?: string | null;
    rfePartCode?: string | null;
    product?: { specCardNo?: string | null } | null;
    jobFlowSelection?: string | null;
    processFlowMaster?: { category?: string | null; name?: string | null } | null;
  } | null,
): boolean {
  if (!card) return false;
  return getCardCategory(card) === activeCategory;
}

export function getFlowStagesForJob(card?: {
  category?: string | null;
  rfePartCode?: string | null;
  jobFlowSelection?: string | null;
  flowStages?: string[];
  processFlowMaster?: {
    name?: string | null;
    steps?: Array<{ stepOrder?: number; stage?: { name?: string | null } | null }>;
  } | null;
} | null): string[] {
  if (card?.flowStages && card.flowStages.length > 0) {
    return card.flowStages;
  }
  if (card?.processFlowMaster?.steps && card.processFlowMaster.steps.length > 0) {
    return [...card.processFlowMaster.steps]
      .sort((a, b) => (a.stepOrder || 0) - (b.stepOrder || 0))
      .map((s) => s.stage?.name || '')
      .filter(Boolean);
  }
  const flowName = (card?.processFlowMaster?.name || card?.jobFlowSelection || '').trim().toUpperCase();
  if (flowName.startsWith('SF-02')) return SF02_DEFAULT_STAGES;
  if (flowName.startsWith('SF-01')) return SF01_DEFAULT_STAGES;
  if (flowName.startsWith('MF-01')) return MF01_DEFAULT_STAGES;
  const cat = getCardCategory(card);
  return JOB_CATEGORY_META[cat].flows[0].stages;
}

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
];

export const SF02_DEFAULT_STAGES = [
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
];

export const MF01_DEFAULT_STAGES = [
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
];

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
        label: 'S1 - MCPCB (13 Stages)',
        stages: SF01_DEFAULT_STAGES,
      },
      {
        id: 'SF-02',
        label: 'S2 - FR-4 & CEM-I (15 Stages)',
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
        label: 'MF-01 / M1 (Multilayer PCB FR-4 - 28 Stages)',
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
  if (upper === 'D' || upper.startsWith('D ') || upper === 'D_NUMBER' || upper === 'D-NUMBER') return 'D';
  if (upper === 'S' || upper.startsWith('S ') || upper === 'S_NUMBER' || upper === 'S-NUMBER') return 'S';
  if (upper === 'M' || upper.startsWith('M ') || upper === 'M_NUMBER' || upper === 'M-NUMBER') return 'M';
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
  if (
    upper.startsWith('SF-') ||
    upper.startsWith('S1') ||
    upper.startsWith('S2') ||
    upper.startsWith('S-') ||
    upper.startsWith('S ')
  ) {
    return 'S';
  }
  if (upper.startsWith('MF-') || upper.startsWith('M-') || upper.startsWith('M ')) return 'M';
  if (upper.startsWith('PF-') || upper.startsWith('DF-') || upper.startsWith('D-') || upper.startsWith('D ')) return 'D';
  return null;
}

export function getFlowDisplayLabel(flowName?: string | null, stageCount?: number): string {
  const raw = String(flowName || '').trim();
  const upper = raw.toUpperCase();
  if (upper === 'SF-01' || upper.startsWith('SF-01') || upper === 'S1' || upper.startsWith('S1 ')) {
    return `S1 - MCPCB (${SF01_DEFAULT_STAGES.length} Stages)`;
  }
  if (upper === 'SF-02' || upper.startsWith('SF-02') || upper === 'S2' || upper.startsWith('S2 ')) {
    return `S2 - FR-4 & CEM-I (${SF02_DEFAULT_STAGES.length} Stages)`;
  }
  return stageCount ? `${raw} (${stageCount} Stages)` : raw;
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

export function resolveStageIndexInFlow(
  stages: string[],
  stageName?: string | null,
  fallbackIdx = 0,
): number {
  if (!Array.isArray(stages) || stages.length === 0) return Math.max(0, fallbackIdx);
  const raw = String(stageName || '').trim();
  if (!raw) return Math.min(Math.max(0, fallbackIdx), stages.length - 1);

  const lower = raw.toLowerCase();
  const exactIdx = stages.findIndex((s) => s.trim().toLowerCase() === lower);
  if (exactIdx >= 0) return exactIdx;

  const cleanSlug = (val: string) =>
    val
      .toLowerCase()
      .replace(/^\d+[\.\s\-]+/, '')
      .replace(/[^a-z0-9]/g, '')
      .trim();

  const targetSlug = cleanSlug(raw);
  if (targetSlug) {
    const slugIdx = stages.findIndex((s) => cleanSlug(s) === targetSlug);
    if (slugIdx >= 0) return slugIdx;
    // Handle M1 naming aliases for legacy DB stages
    if (targetSlug === 'vg') {
      const vcutIdx = stages.findIndex((s) => cleanSlug(s) === 'vcut');
      if (vcutIdx >= 0) return vcutIdx;
    }
    if (targetSlug === 'premaskqcaoi') {
      const pmIdx = stages.findIndex((s) => cleanSlug(s) === 'premaskqc');
      if (pmIdx >= 0) return pmIdx;
    }
  }

  // If current stage (e.g. legacy 4. DML) isn't in SF-01/SF-02, align to nearest preceding/matching step by numeric order
  const numMatch = raw.match(/^(\d+)\./);
  if (numMatch) {
    const targetNum = parseInt(numMatch[1], 10);
    let nearestIdx = 0;
    for (let i = 0; i < stages.length; i++) {
      const m = stages[i].match(/^(\d+)\./);
      const stepNum = m ? parseInt(m[1], 10) : i + 1;
      if (stepNum <= targetNum) nearestIdx = i;
    }
    return nearestIdx;
  }

  return Math.min(Math.max(0, fallbackIdx), stages.length - 1);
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
  const cat = getCardCategory(card);
  const flowName = (card?.processFlowMaster?.name || card?.jobFlowSelection || '').trim().toUpperCase();

  // For S Number cards, strictly enforce S1 (SF-01, 13-stage MCPCB) or S2 (SF-02, 15-stage FR-4 & CEM-I)
  if (cat === 'S') {
    if (flowName.startsWith('SF-02') || flowName.startsWith('S2')) {
      return SF02_DEFAULT_STAGES;
    }
    if (
      !flowName ||
      flowName.startsWith('SF-01') ||
      flowName.startsWith('S1') ||
      flowName.startsWith('PF-')
    ) {
      return SF01_DEFAULT_STAGES;
    }
    if (card?.flowStages && card.flowStages.length > 0 && card.flowStages.length < PF01_DEFAULT_STAGES.length) {
      return card.flowStages;
    }
    if (card?.processFlowMaster?.steps && card.processFlowMaster.steps.length > 0) {
      const mapped = [...card.processFlowMaster.steps]
        .sort((a, b) => (a.stepOrder || 0) - (b.stepOrder || 0))
        .map((s) => s.stage?.name || '')
        .filter(Boolean);
      if (mapped.length > 0) return mapped;
    }
    return SF01_DEFAULT_STAGES;
  }

  // For M Number cards, enforce M1 28-stage Multilayer flow (never fall back to PF-01)
  if (cat === 'M') {
    if (!flowName.startsWith('PF-') && !flowName.startsWith('MF-01')) {
      if (card?.flowStages && card.flowStages.length > 0) {
        return card.flowStages;
      }
      if (card?.processFlowMaster?.steps && card.processFlowMaster.steps.length > 0) {
        const mapped = [...card.processFlowMaster.steps]
          .sort((a, b) => (a.stepOrder || 0) - (b.stepOrder || 0))
          .map((s) => s.stage?.name || '')
          .filter(Boolean);
        if (mapped.length > 0) return mapped;
      }
    }
    return MF01_DEFAULT_STAGES;
  }

  // For D Number cards, strictly lock PF-01 (or empty flow) to canonical 20-stage Double Side flow
  if (cat === 'D' && (!flowName || flowName.startsWith('PF-01') || flowName === 'PF01')) {
    return PF01_DEFAULT_STAGES;
  }

  if (card?.flowStages && card.flowStages.length > 0) {
    return card.flowStages;
  }
  if (card?.processFlowMaster?.steps && card.processFlowMaster.steps.length > 0) {
    return [...card.processFlowMaster.steps]
      .sort((a, b) => (a.stepOrder || 0) - (b.stepOrder || 0))
      .map((s) => s.stage?.name || '')
      .filter(Boolean);
  }
  if (flowName.startsWith('MF-01')) return MF01_DEFAULT_STAGES;
  return JOB_CATEGORY_META[cat].flows[0].stages;
}

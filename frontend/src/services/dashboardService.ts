import { getApiBaseUrl, fetchApi } from '@/lib/utils';
import { getActiveCategoryOrNull } from '@/lib/active-module';
import { MF01_DEFAULT_STAGES, PF01_DEFAULT_STAGES, SF01_DEFAULT_STAGES, SF02_DEFAULT_STAGES } from '@/lib/job-category';

export interface KpiMetrics {
  monthRejectionPercent: number;
  monthRejectionTarget: number;
  monthRejectionPcb?: number;
  monthRejectionSqm?: number;
  monthProductionSqm: number;
  monthProductionPcb?: number;
  monthProductionTarget: number;
  monthDispatchedSqm: number;
  monthDispatchedPcb?: number;
  monthPendingDispatchSqm: number;
  monthPendingDispatchPcb?: number;
  avgJobDispatchDays?: number;
  avgJobDispatchJobsCount?: number;
  todayProductionSqm: number;
  todayProductionPcb?: number;
  todayTargetMin: number;
  todayTargetMax: number;
  totalPendingWipSqm: number;
  totalPendingWipPcb?: number;
  totalPendingWipJobs: number;
  totalPendingLaunchPcb?: number;
  totalPendingLaunchSqm?: number;
  totalCompletedPcb?: number;
  totalCompletedSqm?: number;
  jobsOnHoldCount: number;
  machinesBreakdownCount: number;
}

export interface ProductionGaugeData {
  currentSqm: number;
  targetSqm: number;
  progressPercent: number;
  minTarget: number;
  maxTarget: number;
  requiredToAchieve: number;
  estimatedEodProduction: number;
}

export interface DeptBarChartItem {
  name: string;
  fullName: string;
  sqm: number;
  target: number;
  color: string;
}

export interface DeptOutJobItem {
  id?: string;
  jobCardNo: string;
  subJobCardNo?: string;
  productName: string;
  customerName: string;
  qtyPcb: number;
  qtyPnl: number;
  areaSqm: number;
  time: string;
  operatorName: string;
  remarks: string;
}

export interface DeptProductionRow {
  rank: number;
  department: string;
  shortCode: string;
  color: string;
  todayProductionSqm: number;
  todayProductionPcb?: number;
  targetSqm: number;
  achievementPercent: number;
  runningJobs: number;
  waitingJobs: number;
  holdJobs: number;
  outJobsCount?: number;
  outJobs?: DeptOutJobItem[];
  isLegacyStage?: boolean;
}

export interface MachineBreakdownItem {
  id: string;
  machine: string;
  department: string;
  breakdownSince: string;
  duration: string;
  estimatedRunningTime: string;
  status: 'BREAKDOWN' | 'MAINTENANCE' | 'RUNNING';
  severity: 'CRITICAL' | 'HIGH' | 'NORMAL';
}

export interface JobHoldItem {
  jobCardNo: string;
  customer: string;
  job: string;
  qtyPnl: number;
  department: string;
  holdReason: string;
  since: string;
  responsible: string;
  priority: 'CRITICAL' | 'HIGH' | 'NORMAL';
}

export interface ManagementAlertItem {
  type: string;
  count: number;
  label: string;
  severity: 'red' | 'yellow' | 'blue' | 'purple' | 'pink';
  icon: string;
}

export interface PipelineStageItem {
  name: string;
  shortCode?: string;
  color: string;
  todaySqm: number;
  running: number;
  waiting: number;
  hold: number;
  outJobsCount?: number;
  outJobs?: DeptOutJobItem[];
  isDispatch?: boolean;
  isLegacyStage?: boolean;
}

export interface LiveDashboardData {
  shift: string;
  activeCategory?: string;
  activeFlow?: string;
  timestamp: string;
  kpis: KpiMetrics;
  productionGauge: ProductionGaugeData;
  deptProductionBarChart: DeptBarChartItem[];
  deptProductionTable: DeptProductionRow[];
  machineBreakdowns: MachineBreakdownItem[];
  jobHoldDetails: JobHoldItem[];
  managementAlerts: ManagementAlertItem[];
  pipelineStages: PipelineStageItem[];
  todayDispatchedSqm: number;
}

const default11Stages = [
  { rank: 1, department: 'Shearing & Cutting', shortCode: 'SHEARING', color: '#3B82F6', targetSqm: 150, todayProductionSqm: 0, achievementPercent: 0, runningJobs: 0, waitingJobs: 0, holdJobs: 0 },
  { rank: 2, department: 'CNC Drilling', shortCode: 'DRILLING', color: '#10B981', targetSqm: 150, todayProductionSqm: 0, achievementPercent: 0, runningJobs: 0, waitingJobs: 0, holdJobs: 0 },
  { rank: 3, department: 'DML (Dry Film)', shortCode: 'DML', color: '#6366F1', targetSqm: 150, todayProductionSqm: 0, achievementPercent: 0, runningJobs: 0, waitingJobs: 0, holdJobs: 0 },
  { rank: 4, department: 'PTH / PIT (Plating)', shortCode: 'PIT', color: '#F59E0B', targetSqm: 150, todayProductionSqm: 0, achievementPercent: 0, runningJobs: 0, waitingJobs: 0, holdJobs: 0 },
  { rank: 5, department: 'EPL (Pattern Plating)', shortCode: 'EPL', color: '#EC4899', targetSqm: 150, todayProductionSqm: 0, achievementPercent: 0, runningJobs: 0, waitingJobs: 0, holdJobs: 0 },
  { rank: 6, department: 'SES (Etching & Strip)', shortCode: 'SES', color: '#8B5CF6', targetSqm: 150, todayProductionSqm: 0, achievementPercent: 0, runningJobs: 0, waitingJobs: 0, holdJobs: 0 },
  { rank: 7, department: 'PISM (Solder Mask)', shortCode: 'PISM', color: '#14B8A6', targetSqm: 150, todayProductionSqm: 0, achievementPercent: 0, runningJobs: 0, waitingJobs: 0, holdJobs: 0 },
  { rank: 8, department: 'LP / Legend Print', shortCode: 'LP', color: '#F97316', targetSqm: 150, todayProductionSqm: 0, achievementPercent: 0, runningJobs: 0, waitingJobs: 0, holdJobs: 0 },
  { rank: 9, department: 'HASL / Surface Finish', shortCode: 'HASL', color: '#06B6D4', targetSqm: 150, todayProductionSqm: 0, achievementPercent: 0, runningJobs: 0, waitingJobs: 0, holdJobs: 0 },
  { rank: 10, department: 'Routing & Profile (RT)', shortCode: 'RT', color: '#84CC16', targetSqm: 150, todayProductionSqm: 0, achievementPercent: 0, runningJobs: 0, waitingJobs: 0, holdJobs: 0 },
  { rank: 11, department: 'BBT & Testing', shortCode: 'BBT', color: '#E11D48', targetSqm: 150, todayProductionSqm: 0, achievementPercent: 0, runningJobs: 0, waitingJobs: 0, holdJobs: 0 },
];

// Initial clean state while live data is fetched from PostgreSQL database
export const fallbackDashboardData: LiveDashboardData = {
  shift: 'A Shift',
  timestamp: new Date().toISOString(),
  kpis: {
    monthRejectionPercent: 0,
    monthRejectionTarget: 2.0,
    monthProductionSqm: 0,
    monthProductionTarget: 4000,
    monthDispatchedSqm: 0,
    monthPendingDispatchSqm: 0,
    avgJobDispatchDays: 0,
    avgJobDispatchJobsCount: 0,
    todayProductionSqm: 0,
    todayTargetMin: 150,
    todayTargetMax: 170,
    totalPendingWipSqm: 0,
    totalPendingWipJobs: 0,
    jobsOnHoldCount: 0,
    machinesBreakdownCount: 0,
  },
  productionGauge: {
    currentSqm: 0,
    targetSqm: 150,
    progressPercent: 0,
    minTarget: 150,
    maxTarget: 170,
    requiredToAchieve: 150,
    estimatedEodProduction: 0,
  },
  deptProductionBarChart: default11Stages.map(d => ({
    name: d.shortCode,
    fullName: d.department,
    sqm: d.todayProductionSqm,
    target: d.targetSqm,
    color: d.color,
  })),
  deptProductionTable: default11Stages,
  machineBreakdowns: [],
  jobHoldDetails: [],
  managementAlerts: [
    { type: 'BREAKDOWN', count: 0, label: 'Machine Breakdowns', severity: 'blue', icon: 'AlertTriangle' },
    { type: 'JOB_HOLD', count: 0, label: 'Jobs on Hold', severity: 'blue', icon: 'PauseCircle' },
    { type: 'BELOW_TARGET', count: 0, label: 'Stages Below Target', severity: 'yellow', icon: 'TrendingDown' },
    { type: 'QA_HOLD', count: 0, label: 'Quality Review Pending', severity: 'blue', icon: 'ShieldAlert' },
  ],
  pipelineStages: [
    ...default11Stages.map(d => ({
      name: d.shortCode,
      color: d.color,
      todaySqm: 0,
      running: 0,
      waiting: 0,
      hold: 0,
      isDispatch: false,
    })),
    {
      name: 'DISPATCH',
      color: '#059669',
      todaySqm: 0,
      running: 0,
      waiting: 0,
      hold: 0,
      isDispatch: true,
    }
  ],
  todayDispatchedSqm: 0,
};

const S_STAGE_COLORS = ['#3B82F6', '#0891B2', '#7C3AED', '#0D9488', '#C026D3', '#0F766E', '#D97706', '#0284C7', '#475569', '#9333EA', '#78350F', '#E11D48', '#0EA5E9', '#4F46E5', '#059669', '#15803D'];

const cleanDashStageSlug = (val?: string | null) =>
  String(val || '')
    .toLowerCase()
    .replace(/^\d+[\.\s\-]+/, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();

const formatSStageName = (raw: string): string => {
  const clean = String(raw || '').replace(/^\d+[\.\s\-]+/, '').trim();
  const slug = cleanDashStageSlug(clean);
  if (slug === 'shearing') return 'Shearing';
  if (slug === 'drilling') return 'Drilling';
  if (slug === 'circuitprint') return 'Circuit Print';
  if (slug === 'ccd') return 'CCD';
  if (slug === 'aviqc') return 'AVI / QC';
  if (slug === 'circuitprintetch') return 'Circuit Print & Etch';
  if (slug === 'qc') return 'QC';
  if (slug === 'maskingprint') return 'Masking Print';
  if (slug === 'legendprint') return 'Legend Print';
  if (slug === 'toolrouting') return 'Tool / Routing';
  if (slug === 'vcut') return 'V-Cut';
  if (slug === 'bbt') return 'BBT';
  if (slug === 'osplacquer') return 'OSP / Lacquer / HAL';
  if (slug === 'fqcai') return 'FQC (AI)';
  if (slug === 'pdiaql') return 'PDI-AQL';
  if (slug === 'packing') return 'Packing';
  if (slug === 'dispatch') return 'Dispatch';
  return clean;
};

const matchDashboardStageSlug = (itemName?: string | null, itemCode?: string | null, targetSlug?: string) => {
  if (!targetSlug) return false;
  const nSlug = cleanDashStageSlug(itemName);
  const cSlug = cleanDashStageSlug(itemCode);
  if (nSlug === targetSlug || cSlug === targetSlug) return true;
  if (targetSlug === 'fqcai' && (nSlug === 'finalqc' || cSlug === 'fqc')) return true;
  if (targetSlug === 'pdiaql' && (nSlug === 'pdiinspection' || cSlug === 'pdi')) return true;
  if (targetSlug === 'bbt' && (nSlug === 'bbttesting' || cSlug === 'bbt')) return true;
  if (targetSlug === 'vcut' && (nSlug === 'vgrooving' || nSlug === 'vg' || cSlug === 'vcut')) return true;
  if (targetSlug === 'dispatch' && (nSlug === 'dispatchready' || cSlug === 'dsp')) return true;
  if (targetSlug === 'packing' && cSlug === 'pkg') return true;
  if (targetSlug === 'legendprint' && (cSlug === 'lgd' || cSlug === 'lp')) return true;
  return false;
};

function getCanonicalSStageList(flow?: string): string[] {
  const upper = String(flow || '').trim().toUpperCase();
  if (upper === 'S1' || upper === 'SF-01') return SF01_DEFAULT_STAGES;
  if (upper === 'S2' || upper === 'SF-02') return SF02_DEFAULT_STAGES;
  const rank = (stName: string) => {
    const slug = cleanDashStageSlug(stName);
    const s1Idx = SF01_DEFAULT_STAGES.findIndex((n) => cleanDashStageSlug(n) === slug);
    const s2Idx = SF02_DEFAULT_STAGES.findIndex((n) => cleanDashStageSlug(n) === slug);
    if (s1Idx >= 0 && s2Idx >= 0) return (s1Idx + s2Idx) / 2;
    if (s1Idx >= 0) return s1Idx;
    if (s2Idx >= 0) return s2Idx + 0.1;
    return 999;
  };
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const st of [...SF01_DEFAULT_STAGES, ...SF02_DEFAULT_STAGES]) {
    const slug = cleanDashStageSlug(st);
    if (slug && !seen.has(slug)) {
      seen.add(slug);
      unique.push(st);
    }
  }
  return unique.sort((a, b) => rank(a) - rank(b));
}

function alignSDashboardToFlow(data: LiveDashboardData, flow?: string): LiveDashboardData {
  const canonicalStages = getCanonicalSStageList(flow);
  const existingTable = data.deptProductionTable || [];
  const existingChart = data.deptProductionBarChart || [];
  const existingPipeline = data.pipelineStages || [];

  const matchedTableIndices = new Set<number>();
  const matchedChartIndices = new Set<number>();
  const matchedPipeIndices = new Set<number>();

  const newOrderedRows: DeptProductionRow[] = canonicalStages.map((stName, idx) => {
    const slug = cleanDashStageSlug(stName);
    const displayName = formatSStageName(stName);
    const tIdx = existingTable.findIndex((r) => matchDashboardStageSlug(r.department, r.shortCode, slug));
    const cIdx = existingChart.findIndex((c) => matchDashboardStageSlug(c.fullName, c.name, slug));
    const tableRow = tIdx >= 0 ? existingTable[tIdx] : null;
    const chartRow = cIdx >= 0 ? existingChart[cIdx] : null;
    if (tIdx >= 0) matchedTableIndices.add(tIdx);
    if (cIdx >= 0) matchedChartIndices.add(cIdx);
    const color = S_STAGE_COLORS[idx % S_STAGE_COLORS.length];
    const todayProductionSqm = tableRow?.todayProductionSqm ?? chartRow?.sqm ?? 0;
    const targetSqm = 150;
    const achievementPercent = targetSqm > 0 ? Math.round((todayProductionSqm / targetSqm) * 100) : 0;
    return {
      rank: idx + 1,
      department: displayName,
      shortCode: tableRow?.shortCode || displayName.toUpperCase().replace(/\s+/g, '').slice(0, 8),
      color,
      todayProductionSqm,
      todayProductionPcb: tableRow?.todayProductionPcb ?? 0,
      targetSqm,
      achievementPercent,
      runningJobs: tableRow?.runningJobs ?? 0,
      waitingJobs: tableRow?.waitingJobs ?? 0,
      holdJobs: tableRow?.holdJobs ?? 0,
      outJobsCount: tableRow?.outJobsCount ?? 0,
      outJobs: tableRow?.outJobs ?? [],
    };
  });

  // In All-S mode, preserve legacy non-S1/S2 rows ONLY if they have live activity today, clearly flagged as Old Flow.
  // When specifically viewing S1 (13 stages) or S2 (14 stages), show strictly that flow's canonical stages.
  const isSpecificSFlow =
    String(flow || '').trim().toUpperCase() === 'S1' ||
    String(flow || '').trim().toUpperCase() === 'S2' ||
    String(flow || '').trim().toUpperCase() === 'SF-01' ||
    String(flow || '').trim().toUpperCase() === 'SF-02';

  if (!isSpecificSFlow) {
    existingTable.forEach((row, idx) => {
      if (matchedTableIndices.has(idx)) return;
      const hasLiveActivity =
        (row.todayProductionSqm || 0) > 0 ||
        (row.runningJobs || 0) > 0 ||
        (row.waitingJobs || 0) > 0 ||
        (row.holdJobs || 0) > 0 ||
        (row.outJobsCount || 0) > 0;
      if (hasLiveActivity) {
        const legacySqm = row.todayProductionSqm ?? 0;
        newOrderedRows.push({
          ...row,
          targetSqm: 150,
          achievementPercent: Math.round((legacySqm / 150) * 100),
          isLegacyStage: true,
        });
      }
    });
  }

  const hiddenDashSlugs = new Set(['qc', 'circuitprint']);
  const visibleOrderedRows = newOrderedRows.filter(
    (row) => !hiddenDashSlugs.has(cleanDashStageSlug(row.department)),
  );

  const newBarChart: DeptBarChartItem[] = visibleOrderedRows.map((row) => ({
    name: row.shortCode,
    fullName: row.department,
    sqm: row.todayProductionSqm,
    target: row.targetSqm,
    color: row.color,
  }));

  // Keep canonical S1/S2 stages ahead of legacy rows; sort active stages by SQM then canonical sequence
  const sortedTable: DeptProductionRow[] = [...visibleOrderedRows]
    .sort((a, b) => {
      const legacyDiff = Number(Boolean(a.isLegacyStage)) - Number(Boolean(b.isLegacyStage));
      if (legacyDiff !== 0) return legacyDiff;
      const sqmDiff = b.todayProductionSqm - a.todayProductionSqm;
      if (sqmDiff !== 0) return sqmDiff;
      return a.rank - b.rank;
    });

  // Place "Circuit Print & Etch" at #2 position (right after #1) in Dept Live Production table when present
  const cpeIdx = sortedTable.findIndex(
    (row) => cleanDashStageSlug(row.department) === 'circuitprintetch',
  );
  if (cpeIdx > 1) {
    const [cpeRow] = sortedTable.splice(cpeIdx, 1);
    sortedTable.splice(1, 0, cpeRow);
  }

  const newTable: DeptProductionRow[] = sortedTable.map((row, idx) => ({ ...row, rank: idx + 1 }));

  const dispatchExisting = existingPipeline.find((p) => p.isDispatch || matchDashboardStageSlug(p.name, p.shortCode, 'dispatch'));
  const nonDispatchStages = canonicalStages.filter((s) => {
    const slug = cleanDashStageSlug(s);
    return slug !== 'dispatch' && !hiddenDashSlugs.has(slug);
  });

  const newPipeline: PipelineStageItem[] = nonDispatchStages.map((stName, idx) => {
    const slug = cleanDashStageSlug(stName);
    const displayName = formatSStageName(stName);
    const pIdx = existingPipeline.findIndex((p) => !p.isDispatch && matchDashboardStageSlug(p.name, p.shortCode, slug));
    const pItem = pIdx >= 0 ? existingPipeline[pIdx] : null;
    if (pIdx >= 0) matchedPipeIndices.add(pIdx);
    return {
      name: displayName,
      shortCode: pItem?.shortCode || displayName.toUpperCase().replace(/\s+/g, '').slice(0, 8),
      color: S_STAGE_COLORS[idx % S_STAGE_COLORS.length],
      todaySqm: pItem?.todaySqm ?? 0,
      running: pItem?.running ?? 0,
      waiting: pItem?.waiting ?? 0,
      hold: pItem?.hold ?? 0,
      outJobsCount: pItem?.outJobsCount ?? 0,
      outJobs: pItem?.outJobs ?? [],
      isDispatch: false,
    };
  });

  // Preserve active legacy stage nodes in pipeline only in All-S view
  if (!isSpecificSFlow) {
    existingPipeline.forEach((p, idx) => {
      if (p.isDispatch || matchedPipeIndices.has(idx) || matchDashboardStageSlug(p.name, p.shortCode, 'dispatch')) return;
      if ((p.todaySqm || 0) > 0 || (p.running || 0) > 0 || (p.waiting || 0) > 0 || (p.hold || 0) > 0) {
        newPipeline.push({ ...p, isLegacyStage: true });
      }
    });
  }

  newPipeline.push({
    name: 'Dispatch',
    shortCode: 'DSP',
    color: '#059669',
    todaySqm: data.todayDispatchedSqm ?? dispatchExisting?.todaySqm ?? 0,
    running: dispatchExisting?.running ?? 0,
    waiting: dispatchExisting?.waiting ?? 0,
    hold: dispatchExisting?.hold ?? 0,
    outJobsCount: dispatchExisting?.outJobsCount ?? 0,
    outJobs: dispatchExisting?.outJobs ?? [],
    isDispatch: true,
  });

  const belowTargetCount = newTable.filter(
    (d) => d.todayProductionSqm < d.targetSqm && d.targetSqm > 0,
  ).length;
  const updatedAlerts: ManagementAlertItem[] = (data.managementAlerts || []).map((alert) => {
    if (alert.type === 'BELOW_TARGET') {
      return {
        ...alert,
        count: belowTargetCount,
        label: `Stages Below Target (${belowTargetCount})`,
      };
    }
    return alert;
  });

  const sTodayTargetMin = 300;
  const sTodayTargetMax = 500;
  const currentTodaySqm = Number(data.productionGauge?.currentSqm ?? data.kpis?.todayProductionSqm ?? 0);

  return {
    ...data,
    kpis: {
      ...data.kpis,
      todayTargetMin: sTodayTargetMin,
      todayTargetMax: sTodayTargetMax,
    },
    productionGauge: {
      ...data.productionGauge,
      currentSqm: currentTodaySqm,
      targetSqm: sTodayTargetMin,
      minTarget: sTodayTargetMin,
      maxTarget: sTodayTargetMax,
      progressPercent: sTodayTargetMin > 0 ? Math.min(100, Math.round((currentTodaySqm / sTodayTargetMin) * 100)) : 0,
      requiredToAchieve: Math.max(0, Number((sTodayTargetMin - currentTodaySqm).toFixed(1))),
    },
    deptProductionBarChart: newBarChart,
    deptProductionTable: newTable,
    pipelineStages: newPipeline,
    managementAlerts: updatedAlerts,
  };
}

const D_STAGE_COLORS = ['#3B82F6', '#10B981', '#6366F1', '#F59E0B', '#EC4899', '#8B5CF6', '#14B8A6', '#F97316', '#06B6D4', '#84CC16', '#E11D48'];

const formatDStageName = (raw: string): string => {
  const clean = String(raw || '').replace(/^\d+[\.\s\-]+/, '').trim();
  const upper = clean.toUpperCase();
  if (upper === 'SHEARING') return 'Shearing';
  if (upper === 'DRILLING') return 'Drilling';
  if (upper === 'DRL-QC') return 'Drill QC';
  if (upper === 'DML') return 'DML Line';
  if (upper === 'PIT') return 'Photo Image (PIT)';
  if (upper === 'PIT-QC') return 'PIT QC';
  if (upper === 'PLATING') return 'Plating';
  if (upper === 'ETCHING') return 'Etching';
  if (upper === 'PREMASK-QC/AOI') return 'AOI / Inspection';
  if (upper === 'PISM') return 'Solder Mask';
  if (upper === 'PISM-QC') return 'Mask QC';
  if (upper === 'LEGEND PRINT') return 'Legend Print';
  if (upper === 'HASL') return 'HASL Finish';
  if (upper === 'HASL-QC') return 'HASL QC';
  if (upper === 'ROUTING') return 'CNC Routing';
  if (upper === 'VG') return 'V-Grooving';
  if (upper === 'BBT') return 'BBT Testing';
  if (upper === 'FQC (AI)') return 'Final QC';
  if (upper === 'PDI-AQL') return 'PDI Inspection';
  if (upper === 'PACKING') return 'Packing';
  return clean;
};

const defaultD20Stages: DeptProductionRow[] = PF01_DEFAULT_STAGES.map((st, idx) => {
  const deptName = formatDStageName(st);
  const shortCode = st.replace(/^\d+[\.\s\-]+/, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8);
  return {
    rank: idx + 1,
    department: deptName,
    shortCode,
    color: D_STAGE_COLORS[idx % D_STAGE_COLORS.length],
    targetSqm: 25,
    todayProductionSqm: 0,
    achievementPercent: 0,
    runningJobs: 0,
    waitingJobs: 0,
    holdJobs: 0,
  };
});

const dFallbackDashboardData: LiveDashboardData = {
  ...fallbackDashboardData,
  deptProductionBarChart: defaultD20Stages.map((d) => ({
    name: d.shortCode,
    fullName: d.department,
    sqm: d.todayProductionSqm,
    target: d.targetSqm,
    color: d.color,
  })),
  deptProductionTable: defaultD20Stages,
  pipelineStages: [
    ...defaultD20Stages.map((d) => ({
      name: d.department,
      shortCode: d.shortCode,
      color: d.color,
      todaySqm: 0,
      running: 0,
      waiting: 0,
      hold: 0,
      isDispatch: false,
    })),
    {
      name: 'DISPATCH',
      shortCode: 'DSP',
      color: '#059669',
      todaySqm: 0,
      running: 0,
      waiting: 0,
      hold: 0,
      isDispatch: true,
    },
  ],
};

const M_STAGE_COLORS = ['#6D28D9', '#4338CA', '#7E22CE', '#A21CAF', '#0F766E', '#9A3412', '#4F46E5', '#10B981', '#059669', '#0369A1', '#F59E0B', '#6366F1', '#8B5CF6', '#EC4899', '#14B8A6', '#0D9488', '#D97706', '#EA580C', '#7C3AED', '#9333EA', '#0284C7', '#475569', '#6B21A8', '#78350F', '#0EA5E9', '#4F46E5', '#059669', '#15803D'];

const formatMStageName = (raw: string): string => {
  const clean = String(raw || '').replace(/^\d+[\.\s\-]+/, '').trim();
  const upper = clean.toUpperCase();
  if (upper === 'IL SHEARING') return 'IL Shearing';
  if (upper === 'TOOLING HOLE DRILL') return 'Tooling Hole Drill';
  if (upper === 'IL PIT') return 'IL PIT';
  if (upper === 'IL ETCHING') return 'IL Etching';
  if (upper === 'IL AOI') return 'IL AOI';
  if (upper === 'IL BROWN OXIDE') return 'IL Brown Oxide';
  if (upper === 'MULTILAYER PRESS') return 'Multilayer Press';
  if (upper === 'DESMEAR') return 'Desmear';
  if (upper === 'PREMASK-QC') return 'Premask QC';
  if (upper === 'V-CUT') return 'V-Cut';
  if (upper === 'DISPATCH') return 'Dispatch';
  return formatDStageName(raw);
};

const defaultM28Stages: DeptProductionRow[] = MF01_DEFAULT_STAGES.map((st, idx) => {
  const deptName = formatMStageName(st);
  const shortCode = st.replace(/^\d+[\.\s\-]+/, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8);
  return {
    rank: idx + 1,
    department: deptName,
    shortCode,
    color: M_STAGE_COLORS[idx % M_STAGE_COLORS.length],
    targetSqm: 15,
    todayProductionSqm: 0,
    achievementPercent: 0,
    runningJobs: 0,
    waitingJobs: 0,
    holdJobs: 0,
  };
});

const mFallbackDashboardData: LiveDashboardData = {
  ...fallbackDashboardData,
  kpis: {
    ...fallbackDashboardData.kpis,
    todayTargetMin: 50,
    todayTargetMax: 80,
  },
  productionGauge: {
    ...fallbackDashboardData.productionGauge,
    targetSqm: 50,
    minTarget: 50,
    maxTarget: 80,
    requiredToAchieve: 50,
  },
  deptProductionBarChart: defaultM28Stages.map((d) => ({
    name: d.shortCode,
    fullName: d.department,
    sqm: d.todayProductionSqm,
    target: d.targetSqm,
    color: d.color,
  })),
  deptProductionTable: defaultM28Stages,
  pipelineStages: defaultM28Stages.map((d, idx) => ({
    name: d.department,
    shortCode: d.shortCode,
    color: d.color,
    todaySqm: 0,
    running: 0,
    waiting: 0,
    hold: 0,
    isDispatch: idx === defaultM28Stages.length - 1,
  })),
};

export async function fetchLiveProductionDashboard(shift?: string, flow?: string): Promise<LiveDashboardData & { isFallback?: boolean }> {
  const activeCat = getActiveCategoryOrNull();
  try {
    const params = new URLSearchParams();
    if (shift) params.set('shift', shift);
    if (activeCat) params.set('category', activeCat);
    if (activeCat === 'S' && flow && flow !== 'ALL') {
      params.set('flow', flow);
    }
    const qs = params.toString();
    const res = await fetchApi(`/reports/live-production-dashboard${qs ? `?${qs}` : ''}`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.kpis) {
        const normalized = activeCat === 'S' ? alignSDashboardToFlow(data, flow) : data;
        return { ...normalized, isFallback: false };
      }
    }
  } catch (err) {
    console.warn('Live production dashboard API call failed, falling back to local dataset:', err);
  }
  const fb =
    activeCat === 'S'
      ? alignSDashboardToFlow(fallbackDashboardData, flow)
      : activeCat === 'M'
        ? mFallbackDashboardData
        : activeCat === 'D'
          ? dFallbackDashboardData
          : fallbackDashboardData;
  return { ...fb, isFallback: true };
}

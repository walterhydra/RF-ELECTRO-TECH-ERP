'use client';

import React, { useState, useEffect } from 'react';
import { 
  BarChart3, 
  Download, 
  FileSpreadsheet, 
  TrendingUp, 
  PieChart, 
  Activity, 
  Layers, 
  ShoppingCart, 
  Truck, 
  Search, 
  AlertTriangle, 
  CheckCircle2, 
  Calendar, 
  Filter, 
  Printer, 
  ArrowUpRight, 
  ArrowDownRight, 
  ShieldCheck, 
  Clock, 
  Cpu, 
  FileText,
  ChevronRight,
  Sparkles
} from 'lucide-react';

interface ReportCardItem {
  id: string;
  title: string;
  categoryGroup: 'QC' | 'FLOOR' | 'COMMERCIAL';
  categoryLabel: string;
  description: string;
  href: string;
  icon: any;
  colorTheme: 'amber' | 'blue' | 'emerald' | 'purple' | 'cyan' | 'rose' | 'orange' | 'indigo';
  liveStat: string;
  statLabel: string;
  trend: string;
  isPositive: boolean;
}

const REPORT_MODULES: ReportCardItem[] = [
  {
    id: 'rejections',
    title: 'Rejection & Scrap Summary',
    categoryGroup: 'QC',
    categoryLabel: 'QUALITY ASSURANCE',
    description: 'Process-wise PCB rejection metrics, defect Pareto breakdown, and QC scrap disposition logs.',
    href: '/reports/rejections',
    icon: PieChart,
    colorTheme: 'rose',
    liveStat: '—',
    statLabel: 'Scrap Defect Rate',
    trend: 'Live Rate',
    isPositive: true,
  },
  {
    id: 'rework',
    title: 'Rework Lot Traceability',
    categoryGroup: 'FLOOR',
    categoryLabel: 'SHOP FLOOR RECOVERY',
    description: 'Active rework loop tracking, parent-child lot lineage, and stage-wise recovery rates.',
    href: '/reports/rework',
    icon: Activity,
    colorTheme: 'indigo',
    liveStat: '—',
    statLabel: 'In Rework Queue',
    trend: 'Live Lineage',
    isPositive: true,
  },
  {
    id: 'daily-production',
    title: 'Daily Production Output',
    categoryGroup: 'FLOOR',
    categoryLabel: 'PLANT THROUGHPUT',
    description: 'Shift panel output volume, operator productivity, and daily manufacturing target variance.',
    href: '/reports/daily-production',
    icon: TrendingUp,
    colorTheme: 'emerald',
    liveStat: '—',
    statLabel: 'Shift Output',
    trend: 'Live Output',
    isPositive: true,
  },
  {
    id: 'department-analysis',
    title: 'Department Production & Time Analysis',
    categoryGroup: 'FLOOR',
    categoryLabel: 'DEPT SQM & CYCLE TIME',
    description: 'Daily (Today/Yesterday/Date), Monthly Date-Wise & Average Sqm production, plus IN→OUT Min/Max/Avg processing time.',
    href: '/reports/department-analysis',
    icon: Clock,
    colorTheme: 'indigo',
    liveStat: '—',
    statLabel: 'Monthly Sqm',
    trend: 'IN→OUT Time',
    isPositive: true,
  },
  {
    id: 'wip',
    title: 'Pending Stage WIP Monitor',
    categoryGroup: 'FLOOR',
    categoryLabel: 'INVENTORY & FLOW',
    description: 'Real-time work-in-progress quantity at each stage, queue density & bottleneck alerts.',
    href: '/reports/wip',
    icon: Layers,
    colorTheme: 'cyan',
    liveStat: '—',
    statLabel: 'WIP Lots',
    trend: 'Live WIP',
    isPositive: true,
  },
  {
    id: 'job-cards',
    title: 'Job Card Completion & Lead Time',
    categoryGroup: 'FLOOR',
    categoryLabel: 'MANUFACTURING JOBS',
    description: 'Job Card launch status, stage lead times, cycle time analysis, and completion milestones.',
    href: '/reports/job-cards',
    icon: Cpu,
    colorTheme: 'purple',
    liveStat: '—',
    statLabel: 'Completion Status',
    trend: 'Live Audit',
    isPositive: true,
  },
  {
    id: 'orders',
    title: 'Customer PO Production Status',
    categoryGroup: 'COMMERCIAL',
    categoryLabel: 'COMMERCIAL FULFILLMENT',
    description: 'PO-wise production progress, client fulfillment metrics, and unlaunched backlog tracking.',
    href: '/reports/orders',
    icon: ShoppingCart,
    colorTheme: 'blue',
    liveStat: '—',
    statLabel: 'PO Fulfillment',
    trend: 'Live POs',
    isPositive: true,
  },
  {
    id: 'dispatch',
    title: 'Dispatch & Delivery Summary',
    categoryGroup: 'COMMERCIAL',
    categoryLabel: 'LOGISTICS & GATE PASS',
    description: 'Challan history, gate pass compliance, carrier tracking, and delivered volume reports.',
    href: '/reports/dispatch',
    icon: Truck,
    colorTheme: 'amber',
    liveStat: '—',
    statLabel: 'Gate Pass Records',
    trend: 'Live Shipments',
    isPositive: true,
  },
  {
    id: 'traceability',
    title: 'Full Traveler Lot Traceability',
    categoryGroup: 'QC',
    categoryLabel: 'COMPLIANCE AUDIT',
    description: 'End-to-end audit trail for any Job Card including operator signatures, chemical logs & AOI scans.',
    href: '/reports/traceability',
    icon: Search,
    colorTheme: 'orange',
    liveStat: '—',
    statLabel: 'Movement Logs',
    trend: 'Full Trace',
    isPositive: true,
  },
];

import { getApiBaseUrl, fetchApi } from '@/lib/utils';
import { getActiveCategoryOrNull } from '@/lib/active-module';
import { JOB_CATEGORY_META } from '@/lib/job-category';

export default function ReportsPage() {
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | 'QC' | 'FLOOR' | 'COMMERCIAL'>('ALL');
  const [timeRange, setTimeRange] = useState('THIS_MONTH');
  const [stagePerformance, setStagePerformance] = useState<any[]>([]);
  const [liveStats, setLiveStats] = useState<Record<string, { stat: string; trend: string; isPositive: boolean }>>({});
  const [overviewKpis, setOverviewKpis] = useState<{
    fpy: string;
    oee: string;
    monthlyOutput: string;
    scrapRate: string;
  }>({ fpy: '—', oee: '—', monthlyOutput: '—', scrapRate: '—' });

  const loadReportsOverview = () => {
    const activeCat = getActiveCategoryOrNull();
    const catQs = activeCat ? `?category=${activeCat}` : '';
    Promise.all([
      fetchApi('/process-stages').then((r) => (r.ok ? r.json() : [])),
      fetchApi(`/reports/dashboard-summary${catQs}`).then((r) => (r.ok ? r.json() : null)),
      fetchApi(`/reports/live-production-dashboard${catQs}`).then((r) => (r.ok ? r.json() : null)),
      fetchApi(`/reports/daily-production${catQs}`).then((r) => (r.ok ? r.json() : [])),
      fetchApi(`/reports/rejection-summary${catQs}`).then((r) => (r.ok ? r.json() : [])),
      fetchApi(`/reports/orders${catQs}`).then((r) => (r.ok ? r.json() : [])).catch(() => []),
      fetchApi(`/reports/department-production-time${catQs}`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ])
      .then(([stages, summary, liveDash, dailyProd, rejSummary, ordersList, deptTimeReport]) => {
        const statsMap: Record<string, { stat: string; trend: string; isPositive: boolean }> = {};
        const rejNum = summary ? Number(String(summary.rejectionRatePercent ?? summary.rejectionRate ?? 0).replace('%', '')) : null;
        const fpyNum = rejNum !== null && Number.isFinite(rejNum) ? Math.max(0, 100 - rejNum).toFixed(1) : null;
        const monthSqm = liveDash?.kpis?.monthProductionSqm ?? null;
        const targetMin = liveDash?.kpis?.todayTargetMin || 0;
        const todaySqm = liveDash?.kpis?.todayProductionSqm ?? 0;
        setOverviewKpis({
          fpy: fpyNum !== null ? `${fpyNum}%` : '—',
          oee: targetMin > 0 ? `${Math.min(100, Math.round((todaySqm / targetMin) * 100))}%` : '—',
          monthlyOutput: monthSqm !== null ? `${Number(monthSqm).toLocaleString()} SQM` : '—',
          scrapRate: rejNum !== null && Number.isFinite(rejNum) ? `${rejNum.toFixed(2)}%` : '—',
        });

        if (summary) {
          const rejVal = String(summary.rejectionRatePercent ?? summary.rejectionRate ?? '0.00').replace('%', '');
          statsMap['rejections'] = {
            stat: `${rejVal}%`,
            trend: `${Number(summary.totalRejectedQty || 0).toLocaleString()} PCBs • ${Number(summary.totalRejectedSqm || 0).toFixed(2)} Sqm`,
            isPositive: Number(rejVal || 0) <= 2.5,
          };
          statsMap['wip'] = {
            stat: `${(summary.totalWipQty || 0).toLocaleString()} PCBs`,
            trend: `${Number(summary.totalWipSqm || 0).toFixed(1)} Sqm • ${summary.activeJobCardsCount ?? 0} Lots`,
            isPositive: true,
          };
        }
        if (liveDash) {
          statsMap['daily-production'] = {
            stat: `${liveDash.kpis?.todayProductionSqm || 0} SQM`,
            trend: `${Number(liveDash.kpis?.todayProductionPcb || 0).toLocaleString()} PCBs Today`,
            isPositive: (liveDash.kpis?.todayProductionSqm || 0) >= (liveDash.kpis?.todayTargetMin || 150),
          };
          statsMap['department-analysis'] = {
            stat: `${liveDash.kpis?.monthProductionSqm || 0} SQM`,
            trend: `${Number(liveDash.kpis?.monthProductionPcb || 0).toLocaleString()} PCBs (Month)`,
            isPositive: true,
          };
          const orderPcb = Array.isArray(ordersList)
            ? ordersList.reduce((s: number, o: any) => s + Number(o.orderQty || 0), 0)
            : 0;
          const orderSqm = Array.isArray(ordersList)
            ? ordersList.reduce((s: number, o: any) => s + Number(o.orderAreaSqm || 0), 0)
            : 0;
          statsMap['orders'] = {
            stat: `${Array.isArray(ordersList) ? ordersList.length : 0} POs`,
            trend: `${orderPcb.toLocaleString()} PCBs • ${orderSqm.toFixed(1)} Sqm`,
            isPositive: true,
          };
          statsMap['dispatch'] = {
            stat: `${liveDash.kpis?.monthDispatchedSqm || 0} SQM`,
            trend: `${Number(liveDash.kpis?.monthDispatchedPcb || 0).toLocaleString()} PCBs (Month)`,
            isPositive: true,
          };
        }
        if (deptTimeReport?.summaryKpis) {
          const deptPcb = Number(liveDash?.kpis?.monthProductionPcb || 0);
          statsMap['department-analysis'] = {
            stat: `${deptTimeReport.summaryKpis.monthlyUniqueJobSqm ?? deptTimeReport.summaryKpis.monthlyTotalSqm ?? 0} SQM`,
            trend: `${deptPcb > 0 ? `${deptPcb.toLocaleString()} PCBs • ` : ''}${deptTimeReport.summaryKpis.todayPeakStageSqm ?? 0} Today`,
            isPositive: true,
          };
        }
        const totalRework = Array.isArray(rejSummary)
          ? rejSummary.reduce((acc: number, s: any) => acc + (s.totalReworked || 0), 0)
          : 0;
        const totalReworkSqm = Array.isArray(rejSummary)
          ? rejSummary.reduce((acc: number, s: any) => acc + Number(s.totalReworkedSqm || 0), 0)
          : 0;
        statsMap['rework'] = {
          stat: `${totalRework} PCBs`,
          trend: `${totalReworkSqm.toFixed(2)} Sqm`,
          isPositive: true,
        };
        statsMap['job-cards'] = {
          stat: `${Array.isArray(stages) ? stages.length : 21} Stages`,
          trend: 'Process Flow',
          isPositive: true,
        };
        statsMap['traceability'] = {
          stat: '100% Live',
          trend: 'Full Audit Trail',
          isPositive: true,
        };
        setLiveStats(statsMap);

        if (Array.isArray(stages)) {
          const stageProdMap = new Map<string, any>();
          if (Array.isArray(dailyProd)) {
            dailyProd.forEach((dp: any) => {
              const key = (dp.stageName || '').toLowerCase().trim();
              const existing = stageProdMap.get(key) || { received: 0, processed: 0, rejected: 0, receivedSqm: 0, processedSqm: 0, rejectedSqm: 0 };
              existing.received += dp.qtyReceived || 0;
              existing.processed += dp.qtyProcessed || 0;
              existing.rejected += dp.qtyRejected || 0;
              existing.receivedSqm += Number(dp.sqmReceived || 0);
              existing.processedSqm += Number(dp.sqmProcessed || 0);
              existing.rejectedSqm += Number(dp.sqmRejected || 0);
              stageProdMap.set(key, existing);
            });
          }

          const normStage = (v: string) =>
            String(v || '').toLowerCase().replace(/^\d+[\.\s\-]+/, '').replace(/[^a-z0-9]/g, '').trim();
          const allowedStageSlugs = activeCat
            ? new Set(
                (JOB_CATEGORY_META[activeCat]?.flows || []).flatMap((fl) =>
                  fl.stages.map((st) => normStage(st)),
                ),
              )
            : null;
          const scopedStages = stages
            .filter((s: any) => s.isActive && (!allowedStageSlugs || allowedStageSlugs.has(normStage(s.name))))
            .sort((a: any, b: any) => (a.defaultOrder || 0) - (b.defaultOrder || 0));

          setStagePerformance(
            scopedStages.map((s: any) => {
                const cleanName = s.name.replace(/^\d+\.\s*/, '').toLowerCase().trim();
                const metrics = stageProdMap.get(cleanName) || stageProdMap.get(s.name.toLowerCase().trim()) || {
                  received: 0,
                  processed: 0,
                  rejected: 0,
                  receivedSqm: 0,
                  processedSqm: 0,
                  rejectedSqm: 0,
                };
                const input = metrics.received || metrics.processed;
                const output = metrics.processed;
                const scrap = metrics.rejected;
                const inputSqm = metrics.receivedSqm || metrics.processedSqm;
                const outputSqm = metrics.processedSqm;
                const scrapSqm = metrics.rejectedSqm;
                const hasData = input > 0 || output > 0 || scrap > 0;
                const yieldPct =
                  hasData && input > 0
                    ? Math.max(0, Math.min(100, Math.round(((output - scrap) / input) * 100)))
                    : null;
                return {
                  id: s.id || s.name,
                  code: s.code || s.name.slice(0, 3).toUpperCase(),
                  name: s.name,
                  input,
                  output,
                  scrap,
                  inputSqm,
                  outputSqm,
                  scrapSqm,
                  yield: yieldPct,
                  status: yieldPct === null ? 'NO DATA' : yieldPct >= 95 ? 'OPTIMAL' : 'REVIEW',
                };
              })
          );
        }
      })
      .catch((err) => console.error('Failed to load live data for reports hub:', err));
  };

  useEffect(() => {
    loadReportsOverview();
    const onModuleChange = () => loadReportsOverview();
    window.addEventListener('erp-module-changed', onModuleChange);
    return () => window.removeEventListener('erp-module-changed', onModuleChange);
  }, []);

  const filteredModules = selectedCategory === 'ALL' 
    ? REPORT_MODULES 
    : REPORT_MODULES.filter((m) => m.categoryGroup === selectedCategory);

  const getThemeClasses = (theme: string) => {
    switch (theme) {
      case 'amber':
        return { bg: 'bg-amber-50', border: 'border-amber-200', text: 'text-amber-600', hoverBorder: 'hover:border-amber-400' };
      case 'blue':
        return { bg: 'bg-blue-50', border: 'border-blue-200', text: 'text-blue-600', hoverBorder: 'hover:border-blue-400' };
      case 'emerald':
        return { bg: 'bg-emerald-50', border: 'border-emerald-200', text: 'text-emerald-600', hoverBorder: 'hover:border-emerald-400' };
      case 'purple':
        return { bg: 'bg-purple-50', border: 'border-purple-200', text: 'text-purple-600', hoverBorder: 'hover:border-purple-400' };
      case 'cyan':
        return { bg: 'bg-cyan-50', border: 'border-cyan-200', text: 'text-cyan-600', hoverBorder: 'hover:border-cyan-400' };
      case 'rose':
        return { bg: 'bg-rose-50', border: 'border-rose-200', text: 'text-rose-600', hoverBorder: 'hover:border-rose-400' };
      case 'orange':
        return { bg: 'bg-orange-50', border: 'border-orange-200', text: 'text-orange-600', hoverBorder: 'hover:border-orange-400' };
      case 'indigo':
      default:
        return { bg: 'bg-indigo-50', border: 'border-indigo-200', text: 'text-indigo-600', hoverBorder: 'hover:border-indigo-400' };
    }
  };

  return (
    <div className="space-y-6 p-6 max-w-[1400px] mx-auto pb-16 bg-slate-100 min-h-screen text-slate-900 font-sans">
      
      {/* Top Banner & Header */}
      <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
            <BarChart3 className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">Production Analytics & Intelligence Reports Hub</h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-blue-50 text-blue-700 font-semibold border border-blue-200">
                OEE, Yield & Traceability Suite
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Factory-wide OEE metrics, stage throughput, rejection scrap analysis & automated PDF/Excel exports.
            </p>
          </div>
        </div>

        {/* Action CTAs */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={async () => {
              const activeCat = getActiveCategoryOrNull();
              const res = await fetchApi(`/reports/export?type=job-cards${activeCat ? `&category=${activeCat}` : ''}`);
              if (!res.ok) return;
              const blob = await res.blob();
              const link = document.createElement('a');
              link.href = URL.createObjectURL(blob);
              link.download = `erp-job-cards-${new Date().toISOString().split('T')[0]}.csv`;
              link.click();
            }}
            className="bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-2xs font-semibold px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 transition-all cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <span>Export Excel Sheet</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold px-4 py-2.5 rounded-xl text-xs flex items-center gap-2 transition-all shadow-sm cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Export PDF Analytics</span>
          </button>
        </div>
      </div>

      {/* Analytics KPI Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 p-4 rounded-xl flex items-center justify-between shadow-sm">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">First Pass Yield (FPY)</p>
            <p className="text-xl font-bold text-slate-900">{overviewKpis.fpy}</p>
            <p className="text-[11px] text-emerald-600 font-semibold flex items-center gap-1">
              <ArrowUpRight className="w-3.5 h-3.5" /> Live Production Rate
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-4 rounded-xl flex items-center justify-between shadow-sm">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">Target Achievement</p>
            <p className="text-xl font-bold text-slate-900">{overviewKpis.oee}</p>
            <p className="text-[11px] text-blue-600 font-semibold flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Today vs Target
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
            <Activity className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-4 rounded-xl flex items-center justify-between shadow-sm">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">Total Monthly Output</p>
            <p className="text-xl font-bold text-slate-900">{overviewKpis.monthlyOutput}</p>
            <p className="text-[11px] text-amber-600 font-semibold flex items-center gap-1">
              <TrendingUp className="w-3.5 h-3.5" /> Live Monthly SQM
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-4 rounded-xl flex items-center justify-between shadow-sm">
          <div className="space-y-1">
            <p className="text-xs font-medium text-slate-500">Scrap Rejection Rate</p>
            <p className="text-xl font-bold text-rose-700">{overviewKpis.scrapRate}</p>
            <p className="text-[11px] text-emerald-600 font-semibold flex items-center gap-1">
              <ArrowDownRight className="w-3.5 h-3.5" /> Live Rejection Rate
            </p>
          </div>
          <div className="w-10 h-10 rounded-lg bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
            <PieChart className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Interactive Category Filter Chips Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-sm">
        
        {/* Category Chips */}
        <div className="flex items-center gap-2 overflow-x-auto w-full sm:w-auto">
          <span className="text-xs text-slate-500 font-medium whitespace-nowrap flex items-center gap-1 mr-1">
            <Filter className="w-3.5 h-3.5 text-slate-400" /> Filter Modules:
          </span>
          {[
            { id: 'ALL', label: 'All Reports (9)' },
            { id: 'QC', label: 'Quality & Yield (2)' },
            { id: 'FLOOR', label: 'Shop Floor & WIP (5)' },
            { id: 'COMMERCIAL', label: 'Commercial & Dispatch (2)' },
          ].map((cat) => {
            const isSelected = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id as any)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-medium transition-all whitespace-nowrap ${
                  isSelected
                    ? 'bg-amber-500 text-slate-950 font-bold shadow-sm'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        {/* Time Range Selector */}
        <div className="flex items-center gap-2 shrink-0">
          <Calendar className="w-4 h-4 text-slate-400" />
          <select
            value={timeRange}
            onChange={(e) => setTimeRange(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-amber-500 font-medium"
          >
            <option value="TODAY">Today's Shift</option>
            <option value="THIS_WEEK">This Week</option>
            <option value="THIS_MONTH">This Month (Q3)</option>
            <option value="YEAR">Year 2026</option>
          </select>
        </div>

      </div>

      {/* Main Report Modules Grid (8 Cards) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
        {filteredModules.map((mod) => {
          const IconComp = mod.icon;
          const style = getThemeClasses(mod.colorTheme);

          return (
            <a
              key={mod.id}
              href={mod.href}
              className={`block bg-white border border-slate-200 ${style.hoverBorder} rounded-2xl p-5 shadow-sm hover:shadow-md transition-all group flex flex-col justify-between space-y-4`}
            >
              <div className="space-y-3">
                {/* Header Badge */}
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-mono font-bold text-slate-500 uppercase tracking-wider">
                    {mod.categoryLabel}
                  </span>
                  <div className={`w-9 h-9 rounded-xl ${style.bg} ${style.border} border flex items-center justify-center ${style.text} group-hover:scale-110 transition-transform`}>
                    <IconComp className="w-5 h-5" />
                  </div>
                </div>

                {/* Title & Description */}
                <div>
                  <h2 className="text-base font-bold text-slate-900 group-hover:text-amber-600 transition-colors flex items-center justify-between">
                    <span>{mod.title}</span>
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-amber-600 transition-colors group-hover:translate-x-0.5" />
                  </h2>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    {mod.description}
                  </p>
                </div>
              </div>

              {/* Bottom Stat Bar */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                <div>
                  <span className="text-slate-400 text-[10px] font-medium block">{mod.statLabel}</span>
                  <span className="font-bold text-slate-900 font-mono text-sm">{liveStats[mod.id]?.stat || mod.liveStat}</span>
                </div>
                <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                  (liveStats[mod.id] ? liveStats[mod.id].isPositive : mod.isPositive) ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
                }`}>
                  {liveStats[mod.id]?.trend || mod.trend}
                </span>
              </div>
            </a>
          );
        })}
      </div>

      {/* Stage Yield Performance Summary Table */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 font-bold">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">Stage-Wise Throughput & Yield Efficiency</h2>
              <p className="text-xs text-slate-500">Live panel output, scrap counts, and yield percentages across manufacturing stages.</p>
            </div>
          </div>
          <span className="px-3 py-1 rounded-full text-xs font-mono bg-slate-100 text-slate-700 font-bold border border-slate-200">
            Summary Audit
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Stage Code</th>
                <th className="py-3 px-4">Manufacturing Stage</th>
                <th className="py-3 px-4 text-right">Input (PCB / SQM)</th>
                <th className="py-3 px-4 text-right">Output (PCB / SQM)</th>
                <th className="py-3 px-4 text-right">Scrap (PCB / SQM)</th>
                <th className="py-3 px-4">Yield % Efficiency</th>
                <th className="py-3 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {stagePerformance.map((stg) => (
                <tr key={stg.id || stg.name} className="hover:bg-slate-50/80 transition-colors">
                  <td className="py-3 px-4 font-mono font-bold text-slate-900">
                    <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">{stg.code}</span>
                  </td>
                  <td className="py-3 px-4 font-semibold text-slate-900">{stg.name}</td>
                  <td className="py-3 px-4 text-right font-mono text-slate-700 font-medium">
                    <div>{stg.input.toLocaleString()} pcs</div>
                    <div className="text-[10px] text-slate-500">{Number(stg.inputSqm || 0).toFixed(2)} Sqm</div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-emerald-700 font-bold">
                    <div>{stg.output.toLocaleString()} pcs</div>
                    <div className="text-[10px] text-emerald-600/80">{Number(stg.outputSqm || 0).toFixed(2)} Sqm</div>
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-rose-700 font-bold">
                    <div>{stg.scrap} pcs</div>
                    <div className="text-[10px] text-rose-600/80">{Number(stg.scrapSqm || 0).toFixed(2)} Sqm</div>
                  </td>
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <div className="w-24 h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${stg.yield === null ? 'bg-slate-200' : stg.yield >= 99 ? 'bg-emerald-500' : stg.yield >= 98 ? 'bg-blue-500' : 'bg-amber-500'}`}
                          style={{ width: `${stg.yield ?? 0}%` }}
                        />
                      </div>
                      <span className="font-mono font-bold text-slate-900">{stg.yield === null ? '—' : `${stg.yield}%`}</span>
                    </div>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                      stg.status === 'OPTIMAL'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : stg.status === 'NO DATA'
                          ? 'bg-slate-100 text-slate-500 border border-slate-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                    }`}>
                      {stg.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
}

'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { 
  DashboardHeader 
} from '@/components/dashboard/DashboardHeader';
import { 
  KpiMetricsGrid 
} from '@/components/dashboard/KpiMetricsGrid';
import { 
  ProductionTargetCard 
} from '@/components/dashboard/ProductionTargetCard';
import { 
  DeptProductionBarChart 
} from '@/components/dashboard/DeptProductionBarChart';
import { 
  DeptProductionTable 
} from '@/components/dashboard/DeptProductionTable';
import { 
  MachineBreakdownTable 
} from '@/components/dashboard/MachineBreakdownTable';
import { 
  JobHoldTable 
} from '@/components/dashboard/JobHoldTable';
import { 
  ManagementAlertsCard 
} from '@/components/dashboard/ManagementAlertsCard';
import { 
  JobMovementPipeline 
} from '@/components/dashboard/JobMovementPipeline';
import { 
  fetchLiveProductionDashboard, 
  fallbackDashboardData, 
  LiveDashboardData 
} from '@/services/dashboardService';
import { getActiveModule, ErpModuleMode } from '@/lib/active-module';

export default function LiveProductionDashboardPage() {
  const router = useRouter();

  // Redirect Stage Operators directly to Job Cards
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const stage = localStorage.getItem('assignedStage');
      if (stage && stage.toUpperCase() !== 'ALL') {
        router.replace('/job-cards');
      }
    }
  }, [router]);
  const [data, setData] = useState<LiveDashboardData>(fallbackDashboardData);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [selectedShift, setSelectedShift] = useState<string>('A Shift');
  const [activeModule, setActiveModuleState] = useState<ErpModuleMode>('ALL');
  const [selectedSFlow, setSelectedSFlow] = useState<'ALL' | 'S1' | 'S2'>('ALL');
  const [isAutoRefreshEnabled, setIsAutoRefreshEnabled] = useState<boolean>(true);
  const [lastUpdated, setLastUpdated] = useState<string>('');

  const holdDetailsRef = useRef<HTMLDivElement>(null);
  const breakdownDetailsRef = useRef<HTMLDivElement>(null);
  const fetchSeqRef = useRef<number>(0);

  // Load live data from API (sequence guard prevents stale module responses from overwriting fresh data)
  const loadDashboardData = async (shiftToUse?: string, flowToUse?: 'ALL' | 'S1' | 'S2') => {
    const seq = ++fetchSeqRef.current;
    setIsLoading(true);
    try {
      const currentMod = getActiveModule();
      setActiveModuleState(currentMod);
      const activeShift = shiftToUse || selectedShift;
      const activeFlow = currentMod === 'S' ? (flowToUse ?? selectedSFlow) : 'ALL';
      const result = await fetchLiveProductionDashboard(activeShift, activeFlow);
      if (seq !== fetchSeqRef.current) return;
      if (result) {
        setData(result);
        setSelectedShift(result.shift);
        setLastUpdated(new Date().toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }));
        setDashboardError(
          result.isFallback ? 'Live production server unavailable — showing offline/zero fallback data.' : null,
        );
      }
    } catch (err) {
      if (seq === fetchSeqRef.current) console.warn('Dashboard data refresh error:', err);
    } finally {
      if (seq === fetchSeqRef.current) setIsLoading(false);
    }
  };

  useEffect(() => {
    const initialMod = getActiveModule();
    setActiveModuleState(initialMod);
    loadDashboardData(undefined, 'ALL');
    const onModuleChange = () => {
      const nextMod = getActiveModule();
      setActiveModuleState(nextMod);
      setSelectedSFlow('ALL');
      loadDashboardData(undefined, 'ALL');
    };
    window.addEventListener('erp-module-changed', onModuleChange);
    return () => window.removeEventListener('erp-module-changed', onModuleChange);
  }, []);

  // 25-Second Auto-refresh live pulse for TV screens & shop-floor dashboards
  useEffect(() => {
    if (!isAutoRefreshEnabled) return;
    const interval = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        loadDashboardData(selectedShift, selectedSFlow);
      }
    }, 25000);
    return () => clearInterval(interval);
  }, [isAutoRefreshEnabled, selectedShift, selectedSFlow, activeModule]);

  const handleShiftChange = (newShift: string) => {
    setSelectedShift(newShift);
    loadDashboardData(newShift, selectedSFlow);
  };

  const handleSFlowChange = (newFlow: 'ALL' | 'S1' | 'S2') => {
    setSelectedSFlow(newFlow);
    loadDashboardData(selectedShift, newFlow);
  };

  const scrollToHoldDetails = () => {
    if (holdDetailsRef.current) {
      holdDetailsRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const scrollToBreakdownDetails = () => {
    if (breakdownDetailsRef.current) {
      breakdownDetailsRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const scopeBadge =
    activeModule === 'S'
      ? selectedSFlow === 'S1'
        ? 'S1 • MCPCB'
        : selectedSFlow === 'S2'
          ? 'S2 • FR-4 & CEM-I'
          : 'S Job Card'
      : activeModule === 'D'
        ? 'D Job Card'
        : activeModule === 'M'
          ? 'M Job Card • Multilayer'
          : undefined;
  const gaugeSubtitle =
    activeModule === 'S'
      ? selectedSFlow === 'S1'
        ? 'Single Side (MCPCB) • 13-stage live throughput'
        : selectedSFlow === 'S2'
          ? 'Single Side (FR-4 & CEM-I) • 14-stage live throughput'
          : 'S1 (MCPCB) + S2 (FR-4 & CEM-I) live throughput'
      : activeModule === 'M'
        ? 'Multilayer PCB (FR-4) • 28-stage live throughput'
        : undefined;
  const chartSubtitle =
    activeModule === 'S'
      ? selectedSFlow === 'S1'
        ? 'Live sqm output across S1 (MCPCB) 13 stages'
        : selectedSFlow === 'S2'
          ? 'Live sqm output across S2 (FR-4 & CEM-I) 14 stages'
          : 'Live sqm output across S1 & S2 stages'
      : activeModule === 'M'
        ? 'Live sqm output across MF-01 (Multilayer) 28 stages'
        : undefined;

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1720px] mx-auto">
      {/* 1. TOP HEADER */}
      <DashboardHeader
        shift={selectedShift}
        onShiftChange={handleShiftChange}
        onRefresh={() => loadDashboardData()}
        isLoading={isLoading}
        lastUpdated={lastUpdated}
        isAutoRefreshEnabled={isAutoRefreshEnabled}
        onToggleAutoRefresh={() => setIsAutoRefreshEnabled(prev => !prev)}
        scopeBadge={scopeBadge}
      />

      {/* S-Job Flow Filter Bar (S1 MCPCB vs S2 FR-4 & CEM-I) */}
      {activeModule === 'S' && (
        <div className="bg-white border border-emerald-200 rounded-xl p-2.5 sm:p-3 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-center gap-2 px-1">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
            <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
              S Number Process Flow View
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              { id: 'ALL' as const, label: 'All S Flows (S1 + S2)' },
              { id: 'S1' as const, label: 'S1 Flow — MCPCB (13 Stages)' },
              { id: 'S2' as const, label: 'S2 Flow — FR-4 & CEM-I (14 Stages)' },
            ]).map((tab) => {
              const isActive = selectedSFlow === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => handleSFlowChange(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer border ${
                    isActive
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {dashboardError && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between">
          <span>{dashboardError}</span>
          <button onClick={() => loadDashboardData()} className="underline cursor-pointer">Retry</button>
        </div>
      )}

      {/* 2. TOP KPI CARDS */}
      <KpiMetricsGrid
        kpis={data.kpis}
        onSelectHoldDetails={scrollToHoldDetails}
        onSelectBreakdownDetails={scrollToBreakdownDetails}
      />

      {/* 2.5 PCB & SQM ANALYSIS STRIP (Production, Rejection, Pending, WIP, Completed) */}
      <div className="bg-white border border-slate-200 rounded-xl p-3 sm:p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <h2 className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
            PCB &amp; SQM Analysis — Job Monitoring Summary
          </h2>
          {scopeBadge && (
            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold border bg-slate-50 text-slate-700 border-slate-200 uppercase">
              {scopeBadge}
            </span>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          <div className="bg-blue-50/70 border border-blue-200 rounded-lg p-2.5">
            <span className="text-[10px] font-bold text-blue-800 uppercase">Production (Month)</span>
            <div className="text-sm font-black text-blue-950 font-mono mt-0.5">
              {(data.kpis.monthProductionPcb ?? 0).toLocaleString()} PCBs
            </div>
            <div className="text-xs font-bold text-blue-700 font-mono">
              {Number(data.kpis.monthProductionSqm ?? 0).toFixed(2)} Sqm
            </div>
          </div>

          <div className="bg-rose-50/70 border border-rose-200 rounded-lg p-2.5">
            <span className="text-[10px] font-bold text-rose-800 uppercase">Rejection (Month)</span>
            <div className="text-sm font-black text-rose-950 font-mono mt-0.5">
              {(data.kpis.monthRejectionPcb ?? 0).toLocaleString()} PCBs
            </div>
            <div className="text-xs font-bold text-rose-700 font-mono">
              {Number(data.kpis.monthRejectionSqm ?? 0).toFixed(2)} Sqm
            </div>
          </div>

          <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-2.5">
            <span className="text-[10px] font-bold text-amber-800 uppercase">Pending Launch</span>
            <div className="text-sm font-black text-amber-950 font-mono mt-0.5">
              {(data.kpis.totalPendingLaunchPcb ?? 0).toLocaleString()} PCBs
            </div>
            <div className="text-xs font-bold text-amber-700 font-mono">
              {Number(data.kpis.totalPendingLaunchSqm ?? 0).toFixed(2)} Sqm
            </div>
          </div>

          <div className="bg-purple-50/70 border border-purple-200 rounded-lg p-2.5">
            <span className="text-[10px] font-bold text-purple-800 uppercase">WIP (In Progress)</span>
            <div className="text-sm font-black text-purple-950 font-mono mt-0.5">
              {(data.kpis.totalPendingWipPcb ?? 0).toLocaleString()} PCBs
            </div>
            <div className="text-xs font-bold text-purple-700 font-mono">
              {Number(data.kpis.totalPendingWipSqm ?? 0).toFixed(2)} Sqm
            </div>
          </div>

          <div className="bg-emerald-50/70 border border-emerald-200 rounded-lg p-2.5 col-span-2 sm:col-span-1">
            <span className="text-[10px] font-bold text-emerald-800 uppercase">Completed</span>
            <div className="text-sm font-black text-emerald-950 font-mono mt-0.5">
              {(data.kpis.totalCompletedPcb ?? 0).toLocaleString()} PCBs
            </div>
            <div className="text-xs font-bold text-emerald-700 font-mono">
              {Number(data.kpis.totalCompletedSqm ?? 0).toFixed(2)} Sqm
            </div>
          </div>
        </div>
      </div>

      {/* 3. SECTION C: PRODUCTION GAUGE & LIVE DEPT BAR CHART */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Today's Production vs Target Card */}
        <div className="lg:col-span-5">
          <ProductionTargetCard
            data={data.productionGauge}
            scopeBadge={scopeBadge}
            subtitle={gaugeSubtitle}
          />
        </div>

        {/* Right: Department-wise Production Bar Chart */}
        <div className="lg:col-span-7">
          <DeptProductionBarChart
            data={data.deptProductionBarChart}
            scopeBadge={scopeBadge}
            subtitle={chartSubtitle}
          />
        </div>
      </div>

      {/* 4. SECTION D: 3-COLUMN MIDDLE GRID (Tables & Alerts) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Department-wise Live Production Table (5 Columns) */}
        <div className="lg:col-span-5">
          <DeptProductionTable data={data.deptProductionTable} scopeBadge={scopeBadge} />
        </div>

        {/* Center: Live Machine Breakdown Table & Job Hold Details Table (4 Columns) */}
        <div className="lg:col-span-4 space-y-4 flex flex-col">
          <div ref={breakdownDetailsRef} className="flex-1">
            <MachineBreakdownTable data={data.machineBreakdowns} scopeBadge={scopeBadge} />
          </div>
          <div ref={holdDetailsRef} className="flex-1">
            <JobHoldTable data={data.jobHoldDetails} scopeBadge={scopeBadge} />
          </div>
        </div>

        {/* Right: Management Alerts Card (3 Columns) */}
        <div className="lg:col-span-3">
          <ManagementAlertsCard
            alerts={data.managementAlerts}
            scopeBadge={scopeBadge}
            subtitle={
              activeModule === 'S'
                ? selectedSFlow === 'S1'
                  ? 'S1 (MCPCB) 13-stage notifications'
                  : selectedSFlow === 'S2'
                    ? 'S2 (FR-4 & CEM-I) 14-stage notifications'
                    : 'S1 & S2 floor notifications'
                : activeModule === 'M'
                  ? 'MF-01 (Multilayer) 28-stage notifications'
                  : undefined
            }
          />
        </div>
      </div>

      {/* 5. SECTION E: BOTTOM PIPELINE ("Job Movement - Live Status") */}
      <JobMovementPipeline
        stages={data.pipelineStages}
        todayDispatchedSqm={data.todayDispatchedSqm}
        scopeBadge={scopeBadge}
        subtitle={
          activeModule === 'S'
            ? selectedSFlow === 'S1'
              ? 'Single Side (MCPCB) — 13-stage live movement flow'
              : selectedSFlow === 'S2'
                ? 'Single Side (FR-4 & CEM-I) — 14-stage live movement flow'
                : 'Combined S1 (MCPCB) & S2 (FR-4 & CEM-I) live movement flow'
            : activeModule === 'M'
              ? 'Multilayer PCB (FR-4) — 28-stage live movement flow (MF-01)'
              : undefined
        }
      />
    </div>
  );
}

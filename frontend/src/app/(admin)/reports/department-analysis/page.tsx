'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  BarChart3,
  Calendar,
  Clock,
  Download,
  Filter,
  Layers,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchApi } from '@/lib/utils';
import { getActiveCategoryOrNull } from '@/lib/active-module';

type ActiveSection = 'DAILY' | 'MONTHLY' | 'TIME';

function getTodayIstDate(): string {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().split('T')[0];
}

function formatDuration(minutes?: number | null): string {
  const mins = Number(minutes || 0);
  if (!Number.isFinite(mins) || mins <= 0) return '0m';
  if (mins < 1) return `${Math.round(mins * 60)}s`;
  const totalMins = Math.round(mins);
  const days = Math.floor(totalMins / 1440);
  const hrs = Math.floor((totalMins % 1440) / 60);
  const remMins = totalMins % 60;
  if (days > 0) return hrs > 0 ? `${days}d ${hrs}h` : `${days}d ${remMins}m`;
  if (hrs > 0) return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  return `${remMins}m`;
}

function formatIstStamp(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function csvCell(val: unknown): string {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
}

function downloadCsvFile(filename: string, lines: string[]) {
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function DepartmentProductionTimeAnalysisPage() {
  const todayDefault = useMemo(() => getTodayIstDate(), []);
  const [selectedDate, setSelectedDate] = useState<string>(todayDefault);
  const [selectedMonth, setSelectedMonth] = useState<string>(todayDefault.slice(0, 7));
  const [selectedDepartment, setSelectedDepartment] = useState<string>('ALL');
  const [selectedParentDept, setSelectedParentDept] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [lockedCategory, setLockedCategory] = useState<'D' | 'S' | 'M' | null>(null);

  useEffect(() => {
    const syncLock = () => {
      const cat = getActiveCategoryOrNull();
      setLockedCategory(cat);
      if (cat) setSelectedCategory(cat);
    };
    syncLock();
    window.addEventListener('erp-module-changed', syncLock);
    return () => window.removeEventListener('erp-module-changed', syncLock);
  }, []);
  const [activeTab, setActiveTab] = useState<ActiveSection>('DAILY');
  const [jobLogSearch, setJobLogSearch] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<any>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (selectedDate) params.set('date', selectedDate);
      if (selectedMonth) params.set('month', selectedMonth);
      if (selectedDepartment && selectedDepartment !== 'ALL') params.set('department', selectedDepartment);
      if (selectedParentDept && selectedParentDept !== 'ALL') params.set('parentDepartment', selectedParentDept);
      if (selectedCategory && selectedCategory !== 'ALL') params.set('category', selectedCategory);

      const res = await fetchApi(`/reports/department-production-time?${params.toString()}`);
      if (res.ok) {
        setReport(await res.json());
      } else {
        const errBody = await res.json().catch(() => null);
        const msg =
          res.status === 401
            ? 'Session expired or unauthorized (401). Please sign in again to view this report.'
            : errBody?.message || `Failed to load report (HTTP ${res.status}).`;
        setError(Array.isArray(msg) ? msg.join(', ') : String(msg));
        setReport(null);
      }
    } catch (err: any) {
      console.error('Failed to load department production & time analysis:', err);
      setError(err?.message || 'Unable to reach backend server. Please check connection and retry.');
      setReport(null);
    } finally {
      setLoading(false);
    }
  }, [selectedDate, selectedMonth, selectedDepartment, selectedParentDept, selectedCategory]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const summary = report?.summaryKpis || {};
  const filtersApplied = report?.filtersApplied || {};
  const dailyDepartments: any[] = Array.isArray(report?.dailyDepartments) ? report.dailyDepartments : [];
  const monthlyDepartments: any[] = Array.isArray(report?.monthlyDepartments) ? report.monthlyDepartments : [];
  const monthlyDateWise: any[] = Array.isArray(report?.monthlyDateWise) ? report.monthlyDateWise : [];
  const jobCardTimeLogs: any[] = Array.isArray(report?.jobCardTimeLogs) ? report.jobCardTimeLogs : [];
  const filterDepts: any[] = Array.isArray(report?.filterOptions?.departments) ? report.filterOptions.departments : [];
  const filterParentDepts: string[] = Array.isArray(report?.filterOptions?.parentDepartments)
    ? report.filterOptions.parentDepartments
    : [];

  // Reset selected stage filter if it no longer exists under the newly selected Flow / Group
  useEffect(() => {
    if (selectedDepartment === 'ALL' || filterDepts.length === 0) return;
    const stillExists = filterDepts.some((d) => d.stageId === selectedDepartment);
    if (!stillExists) {
      setSelectedDepartment('ALL');
    }
  }, [filterDepts, selectedDepartment]);

  const filteredJobTimeLogs = useMemo(() => {
    if (!jobLogSearch.trim()) return jobCardTimeLogs;
    const q = jobLogSearch.toLowerCase();
    return jobCardTimeLogs.filter(
      (item) =>
        String(item.jobCardNo || '').toLowerCase().includes(q) ||
        String(item.subJobCardNo || '').toLowerCase().includes(q) ||
        String(item.departmentName || '').toLowerCase().includes(q) ||
        String(item.parentDepartment || '').toLowerCase().includes(q),
    );
  }, [jobCardTimeLogs, jobLogSearch]);

  const activeDailyChartData = useMemo(() => {
    const withData = dailyDepartments.filter(
      (d) => d.todaySqm > 0 || d.yesterdaySqm > 0 || d.selectedDateSqm > 0,
    );
    const source = withData.length > 0 ? withData : dailyDepartments.slice(0, 12);
    return source.map((d) => ({
      name: d.shortCode || d.departmentName.slice(0, 8),
      fullName: d.departmentName,
      Today: d.todaySqm,
      Yesterday: d.yesterdaySqm,
      SelectedDate: d.selectedDateSqm,
    }));
  }, [dailyDepartments]);

  const monthlyTrendChartData = useMemo(() => {
    return monthlyDateWise.map((row) => ({
      day: String(row.day).padStart(2, '0'),
      date: row.date,
      Sqm: row.totalSqm,
      PCBs: row.totalPcb,
    }));
  }, [monthlyDateWise]);

  const monthlyTimeChartData = useMemo(() => {
    const withTime = monthlyDepartments.filter((d) => d.jobsProcessedCount > 0);
    const source = withTime.length > 0 ? withTime : monthlyDepartments.slice(0, 12);
    return source.map((d) => ({
      name: d.shortCode || d.departmentName.slice(0, 8),
      fullName: d.departmentName,
      MinMins: d.minMinutes,
      AvgMins: d.avgMinutes,
      MaxMins: d.maxMinutes,
    }));
  }, [monthlyDepartments]);

  const activeMatrixDepartments = useMemo(() => {
    const nonZero = monthlyDepartments.filter((d) => d.monthlyTotalSqm > 0);
    return nonZero.length > 0 ? nonZero : monthlyDepartments;
  }, [monthlyDepartments]);

  const exportCsv = () => {
    if (!report) return;
    let lines: string[] = [];
    let filename = `department_analysis_${selectedMonth}.csv`;

    if (activeTab === 'DAILY') {
      filename = `daily_department_production_${selectedDate}.csv`;
      lines = [
        'Department,Parent Group,Today Sqm,Yesterday Sqm,Selected Date Sqm,Variance Today vs Yest Sqm,Today PCBs,Yesterday PCBs,Selected Date PCBs',
        ...dailyDepartments.map(
          (d) =>
            `${csvCell(d.stageName || d.departmentName)},${csvCell(d.parentDepartment)},${d.todaySqm},${d.yesterdaySqm},${d.selectedDateSqm},${d.varianceVsYesterdaySqm ?? 0},${d.todayPcb},${d.yesterdayPcb},${d.selectedDatePcb}`,
        ),
      ];
    } else if (activeTab === 'MONTHLY') {
      filename = `monthly_department_production_${selectedMonth}.csv`;
      lines = [
        'Department,Parent Group,Monthly Total Sqm,Avg Daily Sqm,Active Days Avg Sqm,Active Days,Monthly Total PCBs,Lots Processed',
        ...monthlyDepartments.map(
          (d) =>
            `${csvCell(d.stageName || d.departmentName)},${csvCell(d.parentDepartment)},${d.monthlyTotalSqm},${d.avgDailySqm},${d.avgActiveDaySqm},${d.activeDaysCount},${d.monthlyTotalPcb},${d.monthlyLots}`,
        ),
      ];
    } else {
      filename = `department_processing_time_${selectedMonth}.csv`;
      lines = [
        'Department,Parent Group,Jobs Processed,Min Time (Mins),Avg Time (Mins),Max Time (Mins),Min Formatted,Avg Formatted,Max Formatted',
        ...monthlyDepartments.map(
          (d) =>
            `${csvCell(d.stageName || d.departmentName)},${csvCell(d.parentDepartment)},${d.jobsProcessedCount},${d.minMinutes},${d.avgMinutes},${d.maxMinutes},${csvCell(formatDuration(d.minMinutes))},${csvCell(formatDuration(d.avgMinutes))},${csvCell(formatDuration(d.maxMinutes))}`,
        ),
      ];
    }

    downloadCsvFile(filename, lines);
  };

  const exportMatrixCsv = () => {
    if (!report || monthlyDateWise.length === 0) return;
    const header = [
      'Date',
      'Unique Job Sqm',
      'Peak Stage Sqm',
      'All-Stage Sum Sqm',
      ...activeMatrixDepartments.map((d) => csvCell(d.stageName || d.departmentName)),
    ].join(',');
    const rows = monthlyDateWise.map((dayRow) => {
      const cells = activeMatrixDepartments.map((d) =>
        Number(dayRow.departmentsByStageId?.[d.stageId] ?? dayRow.departments?.[d.departmentName] ?? 0).toFixed(2),
      );
      return [
        csvCell(dayRow.date),
        Number(dayRow.uniqueJobSqm ?? 0).toFixed(2),
        Number(dayRow.peakStageSqm ?? 0).toFixed(2),
        Number(dayRow.totalSqm ?? 0).toFixed(2),
        ...cells,
      ].join(',');
    });
    downloadCsvFile(`monthly_matrix_${selectedMonth}.csv`, [header, ...rows]);
  };

  const exportTimeLogsCsv = () => {
    if (!report || filteredJobTimeLogs.length === 0) return;
    const lines = [
      'Job Card No,Sub Job Card No,Flow,Stage,Parent Group,IN Time (IST),OUT Time (IST),Duration (Mins),Duration Formatted,PCBs,Sqm,IN Estimated',
      ...filteredJobTimeLogs.map((log) =>
        [
          csvCell(log.jobCardNo),
          csvCell(log.subJobCardNo),
          csvCell(log.category),
          csvCell(log.stageName),
          csvCell(log.parentDepartment),
          csvCell(formatIstStamp(log.inTime)),
          csvCell(formatIstStamp(log.outTime)),
          Number(log.durationMinutes || 0).toFixed(2),
          csvCell(formatDuration(log.durationMinutes)),
          Number(log.qtyPcb || 0),
          Number(log.areaSqm || 0).toFixed(2),
          log.isEstimatedInTime ? 'YES' : 'NO',
        ].join(','),
      ),
    ];
    downloadCsvFile(`job_card_in_out_logs_${selectedMonth}.csv`, lines);
  };

  return (
    <div className="space-y-5 p-4 sm:p-6 max-w-[1600px] mx-auto pb-20 bg-slate-100 min-h-screen text-slate-900 font-sans">
      {/* Header */}
      <div className="bg-white border border-slate-200 p-5 sm:p-6 rounded-2xl shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link
            href="/reports"
            className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-200 transition-colors shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                Department-Wise Production &amp; Time Analysis Report
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-emerald-50 text-emerald-700 font-bold border border-emerald-200">
                AUTO ERP IN/OUT ANALYTICS
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Daily (Today / Yesterday / Any Date) Sqm output, Monthly Date-Wise &amp; Average Production, and IN → OUT Job Card Processing Time (Min / Max / Avg).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={loadReport}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition-all inline-flex items-center gap-2 shadow-2xs cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={exportCsv}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition-all inline-flex items-center gap-2 shadow-sm cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
        <div className="flex items-center gap-2 text-xs font-extrabold text-slate-700 uppercase tracking-wider">
          <Filter className="w-3.5 h-3.5 text-amber-600" />
          <span>Date, Month &amp; Department Filters</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              Selected Date (Daily Comparison)
            </label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                const nextDate = e.target.value || todayDefault;
                setSelectedDate(nextDate);
                if (nextDate && /^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
                  setSelectedMonth(nextDate.slice(0, 7));
                }
              }}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              Selected Month (Monthly &amp; Time Analysis)
            </label>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value || todayDefault.slice(0, 7))}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              Department / Process Stage
            </label>
            <select
              value={selectedDepartment}
              onChange={(e) => setSelectedDepartment(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="ALL">All Departments / Stages</option>
              {filterDepts.map((d) => (
                <option key={d.stageId} value={d.stageId}>
                  {d.stageName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              Department Group
            </label>
            <select
              value={selectedParentDept}
              onChange={(e) => setSelectedParentDept(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="ALL">All Groups</option>
              {filterParentDepts.map((pd) => (
                <option key={pd} value={pd}>
                  {pd}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">
              {lockedCategory ? 'Job Flow Category' : 'Job Flow Category (D / S / M)'}
            </label>
            <select
              value={selectedCategory}
              disabled={Boolean(lockedCategory)}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-blue-500 cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed"
            >
              {lockedCategory ? (
                <option value={lockedCategory}>
                  {lockedCategory === 'D' ? 'D Number (Double Sided)' : lockedCategory === 'S' ? 'S Number (Single Sided)' : 'M Number (Multilayer)'}
                </option>
              ) : (
                <>
                  <option value="ALL">All Flows (D / S / M)</option>
                  <option value="D">D Number (Double Sided)</option>
                  <option value="S">S Number (Single Sided)</option>
                  <option value="M">M Number (Multilayer)</option>
                </>
              )}
            </select>
          </div>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs font-bold">
            Unable to load report data: <span className="font-normal">{error}</span>
          </div>
          <button
            type="button"
            onClick={loadReport}
            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Top KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase">Today Peak Stage</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 font-mono mt-1">
            {(summary.todayPeakStageSqm ?? summary.todayTotalSqm ?? 0).toLocaleString()} <span className="text-xs font-bold text-slate-500">Sqm</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-mono">
            {filtersApplied.todayKey || todayDefault} · All-Stage: {(summary.todayTotalSqm || 0).toLocaleString()}
          </div>
        </div>

        <div className="bg-white border border-slate-200 p-4 rounded-2xl shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-500 uppercase">Yesterday Peak Stage</span>
            <Calendar className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 font-mono mt-1">
            {(summary.yesterdayPeakStageSqm ?? summary.yesterdayTotalSqm ?? 0).toLocaleString()} <span className="text-xs font-bold text-slate-500">Sqm</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1 font-mono">
            {filtersApplied.yesterdayKey || 'Yesterday'} · All-Stage: {(summary.yesterdayTotalSqm || 0).toLocaleString()}
          </div>
        </div>

        <div className="bg-white border border-amber-200 p-4 rounded-2xl shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-amber-800 uppercase">Selected Date Peak</span>
            <Zap className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-amber-950 font-mono mt-1">
            {(summary.selectedDatePeakStageSqm ?? summary.selectedDateTotalSqm ?? 0).toLocaleString()} <span className="text-xs font-bold text-amber-700">Sqm</span>
          </div>
          <div className="text-[11px] text-amber-700 mt-1 font-mono">
            {filtersApplied.selectedDateKey || selectedDate} · All-Stage: {(summary.selectedDateTotalSqm || 0).toLocaleString()}
          </div>
        </div>

        <div className="bg-white border border-emerald-200 p-4 rounded-2xl shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-emerald-800 uppercase">Monthly Unique Sqm</span>
            <BarChart3 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-950 font-mono mt-1">
            {(summary.monthlyUniqueJobSqm ?? summary.monthlyTotalSqm ?? 0).toLocaleString()} <span className="text-xs font-bold text-emerald-700">Sqm</span>
          </div>
          <div className="text-[11px] text-emerald-700 mt-1 font-bold font-mono">
            {filtersApplied.isFutureMonth
              ? 'Future month'
              : `Avg: ${summary.monthlyUniqueAvgDailySqm ?? summary.monthlyAvgDailySqm ?? 0}/d · Pass: ${(summary.monthlyTotalSqm || 0).toLocaleString()}`}
          </div>
        </div>

        <div className="bg-white border border-indigo-200 p-4 rounded-2xl shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-indigo-800 uppercase">Monthly Avg IN → OUT</span>
            <Clock className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-indigo-950 font-mono mt-1">
            {formatDuration(summary.overallAvgMinutes)}
          </div>
          <div className="text-[11px] text-indigo-700 mt-1 truncate">
            {summary.totalTimeSamples || 0} movements analyzed
          </div>
        </div>
      </div>

      {/* Section Switcher Tabs */}
      <div className="bg-white border border-slate-200 rounded-2xl p-2 shadow-sm flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('DAILY')}
          className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'DAILY'
              ? 'bg-slate-900 text-white shadow-xs'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <Calendar className="w-4 h-4" />
          <span>1. Daily Production (Today / Yesterday / Any Date)</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('MONTHLY')}
          className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'MONTHLY'
              ? 'bg-emerald-600 text-white shadow-xs'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>2. Monthly Production (Date-Wise &amp; Average)</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('TIME')}
          className={`px-4 py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer flex items-center gap-2 ${
            activeTab === 'TIME'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <Clock className="w-4 h-4" />
          <span>3. Job Card Processing Time (Min / Max / Avg)</span>
        </button>
      </div>

      {/* TAB 1: DAILY PRODUCTION */}
      {activeTab === 'DAILY' && (
        <div className="space-y-5">
          {/* Graph: Daily Department Comparison */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-slate-900">
                  Department-Wise Daily Production Comparison (Sqm)
                </h2>
                <p className="text-xs text-slate-500">
                  Today ({filtersApplied.todayKey}) vs Yesterday ({filtersApplied.yesterdayKey}) vs Selected Date ({filtersApplied.selectedDateKey})
                </p>
              </div>
            </div>
            <div className="h-[320px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activeDailyChartData} margin={{ top: 10, right: 20, left: 0, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} unit=" m²" />
                  <Tooltip
                    formatter={(val: any) => [`${Number(val || 0).toFixed(2)} Sqm`, '']}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName || ''}
                  />
                  <Legend />
                  <Bar dataKey="Today" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Yesterday" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="SelectedDate" name={`Selected (${selectedDate})`} fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Table: Daily Department Breakdown */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900">
                Daily Department-Wise Production (Sqm &amp; PCBs)
              </h3>
              <span className="text-xs font-mono text-slate-500">
                {dailyDepartments.length} Departments
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-mono uppercase text-slate-600">
                    <th className="py-3 px-4">Department / Stage</th>
                    <th className="py-3 px-4">Group</th>
                    <th className="py-3 px-4 text-right">Today (Sqm)</th>
                    <th className="py-3 px-4 text-right">Yesterday (Sqm)</th>
                    <th className="py-3 px-4 text-right">Selected Date (Sqm)</th>
                    <th className="py-3 px-4 text-right">Variance (Today vs Yest)</th>
                    <th className="py-3 px-4 text-right">Today / Sel PCBs</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400">Loading daily production data...</td>
                    </tr>
                  ) : dailyDepartments.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-slate-400">No departments found for selected filters.</td>
                    </tr>
                  ) : (
                    dailyDepartments.map((d) => {
                      const v = Number(d.varianceVsYesterdaySqm || 0);
                      return (
                        <tr key={d.stageId} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3 px-4 font-bold text-slate-900">{d.stageName}</td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[11px]">
                              {d.parentDepartment}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-black text-emerald-700">
                            {d.todaySqm.toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold text-blue-700">
                            {d.yesterdaySqm.toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-black text-amber-700">
                            {d.selectedDateSqm.toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold">
                            <span className={`inline-flex items-center gap-1 ${v >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                              {v >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                              {v >= 0 ? `+${v.toFixed(2)}` : v.toFixed(2)}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-slate-700">
                            {d.todayPcb.toLocaleString()} / {d.selectedDatePcb.toLocaleString()}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: MONTHLY PRODUCTION */}
      {activeTab === 'MONTHLY' && (
        <div className="space-y-5">
          {/* Graph: Monthly Date-Wise Output */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
            <div>
              <h2 className="text-sm font-black text-slate-900">
                Monthly Date-Wise Production Trend ({selectedMonth})
              </h2>
              <p className="text-xs text-slate-500">
                Day-by-day total Sqm output across {selectedDepartment === 'ALL' ? 'all departments' : 'selected department'}
              </p>
            </div>
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyTrendChartData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} unit=" m²" />
                  <Tooltip
                    formatter={(val: any) => [`${Number(val || 0).toFixed(2)} Sqm`, 'Production']}
                    labelFormatter={(_, payload) => `Date: ${payload?.[0]?.payload?.date || ''}`}
                  />
                  <Bar dataKey="Sqm" fill="#059669" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Department Monthly Totals & Daily Averages */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="text-sm font-black text-slate-900">
                Monthly Department Total &amp; Average Daily Production ({selectedMonth})
              </h3>
              <span className="text-xs font-mono text-slate-500">
                {filtersApplied.isFutureMonth
                  ? 'Future Month (No Elapsed Days)'
                  : `Elapsed Days in Month: ${filtersApplied.elapsedDaysInMonth ?? 0}`}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-mono uppercase text-slate-600">
                    <th className="py-3 px-4">Department / Stage</th>
                    <th className="py-3 px-4">Group</th>
                    <th className="py-3 px-4 text-right">Monthly Total (Sqm)</th>
                    <th className="py-3 px-4 text-right">Avg Daily (Sqm/Day)</th>
                    <th className="py-3 px-4 text-right">Working-Day Avg (Sqm)</th>
                    <th className="py-3 px-4 text-right">Active Days</th>
                    <th className="py-3 px-4 text-right">Monthly PCBs</th>
                    <th className="py-3 px-4 text-right">Lots</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlyDepartments.map((d) => (
                    <tr key={d.stageId} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-bold text-slate-900">{d.stageName}</td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[11px]">
                          {d.parentDepartment}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-black text-emerald-700">
                        {d.monthlyTotalSqm.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-blue-700">
                        {d.avgDailySqm.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-indigo-700">
                        {d.avgActiveDaySqm.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-700">{d.activeDaysCount}</td>
                      <td className="py-3 px-4 text-right font-mono text-slate-700">
                        {d.monthlyTotalPcb.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono text-slate-700">{d.monthlyLots}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Date-Wise & Department-Wise Production Matrix */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Date-Wise × Department-Wise Monthly Production Matrix (Sqm)
                </h3>
                <p className="text-xs text-slate-500">
                  Every date of {selectedMonth} with department-wise output in Sqm
                </p>
              </div>
              <button
                type="button"
                onClick={exportMatrixCsv}
                disabled={monthlyDateWise.length === 0}
                className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Matrix CSV</span>
              </button>
            </div>
            <div className="overflow-x-auto max-h-[520px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-900 text-white font-mono text-[10px] uppercase">
                  <tr>
                    <th className="py-3 px-3 whitespace-nowrap sticky left-0 bg-slate-900 z-20">Date</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Unique Job (Sqm)</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">Peak Stage (Sqm)</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">All-Stage Sum</th>
                    {activeMatrixDepartments.map((d) => (
                      <th key={d.stageId} className="py-3 px-3 text-right whitespace-nowrap">
                        {d.stageName || d.departmentName}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {monthlyDateWise.map((dayRow) => (
                    <tr
                      key={dayRow.date}
                      className={dayRow.totalSqm > 0 ? 'bg-white hover:bg-emerald-50/40' : 'bg-slate-50/60 text-slate-400'}
                    >
                      <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap sticky left-0 bg-inherit">
                        {dayRow.date}
                      </td>
                      <td className="py-2.5 px-3 text-right font-black text-emerald-700 whitespace-nowrap">
                        {Number(dayRow.uniqueJobSqm ?? 0).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-blue-700 whitespace-nowrap">
                        {Number(dayRow.peakStageSqm ?? 0).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold text-slate-600 whitespace-nowrap">
                        {Number(dayRow.totalSqm || 0).toFixed(2)}
                      </td>
                      {activeMatrixDepartments.map((d) => {
                        const val = Number(
                          dayRow.departmentsByStageId?.[d.stageId] ??
                            dayRow.departments?.[d.departmentName] ??
                            0,
                        );
                        return (
                          <td key={d.stageId} className="py-2.5 px-3 text-right whitespace-nowrap">
                            {val > 0 ? (
                              <span className="font-bold text-slate-900">{val.toFixed(2)}</span>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: JOB CARD PROCESSING TIME (IN -> OUT) */}
      {activeTab === 'TIME' && (
        <div className="space-y-5">
          {/* Fastest / Slowest Highlight */}
          {(summary.fastestDepartment || summary.slowestDepartment) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {summary.fastestDepartment && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-emerald-700 uppercase">Fastest Avg Department</span>
                    <div className="text-base font-black text-emerald-950 mt-0.5">
                      {summary.fastestDepartment.departmentName}
                    </div>
                  </div>
                  <span className="text-xl font-black font-mono text-emerald-700">
                    {formatDuration(summary.fastestDepartment.avgMinutes)}
                  </span>
                </div>
              )}
              {summary.slowestDepartment && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-amber-800 uppercase">Bottleneck / Highest Avg Time</span>
                    <div className="text-base font-black text-amber-950 mt-0.5">
                      {summary.slowestDepartment.departmentName}
                    </div>
                  </div>
                  <span className="text-xl font-black font-mono text-amber-800">
                    {formatDuration(summary.slowestDepartment.avgMinutes)}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Graph: Min / Avg / Max Processing Time */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
            <div>
              <h2 className="text-sm font-black text-slate-900">
                Monthly Job Card Processing Time by Department (IN → OUT Minutes)
              </h2>
              <p className="text-xs text-slate-500">
                Minimum, Average &amp; Maximum time taken per Job Card in each department ({selectedMonth})
              </p>
            </div>
            <div className="h-[320px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyTimeChartData} margin={{ top: 10, right: 20, left: 0, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} unit="m" />
                  <Tooltip
                    formatter={(val: any, name: any) => [formatDuration(Number(val || 0)), name]}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName || ''}
                  />
                  <Legend />
                  <Bar dataKey="MinMins" name="Min Time" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="AvgMins" name="Avg Time" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="MaxMins" name="Max Time" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Summary Table: Min / Max / Avg Time per Department */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200">
              <h3 className="text-sm font-black text-slate-900">
                Department-Wise Monthly Job Card Processing Time Summary ({selectedMonth})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-mono uppercase text-slate-600">
                    <th className="py-3 px-4">Department / Stage</th>
                    <th className="py-3 px-4">Group</th>
                    <th className="py-3 px-4 text-right">Jobs Processed</th>
                    <th className="py-3 px-4 text-right">Minimum Time</th>
                    <th className="py-3 px-4 text-right">Average Time</th>
                    <th className="py-3 px-4 text-right">Maximum Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlyDepartments.map((d) => (
                    <tr key={d.stageId} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-bold text-slate-900">{d.stageName}</td>
                      <td className="py-3 px-4">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[11px]">
                          {d.parentDepartment}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-800">
                        {d.jobsProcessedCount}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-emerald-700">
                        {d.jobsProcessedCount > 0 ? formatDuration(d.minMinutes) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-black text-indigo-700">
                        {d.jobsProcessedCount > 0 ? formatDuration(d.avgMinutes) : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-rose-700">
                        {d.jobsProcessedCount > 0 ? formatDuration(d.maxMinutes) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Drill-down: Individual Job Card IN -> OUT Log */}
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  Job Card IN → OUT Processing Time Log ({selectedMonth})
                </h3>
                <p className="text-xs text-slate-500">
                  Exact IN and OUT timestamps derived automatically from ERP StageMovementLog
                  {report?.timeLogsTruncated
                    ? ` (showing latest ${jobCardTimeLogs.length} of ${report.totalTimeLogsCount} records)`
                    : ` (${filteredJobTimeLogs.length} records)`}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                <div className="relative w-full sm:w-64">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={jobLogSearch}
                    onChange={(e) => setJobLogSearch(e.target.value)}
                    placeholder="Search Job Card No or Department..."
                    className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={exportTimeLogsCsv}
                  disabled={filteredJobTimeLogs.length === 0}
                  className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export Logs CSV</span>
                </button>
              </div>
            </div>
            <div className="overflow-x-auto max-h-[460px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[11px] font-mono uppercase text-slate-600">
                  <tr>
                    <th className="py-3 px-4">Job Card No</th>
                    <th className="py-3 px-4">Flow</th>
                    <th className="py-3 px-4">Department / Stage</th>
                    <th className="py-3 px-4">IN Time</th>
                    <th className="py-3 px-4">OUT Time</th>
                    <th className="py-3 px-4 text-right">Duration</th>
                    <th className="py-3 px-4 text-right">Sqm</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredJobTimeLogs.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-400">
                        No IN → OUT processing time records found for {selectedMonth}.
                      </td>
                    </tr>
                  ) : (
                    filteredJobTimeLogs.map((log, i) => (
                      <tr key={`${log.subJobCardNo}-${log.stageId}-${i}`} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 font-mono font-bold text-slate-900">{log.subJobCardNo}</td>
                        <td className="py-2.5 px-4">
                          <span className="px-2 py-0.5 rounded bg-slate-100 font-mono font-bold text-[10px]">
                            {log.category}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-slate-800">{log.stageName}</td>
                        <td className="py-2.5 px-4 font-mono text-slate-600">
                          {formatIstStamp(log.inTime)}
                          {log.isEstimatedInTime && (
                            <span
                              className="ml-1 px-1 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-bold"
                              title="No INITIAL_LAUNCH log found; estimated from job/sub-card creation timestamp"
                            >
                              est
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-600">{formatIstStamp(log.outTime)}</td>
                        <td className="py-2.5 px-4 text-right font-mono font-black text-indigo-700">
                          {formatDuration(log.durationMinutes)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700">
                          {Number(log.areaSqm || 0).toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

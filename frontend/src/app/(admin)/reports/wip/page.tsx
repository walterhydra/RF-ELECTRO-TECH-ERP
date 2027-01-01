'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Layers, Download, RefreshCw, ArrowLeft } from 'lucide-react';
import { fetchApi } from '@/lib/utils';
import { getActiveCategoryOrNull } from '@/lib/active-module';

type FlowFilter = 'ALL' | 'D' | 'S' | 'M';

export default function WipReportPage() {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [category, setCategory] = useState<FlowFilter>('ALL');
  const [lockedCategory, setLockedCategory] = useState<'D' | 'S' | 'M' | null>(null);

  useEffect(() => {
    const syncLock = () => {
      const cat = getActiveCategoryOrNull();
      setLockedCategory(cat);
      setCategory(cat || 'ALL');
    };
    syncLock();
    window.addEventListener('erp-module-changed', syncLock);
    return () => window.removeEventListener('erp-module-changed', syncLock);
  }, []);

  const fetchReport = useCallback(async (targetCat: FlowFilter = category) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = targetCat !== 'ALL' ? `?category=${targetCat}` : '';
      const res = await fetchApi(`/reports/wip${qs}`);
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json)) setData(json);
        else if (json && Array.isArray(json.data)) setData(json.data);
        else setData([]);
      } else {
        setData([]);
        setErrorMsg(`Failed to load WIP report (HTTP ${res.status}).`);
      }
    } catch (error) {
      console.error(error);
      setData([]);
      setErrorMsg('Unable to reach server. Please check your connection.');
    } finally {
      setLoading(false);
    }
  }, [category]);

  useEffect(() => {
    fetchReport(category);
  }, [category, fetchReport]);

  const exportCsv = () => {
    if (!Array.isArray(data) || data.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Stage Code', 'Stage Name', 'WIP Quantity (PCS)', 'Area (Sqm)', 'Sub-Job Lots', 'D Lots', 'S Lots', 'M Lots'];
    const csvContent = [
      headers.join(','),
      ...data.map((r) => [
        esc(r.stageCode || ''),
        esc(r.stageName || ''),
        Number(r.wipQty ?? r.totalQty ?? 0),
        Number(r.areaSqm ?? 0).toFixed(2),
        Number(r.subJobCardsCount ?? r.totalLots ?? 0),
        Number(r.categoryCounts?.D ?? 0),
        Number(r.categoryCounts?.S ?? 0),
        Number(r.categoryCounts?.M ?? 0),
      ].join(',')),
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `wip_report_${category.toLowerCase()}_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const safeData = Array.isArray(data) ? data : [];

  return (
    <div className="space-y-6 p-6 max-w-[1400px] mx-auto pb-16 bg-slate-100 min-h-screen text-slate-900 font-sans">
      <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <a href="/reports" className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-200 transition-colors shrink-0">
            <ArrowLeft className="w-5 h-5" />
          </a>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">Pending Stage WIP Monitor Report</h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-cyan-50 text-cyan-700 font-semibold border border-cyan-200">
                Stage Density Audit (D / S / M)
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">Real-time work-in-progress quantity & lot count across all D, S, and M manufacturing stages.</p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
            {(lockedCategory ? [lockedCategory] : (['ALL', 'D', 'S', 'M'] as FlowFilter[])).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setCategory(f)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  category === f
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {f === 'ALL' ? 'All (D+S+M)' : `${f}`}
              </button>
            ))}
          </div>
          <button onClick={() => fetchReport(category)} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-2 shadow-2xs cursor-pointer">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button onClick={exportCsv} className="px-4 py-2 bg-cyan-600 hover:bg-cyan-700 text-white font-bold rounded-xl text-xs transition-all inline-flex items-center gap-2 shadow-sm cursor-pointer">
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-xl text-xs font-semibold flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={() => fetchReport(category)} className="underline cursor-pointer">Retry</button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-cyan-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-cyan-700 uppercase font-mono">Total WIP PCBs</div>
          <div className="text-lg font-black text-cyan-950 font-mono mt-0.5">
            {safeData.reduce((s, r) => s + Number(r.wipQty ?? r.totalQty ?? 0), 0).toLocaleString()} PCBs
          </div>
        </div>
        <div className="bg-white border border-emerald-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-emerald-700 uppercase font-mono">Total WIP Area (SQM)</div>
          <div className="text-lg font-black text-emerald-950 font-mono mt-0.5">
            {safeData.reduce((s, r) => s + Number(r.areaSqm ?? 0), 0).toFixed(2)} Sqm
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase font-mono">Total Active Lots</div>
          <div className="text-lg font-black text-slate-900 font-mono mt-0.5">
            {safeData.reduce((s, r) => s + Number(r.subJobCardsCount ?? r.totalLots ?? 0), 0).toLocaleString()} Lots
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-4 whitespace-nowrap">Stage Code</th>
                <th className="py-3.5 px-4">Stage Name</th>
                <th className="py-3.5 px-4 text-center">Flow Split (D / S / M)</th>
                <th className="py-3.5 px-4 text-right">WIP Quantity</th>
                <th className="py-3.5 px-4 text-right">Area (Sqm)</th>
                <th className="py-3.5 px-4 text-right">Sub-Job Lots</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <RefreshCw className="w-6 h-6 animate-spin text-cyan-500 mx-auto mb-2" />
                    <p className="font-medium text-xs">Loading WIP report data...</p>
                  </td>
                </tr>
              ) : safeData.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <Layers className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="font-medium text-sm">No WIP data found.</p>
                  </td>
                </tr>
              ) : (
                safeData.map((row: any, i: number) => {
                  const qty = Number(row.wipQty ?? row.totalQty ?? 0);
                  const lots = Number(row.subJobCardsCount ?? row.totalLots ?? 0);
                  const dCnt = Number(row.categoryCounts?.D ?? 0);
                  const sCnt = Number(row.categoryCounts?.S ?? 0);
                  const mCnt = Number(row.categoryCounts?.M ?? 0);
                  return (
                    <tr key={`${row.stageCode || 'STG'}-${i}`} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200">{row.stageCode || 'STG'}</span>
                      </td>
                      <td className="py-3.5 px-4 font-semibold text-slate-900">{row.stageName}</td>
                      <td className="py-3.5 px-4 text-center font-mono whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 text-[10px] font-bold">
                          <span className={`px-1.5 py-0.5 rounded ${dCnt > 0 ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'text-slate-300'}`}>D:{dCnt}</span>
                          <span className={`px-1.5 py-0.5 rounded ${sCnt > 0 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'text-slate-300'}`}>S:{sCnt}</span>
                          <span className={`px-1.5 py-0.5 rounded ${mCnt > 0 ? 'bg-purple-50 text-purple-700 border border-purple-200' : 'text-slate-300'}`}>M:{mCnt}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-cyan-700">{qty.toLocaleString()} pcs</td>
                      <td className="py-3.5 px-4 text-right font-mono font-semibold text-emerald-700">{Number(row.areaSqm ?? 0).toFixed(2)} Sqm</td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900">{lots} Lots</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

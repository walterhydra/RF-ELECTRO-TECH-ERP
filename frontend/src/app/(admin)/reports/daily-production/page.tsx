'use client';

import React, { useEffect, useState } from 'react';
import { Calendar, Download, RefreshCw, ArrowLeft, TrendingUp, Cpu } from 'lucide-react';
import { getApiBaseUrl, fetchApi } from '@/lib/utils';

export default function DailyProductionPage() {
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchReport = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchApi('/reports/daily-production');
      if (res.ok) {
        const json = await res.json();
        if (Array.isArray(json)) setData(json);
        else if (json && Array.isArray(json.data)) setData(json.data);
        else setData([]);
      } else {
        setData([]);
        setErrorMsg(`Failed to load daily production report (HTTP ${res.status}).`);
      }
    } catch (error) {
      console.error(error);
      setData([]);
      setErrorMsg('Unable to reach server. Please check your connection.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport();
    const handleModuleChange = () => fetchReport();
    window.addEventListener('erp-module-changed', handleModuleChange);
    return () => window.removeEventListener('erp-module-changed', handleModuleChange);
  }, []);

  const exportCsv = () => {
    if (!Array.isArray(data) || data.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Date', 'Process Stage', 'Received (PCS)', 'Received (SQM)', 'Processed (PCS)', 'Processed (SQM)', 'Forwarded (PCS)', 'Forwarded (SQM)', 'Rejected (PCS)', 'Rejected (SQM)'];
    const csvContent = [
      headers.map(esc).join(','),
      ...data.map((r) =>
        [
          r.date || '',
          r.stageName || '',
          r.qtyReceived || 0,
          Number(r.sqmReceived || 0).toFixed(3),
          r.qtyProcessed || 0,
          Number(r.sqmProcessed || 0).toFixed(3),
          r.qtyForwarded || 0,
          Number(r.sqmForwarded || 0).toFixed(3),
          r.qtyRejected || 0,
          Number(r.sqmRejected || 0).toFixed(3),
        ]
          .map(esc)
          .join(','),
      ),
    ].join('\n');
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `daily_production_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
  };

  const safeData = Array.isArray(data) ? data : [];

  return (
    <div className="space-y-6 p-6 max-w-[1400px] mx-auto pb-16 bg-slate-100 min-h-screen text-slate-900 font-sans">
      <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <a
            href="/reports"
            className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-200 transition-colors shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </a>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">Daily Production Output Report</h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-emerald-50 text-emerald-700 font-semibold border border-emerald-200">
                Shift Output Audit
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Daily panel processing throughput, stage-wise productivity & scrap loss metrics.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={fetchReport}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-2 shadow-2xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            onClick={exportCsv}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs transition-all inline-flex items-center gap-2 shadow-sm"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-xl text-xs font-semibold flex items-center justify-between">
          <span>{errorMsg}</span>
          <button onClick={fetchReport} className="underline cursor-pointer">Retry</button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase font-mono">Total Received</div>
          <div className="text-base font-black text-slate-900 font-mono mt-0.5">{safeData.reduce((s, r) => s + Number(r.qtyReceived || 0), 0).toLocaleString()} PCBs</div>
          <div className="text-xs font-bold text-slate-600 font-mono">{safeData.reduce((s, r) => s + Number(r.sqmReceived || 0), 0).toFixed(2)} Sqm</div>
        </div>
        <div className="bg-white border border-blue-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-blue-700 uppercase font-mono">Total Processed</div>
          <div className="text-base font-black text-blue-950 font-mono mt-0.5">{safeData.reduce((s, r) => s + Number(r.qtyProcessed || 0), 0).toLocaleString()} PCBs</div>
          <div className="text-xs font-bold text-blue-700 font-mono">{safeData.reduce((s, r) => s + Number(r.sqmProcessed || 0), 0).toFixed(2)} Sqm</div>
        </div>
        <div className="bg-white border border-emerald-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-emerald-700 uppercase font-mono">Total Forwarded</div>
          <div className="text-base font-black text-emerald-950 font-mono mt-0.5">{safeData.reduce((s, r) => s + Number(r.qtyForwarded || 0), 0).toLocaleString()} PCBs</div>
          <div className="text-xs font-bold text-emerald-700 font-mono">{safeData.reduce((s, r) => s + Number(r.sqmForwarded || 0), 0).toFixed(2)} Sqm</div>
        </div>
        <div className="bg-white border border-rose-200 rounded-xl p-3.5 shadow-xs">
          <div className="text-[10px] font-bold text-rose-700 uppercase font-mono">Total Rejected</div>
          <div className="text-base font-black text-rose-950 font-mono mt-0.5">{safeData.reduce((s, r) => s + Number(r.qtyRejected || 0), 0).toLocaleString()} PCBs</div>
          <div className="text-xs font-bold text-rose-700 font-mono">{safeData.reduce((s, r) => s + Number(r.sqmRejected || 0), 0).toFixed(2)} Sqm</div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-4 whitespace-nowrap">Date</th>
                <th className="py-3.5 px-4">Process Stage</th>
                <th className="py-3.5 px-4 text-right">Received (PCB / SQM)</th>
                <th className="py-3.5 px-4 text-right">Processed (PCB / SQM)</th>
                <th className="py-3.5 px-4 text-right">Forwarded (PCB / SQM)</th>
                <th className="py-3.5 px-4 text-right">Rejected (PCB / SQM)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <RefreshCw className="w-6 h-6 animate-spin text-emerald-500 mx-auto mb-2" />
                    <p className="font-medium text-xs">Loading production report...</p>
                  </td>
                </tr>
              ) : safeData.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <Calendar className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="font-medium text-sm">No production data found for the selected period.</p>
                  </td>
                </tr>
              ) : (
                safeData.map((row: any, i: number) => (
                  <tr key={i} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">{row.date}</td>
                    <td className="py-3.5 px-4 font-semibold text-slate-900">{row.stageName}</td>
                    <td className="py-3.5 px-4 text-right font-mono text-slate-700">
                      <div className="font-bold">{Number(row.qtyReceived || 0).toLocaleString()} pcs</div>
                      <div className="text-[10.5px] text-slate-500">{Number(row.sqmReceived || 0).toFixed(2)} Sqm</div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-blue-700">
                      <div className="font-bold">{Number(row.qtyProcessed || 0).toLocaleString()} pcs</div>
                      <div className="text-[10.5px] text-blue-600/80">{Number(row.sqmProcessed || 0).toFixed(2)} Sqm</div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-emerald-700">
                      <div className="font-bold">{Number(row.qtyForwarded || 0).toLocaleString()} pcs</div>
                      <div className="text-[10.5px] text-emerald-600/80">{Number(row.sqmForwarded || 0).toFixed(2)} Sqm</div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-rose-700">
                      <div className="font-bold">{Number(row.qtyRejected || 0).toLocaleString()} pcs</div>
                      <div className="text-[10.5px] text-rose-600/80">{Number(row.sqmRejected || 0).toFixed(2)} Sqm</div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

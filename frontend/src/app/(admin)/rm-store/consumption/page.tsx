'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { rmFetchJson as fetchApi } from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { formatCurrency, formatDate, formatQty } from '@/components/rm-store/rm-utils';

export default function RmConsumptionPage() {
  const [data, setData] = useState<any>({ rows: [], departmentSummary: [], totals: {} });
  const [departments, setDepartments] = useState<any[]>([]);
  const [month, setMonth] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (month) qs.set('month', month);
      if (departmentId) qs.set('departmentId', departmentId);
      const [res, lkp] = await Promise.all([
        fetchApi(`/rm-store/consumption${qs.toString() ? `?${qs}` : ''}`),
        fetchApi('/rm-store/lookups'),
      ]);
      setData(res || { rows: [], departmentSummary: [], totals: {} });
      setDepartments(lkp?.departments || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load consumption report');
    } finally {
      setIsLoading(false);
    }
  }, [month, departmentId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const rows: any[] = data.rows || [];
  const deptSummary: any[] = data.departmentSummary || [];
  const t = data.totals || {};

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="Consumption Monitoring (Production ERP Sync)"
        subtitle="Department-wise, Job Card-wise & SQM-wise Standard vs Actual consumption & wastage tracking"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          <div className="flex items-center gap-2 text-xs">
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg" />
            <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className="px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg">
              <option value="">All Departments</option>
              {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
        }
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {[
          { label: 'Total Issued Qty', hint: 'Issued to floor', val: formatQty(t.totalIssuedQty), bar: 'bg-blue-600', dot: 'bg-blue-600', valCls: 'text-slate-900' },
          { label: 'Total Returned Qty', hint: 'Returned to store', val: formatQty(t.totalReturnedQty), bar: 'bg-emerald-500', dot: 'bg-emerald-500', valCls: 'text-emerald-700' },
          { label: 'Net Actual Consumed', hint: 'Issued − returned', val: formatQty(t.totalActualQty), bar: 'bg-teal-500', dot: 'bg-teal-500', valCls: 'text-slate-900' },
          { label: 'Consumption Value', hint: 'Weighted avg cost', val: formatCurrency(t.totalValue), bar: 'bg-slate-700', dot: 'bg-slate-700', valCls: 'text-slate-900' },
        ].map((k) => (
          <div key={k.label} className="relative overflow-hidden bg-white rounded-lg border border-slate-200 px-3.5 py-3 pl-4">
            <span aria-hidden="true" className={`absolute left-0 top-0 bottom-0 w-[3px] ${k.bar}`} />
            <div className="flex items-center gap-1.5 min-w-0">
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${k.dot}`} />
              <span className="text-[10.5px] font-bold uppercase tracking-wide text-slate-600 truncate">{k.label}</span>
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2">
              <span className={`text-[19px] font-mono font-extrabold tabular-nums leading-none ${k.valCls}`}>{k.val}</span>
              <span className="text-[10px] font-medium text-slate-400 truncate">{k.hint}</span>
            </div>
          </div>
        ))}
      </div>

      {deptSummary.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {deptSummary.map((d) => (
            <div key={d.department} className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs">
              <span className="font-bold text-slate-800">{d.department}</span>: <span className="font-mono">{formatQty(d.actualQty)}</span> • <span className="font-mono text-emerald-700">{formatCurrency(d.value)}</span>
            </div>
          ))}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Date / Ref</th>
                <th className="py-2.5 px-3">Item</th>
                <th className="py-2.5 px-3">Department</th>
                <th className="py-2.5 px-3">Job Card (SQM)</th>
                <th className="py-2.5 px-3 text-right">Actual Qty</th>
                <th className="py-2.5 px-3 text-right">Std Qty</th>
                <th className="py-2.5 px-3 text-right">Variance</th>
                <th className="py-2.5 px-3 text-right">Wastage %</th>
                <th className="py-2.5 px-3 text-right">Qty / SQM</th>
                <th className="py-2.5 px-3 text-right">Value</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50">
                  <td className="py-3 px-3"><div className="font-mono font-bold">{r.issueNo}</div><div className="text-[10px] text-slate-500">{formatDate(r.date)}</div></td>
                  <td className="py-3 px-3"><div className="font-semibold">{r.itemName}</div><div className="text-[10px] font-mono text-slate-500">{r.itemCode}</div></td>
                  <td className="py-3 px-3">{r.departmentName}</td>
                  <td className="py-3 px-3 font-mono">{r.jobCardNo}{r.productionSqm > 0 ? ` (${r.productionSqm} m²)` : ''}</td>
                  <td className="py-3 px-3 text-right font-mono font-bold">{formatQty(r.actualConsumptionQty, r.uom)}</td>
                  <td className="py-3 px-3 text-right font-mono">{r.standardQty != null ? formatQty(r.standardQty, r.uom) : '—'}</td>
                  <td className={`py-3 px-3 text-right font-mono font-semibold ${r.varianceQty > 0 ? 'text-rose-600' : r.varianceQty < 0 ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {r.varianceQty != null ? `${r.varianceQty > 0 ? '+' : ''}${r.varianceQty}` : '—'}
                  </td>
                  <td className={`py-3 px-3 text-right font-mono font-semibold ${r.wastagePct > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                    {r.wastagePct != null ? `${r.wastagePct}%` : '—'}
                  </td>
                  <td className="py-3 px-3 text-right font-mono">{r.consumptionPerSqm != null ? r.consumptionPerSqm : '—'}</td>
                  <td className="py-3 px-3 text-right font-mono">{formatCurrency(r.value)}</td>
                </tr>
              ))}
              {!isLoading && rows.length === 0 && <tr><td colSpan={10} className="py-10 text-center text-slate-400">No consumption transactions yet. Issue material against a Job Card to see SQM consumption.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

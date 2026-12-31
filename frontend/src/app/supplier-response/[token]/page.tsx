'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { CheckCircle2, AlertTriangle, ShieldCheck } from 'lucide-react';
import { getApiBaseUrl } from '@/lib/utils';

export default function SupplierResponsePage() {
  const params = useParams();
  const token = String(params?.token || '');

  const [record, setRecord] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const [explanation, setExplanation] = useState('');
  const [corrective, setCorrective] = useState('');
  const [preventive, setPreventive] = useState('');

  useEffect(() => {
    if (!token) return;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const res = await fetch(`${getApiBaseUrl()}/rm-store/public/supplier-response/${encodeURIComponent(token)}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data?.message || 'Invalid or expired response link.');
        setRecord(data);
        if (data.supplierExplanation) setExplanation(data.supplierExplanation);
        if (data.supplierCorrectiveAction) setCorrective(data.supplierCorrectiveAction);
        if (data.supplierPreventiveAction) setPreventive(data.supplierPreventiveAction);
        if (data.supplierRespondedAt) setSubmitted(true);
      } catch (err: any) {
        setError(err?.message || 'Unable to load rejection notice.');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await fetch(`${getApiBaseUrl()}/rm-store/public/supplier-response/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          supplierExplanation: explanation,
          supplierCorrectiveAction: corrective,
          supplierPreventiveAction: preventive,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Submission failed.');
      setRecord({ ...record, ...data });
      setSubmitted(true);
    } catch (err: any) {
      setError(err?.message || 'Submission failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4">
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="bg-slate-900 text-white rounded-2xl p-6 flex items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">R.F. Electrotech • Supplier Quality Portal</div>
            <h1 className="text-xl font-bold mt-1">In-Process Rejection CAPA Response</h1>
            <p className="text-xs text-slate-300 mt-1">Please submit your root cause explanation, corrective action, and preventive action.</p>
          </div>
          <ShieldCheck className="w-8 h-8 text-emerald-400 shrink-0" />
        </div>

        {loading && (
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
            Loading rejection details...
          </div>
        )}

        {!loading && error && !record && (
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-6 flex items-center gap-3 text-rose-800 text-sm">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!loading && record && (
          <>
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <span className="text-xs font-bold text-slate-900 font-mono">{record.rejectionNo}</span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                  {String(record.supplierResponseStatus || 'RESPONSE_PENDING').replace(/_/g, ' ')}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div><span className="text-slate-500 block">Supplier</span><strong>{record.supplier?.name || '—'}</strong> ({record.supplier?.supplierCode || '—'})</div>
                <div><span className="text-slate-500 block">Material</span><strong>{record.item?.itemCode}</strong> — {record.item?.itemName}</div>
                <div><span className="text-slate-500 block">Lot / Batch Number</span><strong className="font-mono">{record.lotBatchNo}</strong></div>
                <div><span className="text-slate-500 block">Detected at Process</span><strong>{record.detectedAtProcess}</strong></div>
                <div>
                  <span className="text-slate-500 block">Rejected / Received Qty</span>
                  <strong className="text-rose-700">
                    {record.cumulativeRejectedQty} / {record.totalReceivedQty} {record.item?.uom || ''} ({record.rejectionPct}%)
                  </strong>
                </div>
                <div><span className="text-slate-500 block">Recorded Date</span><strong>{new Date(record.createdAt).toLocaleString('en-IN')}</strong></div>
              </div>
              <div className="bg-rose-50/70 border border-rose-100 rounded-lg p-3 text-xs space-y-1.5">
                <div><span className="font-semibold text-rose-900">Rejection Details:</span> <span className="text-rose-800">{record.rejectionDetails}</span></div>
                <div><span className="font-semibold text-rose-900">Poor Quality Details:</span> <span className="text-rose-800">{record.poorQualityDetails}</span></div>
              </div>
            </div>

            {submitted && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex items-start gap-3 text-emerald-900 text-xs">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-sm">Response Submitted Successfully</div>
                  <p className="mt-0.5">Your Corrective &amp; Preventive Action (CAPA) has been recorded in R.F. Electrotech ERP and sent to the Quality Team for review.</p>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">{error}</div>}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">1. Root Cause / Explanation *</label>
                <textarea
                  required
                  rows={3}
                  value={explanation}
                  onChange={(e) => setExplanation(e.target.value)}
                  placeholder="Explain why this defect occurred..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-slate-900/10 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">2. Corrective Action *</label>
                <textarea
                  required
                  rows={3}
                  value={corrective}
                  onChange={(e) => setCorrective(e.target.value)}
                  placeholder="Immediate containment / replacement / sorting action..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-slate-900/10 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">3. Preventive Action *</label>
                <textarea
                  required
                  rows={3}
                  value={preventive}
                  onChange={(e) => setPreventive(e.target.value)}
                  placeholder="Long-term process controls to prevent recurrence..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-slate-900/10 outline-none"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                {record.supplierResponseStatus === 'ACCEPTED' ? (
                  <span className="text-xs font-semibold text-emerald-700">This CAPA response has been accepted and locked by Quality Team.</span>
                ) : (
                  <span />
                )}
                <button
                  type="submit"
                  disabled={submitting || record.supplierResponseStatus === 'ACCEPTED'}
                  className="px-5 py-2.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                >
                  {record.supplierResponseStatus === 'ACCEPTED' ? 'Accepted & Locked' : submitting ? 'Submitting...' : submitted ? 'Update CAPA Response' : 'Submit CAPA Response'}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

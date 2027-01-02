'use client';

import React, { useEffect, useState, useCallback } from 'react';
import { Download, ExternalLink, Plus, Trash2, X } from 'lucide-react';
import { rmFetchJson as fetchApi } from '@/components/rm-store/rm-utils';
import { RmStoreHeader } from '@/components/rm-store/RmStoreHeader';
import { RmItemSelect } from '@/components/rm-store/RmItemSelect';
import { fileToBase64, formatDateTime, isRmSuperAdmin, resolveRmUploadUrl } from '@/components/rm-store/rm-utils';

export default function RmDocumentsPage() {
  const [docs, setDocs] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);
  const [docType, setDocType] = useState('');
  const [itemId, setItemId] = useState('');
  const [latestOnly, setLatestOnly] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ itemId: '', docType: 'SOP', title: '', version: 'v1.0' });
  const [fileObj, setFileObj] = useState<{ data: string; fileName: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  useEffect(() => {
    setRole(localStorage.getItem('userRole') || '');
  }, []);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (docType) qs.set('docType', docType);
      if (itemId) qs.set('itemId', itemId);
      if (latestOnly) qs.set('latestOnly', 'true');
      const [d, its] = await Promise.all([
        fetchApi(`/rm-store/documents${qs.toString() ? `?${qs}` : ''}`),
        fetchApi('/rm-store/items'),
      ]);
      setDocs(Array.isArray(d) ? d : []);
      setItems(Array.isArray(its) ? its.filter((it: any) => it.isActive !== false) : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load documents');
    } finally {
      setIsLoading(false);
    }
  }, [docType, itemId, latestOnly]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fileObj) { setModalError('Please attach a document file.'); return; }
    setSaving(true);
    setModalError('');
    try {
      await fetchApi('/rm-store/documents', {
        method: 'POST',
        body: JSON.stringify({ ...form, fileData: fileObj.data, fileName: fileObj.fileName }),
      });
      setShowModal(false);
      setForm({ itemId: '', docType: 'SOP', title: '', version: 'v1.0' });
      setFileObj(null);
      loadData();
    } catch (err: any) {
      setModalError(err?.message || 'Upload failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDoc = async (doc: any) => {
    if (!confirm(`Delete "${doc.title}" (${doc.version})?\n(If this is the latest approved version, the previous version will automatically become active.)`)) return;
    setError('');
    try {
      await fetchApi(`/rm-store/documents/${doc.id}`, { method: 'DELETE' });
      loadData();
    } catch (err: any) {
      setError(err?.message || 'Delete failed');
    }
  };

  return (
    <div className="p-4 lg:p-6 space-y-4 max-w-[1680px] mx-auto">
      <RmStoreHeader
        title="SOP, TDS & MSDS Document Package"
        subtitle="Latest approved technical documents per material with complete version history"
        onRefresh={loadData}
        isLoading={isLoading}
        actions={
          isRmSuperAdmin(role) && (
            <button type="button" onClick={() => { setModalError(''); setShowModal(true); }} className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer">
              <Plus className="w-3.5 h-3.5" /> Upload New Version
            </button>
          )
        }
      />

      {error && <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2 rounded-lg text-xs font-semibold">{error}</div>}

      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-3 text-xs">
        <select value={docType} onChange={(e) => setDocType(e.target.value)} className="px-3 py-1.5 border border-slate-200 rounded-lg">
          <option value="">All Types</option>
          <option value="SOP">SOP</option>
          <option value="TDS">TDS</option>
          <option value="MSDS">MSDS</option>
          <option value="OTHER">OTHER</option>
        </select>
        <RmItemSelect
          items={items}
          value={itemId}
          onChange={setItemId}
          emptyLabel="All Items"
          className="min-w-[260px]"
        />
        <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700 cursor-pointer">
          <input type="checkbox" checked={latestOnly} onChange={(e) => setLatestOnly(e.target.checked)} />
          Latest Approved Only
        </label>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-500 uppercase font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Material</th>
                <th className="py-2.5 px-3">Title & File</th>
                <th className="py-2.5 px-3">Version</th>
                <th className="py-2.5 px-3 text-center">Status</th>
                <th className="py-2.5 px-3">Uploaded By</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {docs.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="py-3 px-3 font-mono font-bold text-slate-700">{d.docType}</td>
                  <td className="py-3 px-3"><div className="font-semibold">{d.item?.itemName}</div><div className="text-[10px] font-mono text-slate-500">{d.item?.itemCode}</div></td>
                  <td className="py-3 px-3"><div className="font-medium text-slate-900">{d.title}</div><div className="text-[10px] text-slate-500">{d.fileName}</div></td>
                  <td className="py-3 px-3 font-mono font-semibold">{d.version}</td>
                  <td className="py-3 px-3 text-center">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${d.isLatestApproved ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-500 border-slate-200'}`}>
                      {d.isLatestApproved ? 'Latest Approved' : 'Archived'}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-[11px] text-slate-600">{d.uploadedBy?.name || '—'} • {formatDateTime(d.createdAt)}</td>
                  <td className="py-3 px-3 text-right whitespace-nowrap space-x-2">
                    <a href={resolveRmUploadUrl(d.fileUrl)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline"><ExternalLink className="w-3.5 h-3.5" /> View</a>
                    <a href={resolveRmUploadUrl(d.fileUrl)} download={d.fileName} className="inline-flex items-center gap-1 text-emerald-700 font-semibold hover:underline"><Download className="w-3.5 h-3.5" /> Download</a>
                    {isRmSuperAdmin(role) && (
                      <button
                        type="button"
                        onClick={() => handleDeleteDoc(d)}
                        className="inline-flex items-center p-1 rounded border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer align-middle"
                        title="Delete document version (Admin only)"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!isLoading && docs.length === 0 && <tr><td colSpan={7} className="py-10 text-center text-slate-400">No documents uploaded yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form onSubmit={handleUpload} className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold">Upload Approved Document</h3>
              <button type="button" onClick={() => setShowModal(false)} className="p-1 text-slate-400 cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            {modalError && (
              <div className="bg-rose-50 border border-rose-200 text-rose-800 px-3 py-2 rounded-lg text-xs font-semibold">
                {modalError}
              </div>
            )}
            <div className="block space-y-1">
              <span className="font-semibold">Item *</span>
              <RmItemSelect
                required
                items={items}
                value={form.itemId}
                onChange={(id) => setForm({ ...form, itemId: id })}
                emptyLabel="Select Item"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="font-semibold">Doc Type *</span>
                <select value={form.docType} onChange={(e) => setForm({ ...form, docType: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg">
                  <option value="SOP">SOP</option>
                  <option value="TDS">TDS</option>
                  <option value="MSDS">MSDS</option>
                  <option value="OTHER">OTHER</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold">Version *</span>
                <input required value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} placeholder="v2.0" className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono" />
              </label>
            </div>
            <label className="block space-y-1"><span className="font-semibold">Document Title *</span><input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="w-full px-3 py-2 border border-slate-200 rounded-lg" /></label>
            <label className="block space-y-1">
              <span className="font-semibold">File (PDF, Image, Office) *</span>
              <input
                type="file"
                required
                accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,image/*"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  try {
                    setFileObj({ data: await fileToBase64(f), fileName: f.name });
                  } catch {
                    setModalError('Failed to read selected document file.');
                  }
                }}
                className="w-full text-[11px]"
              />
            </label>
            <p className="text-[10px] text-slate-500">Uploading a new version automatically marks previous versions of the same item & type as Archived History.</p>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 font-semibold cursor-pointer">Cancel</button>
              <button type="submit" disabled={saving} className="px-4 py-2 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer">{saving ? 'Uploading...' : 'Upload & Approve'}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

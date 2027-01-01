'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { 
  Plus, 
  ArrowLeft, 
  Camera, 
  Eye, 
  Split, 
  CheckCircle2, 
  AlertCircle, 
  Zap, 
  FileText, 
  Building2, 
  Calendar, 
  Box, 
  Layers,
  Sparkles,
  Upload,
  X
} from 'lucide-react';

import { getApiBaseUrl, fetchApi, compressImageFile } from '@/lib/utils';
import { Portal } from '@/components/ui/Portal';
import {
  CATEGORY_MISMATCH_ERROR,
  detectCategoryFromFlowName,
  detectCategoryFromPartCode,
  getFlowDisplayLabel,
  JOB_CATEGORY_META,
  JobCategory,
} from '@/lib/job-category';
import { getActiveCategoryOrNull } from '@/lib/active-module';

export default function JobCardLaunchPage() {
  const router = useRouter();
  const [showFormModal, setShowFormModal] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Form Defaults
  const [lockedCategory, setLockedCategory] = useState<JobCategory | null>(null);
  const [availableFlows, setAvailableFlows] = useState<any[]>([]);
  const [launchForm, setLaunchForm] = useState({
    category: 'D' as JobCategory,
    jobCardNo: '',
    photoUrl: '',
    customerPartNo: '',
    rfePartCode: '',
    customerCode: '',
    launchedAt: new Date().toISOString().split('T')[0],
    targetDate: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
    priority: 'NORMAL' as 'MOST URGENT' | 'HIGH' | 'NORMAL',
    totalPcbQty: 0,
    prodPnlAreaSqm: 0,
    lengthMm: 0,
    widthMm: 0,
    jobFlowSelection: 'PF-01',
  });

  useEffect(() => {
    let loadedFlows: any[] = [];
    const applyModule = (flows: any[]) => {
      const activeCat = getActiveCategoryOrNull();
      setLockedCategory(activeCat);
      const defaultCat: JobCategory = activeCat || 'D';
      let chosenFlow = JOB_CATEGORY_META[defaultCat].defaultFlow;
      if (activeCat && flows.length > 0) {
        const catFlows = flows.filter(
          (f: any) => (f.category || detectCategoryFromFlowName(f.name) || 'D') === activeCat,
        );
        const preferredDefault = JOB_CATEGORY_META[activeCat].defaultFlow;
        const preferredMatch = catFlows.find(
          (f: any) => String(f.name || '').trim().toUpperCase() === preferredDefault.toUpperCase(),
        );
        chosenFlow = preferredMatch?.name || catFlows[0]?.name || chosenFlow;
      }
      setLaunchForm((prev) => ({
        ...prev,
        category: defaultCat,
        jobFlowSelection: chosenFlow,
        jobCardNo: prev.jobCardNo || `26-27-${Math.floor(1000 + Math.random() * 9000)}`,
      }));
    };

    applyModule([]);
    fetchApi('/process-stages/flows')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) {
          loadedFlows = data;
          setAvailableFlows(data);
          applyModule(data);
        }
      })
      .catch(() => {});

    const handleModuleChange = () => applyModule(loadedFlows);
    window.addEventListener('erp-module-changed', handleModuleChange);
    return () => window.removeEventListener('erp-module-changed', handleModuleChange);
  }, []);

  const [photoPreview, setPhotoPreview] = useState<string | null>(null);

  const showToastMsg = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const selectedCat = launchForm.category;
    const partCat = detectCategoryFromPartCode(launchForm.rfePartCode);
    const matchedFlowObj = availableFlows.find((f) => f.name === launchForm.jobFlowSelection);
    const flowCat: JobCategory =
      (matchedFlowObj?.category as JobCategory) ||
      detectCategoryFromFlowName(launchForm.jobFlowSelection) ||
      selectedCat;

    if (!partCat) {
      showToastMsg('R.F.E. Part Code must start with D, S, or M to match a Job Card Category.', 'error');
      return;
    }
    if (partCat !== selectedCat || flowCat !== selectedCat) {
      showToastMsg(CATEGORY_MISMATCH_ERROR, 'error');
      return;
    }

    const totalPcbQty = Number(launchForm.totalPcbQty);
    const lenMm = Number(launchForm.lengthMm) || 0;
    const widMm = Number(launchForm.widthMm) || 0;
    const areaPerPcb = lenMm > 0 && widMm > 0 ? (lenMm * widMm) / 1_000_000 : 0;
    const prodPnlAreaSqm = areaPerPcb > 0 ? Number((areaPerPcb * totalPcbQty).toFixed(2)) : Number(launchForm.prodPnlAreaSqm);
    const pcbSizeStr = lenMm > 0 && widMm > 0 ? `${lenMm} X ${widMm} MM` : '';
    const parsedTargetDate = launchForm.targetDate ? new Date(launchForm.targetDate) : null;
    if (!Number.isFinite(totalPcbQty) || totalPcbQty <= 0) {
      showToastMsg('Please enter a valid Total PCB Qty greater than 0.', 'error');
      return;
    }
    if (!Number.isFinite(prodPnlAreaSqm) || prodPnlAreaSqm <= 0) {
      showToastMsg('Please enter a valid Production Panel Area (Sqm) greater than 0.', 'error');
      return;
    }
    if (!parsedTargetDate || isNaN(parsedTargetDate.getTime())) {
      showToastMsg('Please select a valid Target Date.', 'error');
      return;
    }

    setIsLoading(true);

    try {
      const payload = {
        category: selectedCat,
        expectedCategory: selectedCat,
        jobCardNo: (launchForm.jobCardNo || '').trim().toUpperCase(),
        customerPartNo: (launchForm.customerPartNo || '').trim().toUpperCase(),
        rfePartCode: (launchForm.rfePartCode || '').trim().toUpperCase(),
        customerCode: (launchForm.customerCode || '').trim().toUpperCase(),
        pcbSize: pcbSizeStr,
        launchedAt: launchForm.launchedAt && !isNaN(new Date(launchForm.launchedAt).getTime())
          ? new Date(launchForm.launchedAt).toISOString()
          : new Date().toISOString(),
        targetDate: parsedTargetDate.toISOString(),
        priority: launchForm.priority,
        prodPnlQty: Math.ceil(totalPcbQty / 4),
        custPnlQty: totalPcbQty,
        totalPcbQty: totalPcbQty,
        prodPnlAreaSqm: prodPnlAreaSqm,
        custPnlAreaSqm: prodPnlAreaSqm,
        jobFlowSelection: launchForm.jobFlowSelection,
        photoUrl: launchForm.photoUrl,
        autoLaunch: false,
        subJobCards: [],
      };

      const res = await fetchApi('/job-cards/create', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        let errorMsg = 'Server rejected creation';
        try {
          const errData = await res.json();
          if (errData?.error?.message) {
            errorMsg = typeof errData.error.message === 'string' ? errData.error.message : JSON.stringify(errData.error.message);
          } else if (errData?.message) {
            errorMsg = typeof errData.message === 'string' ? errData.message : JSON.stringify(errData.message);
          } else if (errData?.error) {
            errorMsg = typeof errData.error === 'string' ? errData.error : JSON.stringify(errData.error);
          }
        } catch {
          const raw = await res.text().catch(() => '');
          if (raw) errorMsg = raw.slice(0, 100);
        }
        showToastMsg(`Failed to create Job Card on server (${res.status}): ${errorMsg}`, 'error');
        setIsLoading(false);
        return;
      }

      showToastMsg(`Job Card ${launchForm.jobCardNo} Created Successfully on Server (UNLAUNCHED)! Release via "Launch Job Card" button.`, 'success');
      setTimeout(() => {
        router.push('/job-cards');
      }, 1000);
    } catch (err: any) {
      showToastMsg(`Failed to launch job card: ${err?.message || 'Server unreachable'}`, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 p-6 space-y-6">
      
      {/* Top Header Navigation */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3">
          <Link
            href="/job-cards"
            className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition-all flex items-center justify-center cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <div>
            <h1 className="text-xl font-black tracking-tight text-white flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-400" />
              Dedicated Job Card Launching
            </h1>
            <p className="text-xs text-slate-400 font-mono">ERP Section 1 • PCB Job Card Release System</p>
          </div>
        </div>

        <Link
          href="/job-cards"
          className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-xl border border-slate-700 transition-all"
        >
          View All WIP Job Cards ↗
        </Link>
      </div>

      {/* Main Single Action Option Container */}
      <div className="max-w-4xl mx-auto space-y-6 pt-4">
        
        {/* Single Main Featured Action Card */}
        <div className="bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-500 p-8 rounded-3xl text-slate-950 shadow-2xl space-y-4 border-2 border-amber-300 relative overflow-hidden">
          <div className="absolute -right-6 -bottom-6 w-40 h-40 bg-white/20 rounded-full blur-2xl pointer-events-none" />
          
          <div className="max-w-xl space-y-2">
            <span className="px-3 py-1 bg-slate-950 text-amber-400 font-mono font-black text-xs uppercase rounded-lg inline-block">
              PRIMARY MODULE OPTION
            </span>
            <h2 className="text-3xl font-black tracking-tight">NEW JOB CARD LAUNCH</h2>
            <p className="text-sm text-slate-900 font-medium">
              Click the button below to launch a new PCB Job Card into Production Stage 1 ({launchForm.category === 'M' ? '1. IL SHEARING' : '1. SHEARING'}) with full 13-field specifications.
            </p>
          </div>

          <button
            onClick={() => setShowFormModal(true)}
            className="mt-4 px-8 py-4 bg-slate-950 hover:bg-slate-900 text-amber-400 font-black text-base rounded-2xl shadow-xl hover:scale-[1.02] active:scale-95 transition-all flex items-center gap-3 cursor-pointer border border-amber-400/40"
          >
            <Plus className="w-6 h-6 stroke-[3]" />
            <span>ADD NEW JOB CARD</span>
          </button>
        </div>

        {/* Dedicated Form Modal / Section */}
        {showFormModal && (
          <div className="bg-slate-800/90 border border-slate-700 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6 animate-in fade-in zoom-in-95 duration-200 text-slate-100">
            
            <div className="flex items-center justify-between border-b border-slate-700 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-500 text-slate-950 flex items-center justify-center font-bold shadow-md">
                  <Plus className="w-6 h-6 stroke-[3]" />
                </div>
                <div>
                  <h3 className="font-extrabold text-white text-lg">Job Card Specifications & Photo Form</h3>
                  <p className="text-xs text-slate-400 font-mono">Fill all 13 required parameters from job specification card</p>
                </div>
              </div>

              <span className="px-3 py-1 bg-amber-400/20 text-amber-300 font-mono font-extrabold text-xs rounded-xl border border-amber-400/30">
                {launchForm.category} NUMBER • FLOW: {launchForm.jobFlowSelection}
              </span>
            </div>

            <form onSubmit={handleFormSubmit} className="space-y-5 text-xs font-sans">
              
              {/* Field 1: Job Card Photo Attachment */}
              <div className="bg-slate-900/80 border border-slate-700 p-4 rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-extrabold text-amber-300 flex items-center gap-2">
                    <Camera className="w-4 h-4 text-amber-400" />
                    <span>Job Card Photo (Attach Original Physical Job Card Photo) *</span>
                  </label>
                  {launchForm.photoUrl && (
                    <button
                      type="button"
                      onClick={() => setPhotoPreview(launchForm.photoUrl)}
                      className="text-xs font-bold text-amber-400 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" /> View Photo
                    </button>
                  )}
                </div>

                <div className="space-y-2 font-sans">
                  <div className="flex items-center gap-2">
                    <input
                      type="file"
                      id="launchPagePhotoFileInput"
                      accept="image/*"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          try {
                            const res = await compressImageFile(file);
                            if (res) {
                              setLaunchForm({ ...launchForm, photoUrl: res });
                            }
                          } catch {
                            const reader = new FileReader();
                            reader.onload = (uploadEvt) => {
                              const res = uploadEvt.target?.result as string;
                              if (res) {
                                setLaunchForm({ ...launchForm, photoUrl: res });
                              }
                            };
                            reader.readAsDataURL(file);
                          }
                        }
                      }}
                      className="hidden"
                    />

                    <label
                      htmlFor="launchPagePhotoFileInput"
                      className="flex-1 py-2.5 px-4 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/40 rounded-xl text-xs font-extrabold flex items-center justify-center gap-2 cursor-pointer transition-all shadow-sm"
                    >
                      <Upload className="w-4 h-4 text-amber-400" />
                      <span>Upload Photo from Device / Camera</span>
                    </label>

                    {launchForm.photoUrl && (
                      <button
                        type="button"
                        onClick={() => setLaunchForm({ ...launchForm, photoUrl: '' })}
                        className="py-2.5 px-3 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 rounded-xl text-xs font-extrabold flex items-center gap-1 cursor-pointer transition-all"
                      >
                        <X className="w-4 h-4 text-rose-400" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>

                  <div className="flex gap-3 items-center">
                    <input
                      type="text"
                      value={launchForm.photoUrl}
                      onChange={(e) => setLaunchForm({ ...launchForm, photoUrl: e.target.value })}
                      className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-amber-400"
                      placeholder="Or paste image URL directly..."
                    />
                    {launchForm.photoUrl && (
                      <img
                        src={launchForm.photoUrl}
                        alt="Job Card Photo"
                        className="w-10 h-10 rounded-xl object-cover border border-slate-600 shrink-0 cursor-pointer shadow-sm hover:opacity-80 transition-opacity"
                        onClick={() => setPhotoPreview(launchForm.photoUrl)}
                      />
                    )}
                  </div>
                </div>
              </div>

              {/* Grid 0: Job Card Category Workflow Selector */}
              <div className="bg-slate-900/70 border border-slate-700 p-4 rounded-2xl">
                <label className="block font-bold text-amber-300 mb-2">
                  Job Card Category (Strict Workflow Isolation){lockedCategory ? ` — LOCKED TO ${lockedCategory}-JOB` : ' *'}
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(lockedCategory ? [lockedCategory] : (['D', 'S', 'M'] as JobCategory[])).map((cat) => {
                    const meta = JOB_CATEGORY_META[cat];
                    const isActive = launchForm.category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        disabled={Boolean(lockedCategory)}
                        onClick={() => {
                          if (lockedCategory) return;
                          const catFlows = availableFlows.filter(
                            (f) => (f.category || detectCategoryFromFlowName(f.name) || 'D') === cat,
                          );
                          const preferredFlow = catFlows.find(
                            (f) => String(f.name || '').trim().toUpperCase() === meta.defaultFlow.toUpperCase(),
                          );
                          const defaultFlowName = preferredFlow?.name || catFlows[0]?.name || meta.defaultFlow;
                          setLaunchForm({
                            ...launchForm,
                            category: cat,
                            jobFlowSelection: defaultFlowName,
                          });
                        }}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          isActive
                            ? 'bg-amber-500 text-slate-950 border-amber-300 font-black shadow-md'
                            : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-slate-500'
                        }`}
                      >
                        <div className="text-xs font-mono font-black">{meta.label}</div>
                        <div className={`text-[10px] mt-0.5 ${isActive ? 'text-slate-900' : 'text-slate-400'}`}>
                          RFE Part starts with &quot;{cat}&quot; • {meta.flows.length} Flow{meta.flows.length > 1 ? 's' : ''}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Grid 1: Job Card No, Launch Date & Target Date */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Job Card No. *</label>
                  <input
                    type="text"
                    required
                    value={launchForm.jobCardNo}
                    onChange={(e) => setLaunchForm({ ...launchForm, jobCardNo: e.target.value.toUpperCase() })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 font-mono font-bold uppercase text-amber-400 text-sm focus:outline-none focus:border-amber-400"
                    placeholder="26-27-1729"
                  />
                </div>

                <div>
                  <label className="block font-bold text-amber-300 mb-1">Job Card Launch Date *</label>
                  <input
                    type="date"
                    required
                    value={launchForm.launchedAt}
                    onChange={(e) => setLaunchForm({ ...launchForm, launchedAt: e.target.value })}
                    className="w-full bg-slate-950 border border-amber-500/40 rounded-xl px-3.5 py-2.5 font-bold text-amber-300 focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-300 mb-1">Target Date *</label>
                  <input
                    type="date"
                    required
                    value={launchForm.targetDate}
                    onChange={(e) => setLaunchForm({ ...launchForm, targetDate: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 font-bold text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
              </div>

              {/* Grid 2: Customer Part No, RFE Part Code, Customer Code */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Customer Part No. *</label>
                  <input
                    type="text"
                    required
                    value={launchForm.customerPartNo}
                    onChange={(e) => setLaunchForm({ ...launchForm, customerPartNo: e.target.value.toUpperCase() })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 font-bold uppercase text-white focus:outline-none focus:border-amber-400"
                    placeholder="CUSTOMER PART NUMBER"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-300 mb-1">R.F.E. Part Code *</label>
                  <input
                    type="text"
                    required
                    value={launchForm.rfePartCode}
                    onChange={(e) => setLaunchForm({ ...launchForm, rfePartCode: e.target.value.toUpperCase() })}
                    className={`w-full bg-slate-950 border rounded-xl px-3.5 py-2.5 font-mono font-bold uppercase focus:outline-none ${
                      launchForm.rfePartCode.trim() && detectCategoryFromPartCode(launchForm.rfePartCode) !== launchForm.category
                        ? 'border-rose-500 text-rose-300 focus:border-rose-400'
                        : 'border-slate-700 text-amber-300 focus:border-amber-400'
                    }`}
                    placeholder={`MUST START WITH ${launchForm.category} (E.G. ${launchForm.category}3625)`}
                  />
                  {launchForm.rfePartCode.trim() && detectCategoryFromPartCode(launchForm.rfePartCode) !== launchForm.category && (
                    <p className="text-[11px] font-bold text-rose-400 mt-1">{CATEGORY_MISMATCH_ERROR}</p>
                  )}
                </div>

                <div>
                  <label className="block font-bold text-slate-300 mb-1">Customer Code *</label>
                  <input
                    type="text"
                    required
                    value={launchForm.customerCode}
                    onChange={(e) => setLaunchForm({ ...launchForm, customerCode: e.target.value.toUpperCase() })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 font-bold uppercase text-white focus:outline-none focus:border-amber-400"
                    placeholder="E.G. CUST-001"
                  />
                </div>
              </div>

              {/* Grid 3: PCB Size & Automatic SQM Calculation */}
              {(() => {
                const lenMm = Number(launchForm.lengthMm) || 0;
                const widMm = Number(launchForm.widthMm) || 0;
                const qty = Number(launchForm.totalPcbQty) || 0;
                const areaPerPcb = lenMm > 0 && widMm > 0 ? (lenMm * widMm) / 1_000_000 : 0;
                const totalSqm = areaPerPcb > 0 ? Number((areaPerPcb * qty).toFixed(2)) : Number(launchForm.prodPnlAreaSqm || 0);
                return (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                      <div>
                        <label className="block font-bold text-slate-300 mb-1">Length (mm) *</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          required
                          value={launchForm.lengthMm || ''}
                          onChange={(e) => {
                            const nextLen = parseFloat(e.target.value) || 0;
                            const nextAreaPer = nextLen > 0 && widMm > 0 ? (nextLen * widMm) / 1_000_000 : 0;
                            setLaunchForm({
                              ...launchForm,
                              lengthMm: nextLen,
                              prodPnlAreaSqm: Number((nextAreaPer * qty).toFixed(2)),
                            });
                          }}
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 font-mono font-bold text-white focus:outline-none focus:border-amber-400"
                          placeholder="250.00"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-slate-300 mb-1">Width (mm) *</label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          required
                          value={launchForm.widthMm || ''}
                          onChange={(e) => {
                            const nextWid = parseFloat(e.target.value) || 0;
                            const nextAreaPer = lenMm > 0 && nextWid > 0 ? (lenMm * nextWid) / 1_000_000 : 0;
                            setLaunchForm({
                              ...launchForm,
                              widthMm: nextWid,
                              prodPnlAreaSqm: Number((nextAreaPer * qty).toFixed(2)),
                            });
                          }}
                          className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 font-mono font-bold text-white focus:outline-none focus:border-amber-400"
                          placeholder="180.00"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-blue-300 mb-1">Area per PCB</label>
                        <div className="w-full h-[42px] bg-blue-950/60 border border-blue-500/40 rounded-xl px-3.5 flex items-center justify-center font-mono font-bold text-blue-200">
                          {areaPerPcb.toFixed(4)} m²
                        </div>
                      </div>

                      <div>
                        <label className="block font-black text-amber-400 mb-1">Total Quantity (PCBs) *</label>
                        <input
                          type="number"
                          required
                          min="1"
                          value={launchForm.totalPcbQty || ''}
                          onChange={(e) => {
                            const q = Number(e.target.value) || 0;
                            setLaunchForm({
                              ...launchForm,
                              totalPcbQty: q,
                              prodPnlAreaSqm: Number((areaPerPcb * q).toFixed(2)),
                            });
                          }}
                          className="w-full bg-amber-500/10 border-2 border-amber-400 rounded-xl px-3.5 py-2.5 font-black text-amber-300 text-sm focus:outline-none font-mono"
                          placeholder="160"
                        />
                      </div>

                      <div>
                        <label className="block font-black text-emerald-400 mb-1">Total Area (SQM)</label>
                        <div className="w-full h-[42px] bg-emerald-950/60 border border-emerald-500/50 rounded-xl px-3.5 flex items-center justify-center font-mono font-black text-emerald-300 text-sm">
                          {totalSqm.toFixed(2)} m²
                        </div>
                      </div>
                    </div>

                  </div>
                );
              })()}

              {/* Grid 4: Priority & Flow Selection */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-slate-300 mb-1">Priority *</label>
                  <select
                    value={launchForm.priority}
                    onChange={(e: any) => setLaunchForm({ ...launchForm, priority: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 font-bold text-white focus:outline-none focus:border-amber-400"
                  >
                    <option value="MOST URGENT">MOST URGENT</option>
                    <option value="HIGH">HIGH</option>
                    <option value="NORMAL">NORMAL</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-300 mb-1">Job Flow Selection ({launchForm.category} Flow) *</label>
                  <select
                    value={launchForm.jobFlowSelection}
                    onChange={(e) => setLaunchForm({ ...launchForm, jobFlowSelection: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2.5 font-bold text-white"
                  >
                    {(() => {
                      const catFlows = availableFlows
                        .filter(
                          (f) => (f.category || detectCategoryFromFlowName(f.name) || 'D') === launchForm.category,
                        )
                        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
                      if (catFlows.length > 0) {
                        return catFlows.map((f) => (
                          <option key={f.id || f.name} value={f.name}>
                            {getFlowDisplayLabel(f.name, f.totalSteps || f.steps?.length || 0)}
                          </option>
                        ));
                      }
                      return JOB_CATEGORY_META[launchForm.category].flows.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ));
                    })()}
                  </select>
                </div>
              </div>

              {/* Submit & Cancel Actions */}
              <div className="pt-4 border-t border-slate-700 flex items-center justify-end gap-3">
                <Link
                  href="/job-cards"
                  className="px-5 py-3 bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold rounded-xl transition-all"
                >
                  Cancel
                </Link>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="px-8 py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-sm rounded-xl shadow-lg hover:scale-[1.02] active:scale-95 transition-all flex items-center gap-2 cursor-pointer"
                >
                  {isLoading ? (
                    <div className="w-5 h-5 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5 stroke-[2.5]" />
                  )}
                  <span>LAUNCH JOB</span>
                </button>
              </div>

            </form>

          </div>
        )}

      </div>

      {/* Lightbox Modal */}
      {photoPreview && (
        <div className="fixed inset-0 bg-black/85 backdrop-blur-md z-[9999] flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 p-4 rounded-3xl max-w-2xl w-full space-y-3">
            <div className="flex justify-between items-center border-b border-slate-800 pb-2">
              <span className="font-bold text-sm text-white">Original Job Card Photo</span>
              <button onClick={() => setPhotoPreview(null)} className="text-slate-400 hover:text-white">✕</button>
            </div>
            <img src={photoPreview} alt="Preview" className="max-h-[70vh] w-auto mx-auto rounded-2xl" />
          </div>
        </div>
      )}

      {/* Toast Notification — Rendered in Portal at z-[100000] so it always appears ABOVE modals */}
      {toast && (
        <Portal>
          <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[100000] max-w-[92vw] w-fit pointer-events-auto animate-in fade-in slide-in-from-top-4 duration-200">
            <div
              role={toast.type === 'error' ? 'alert' : 'status'}
              className={`bg-slate-950 border px-5 py-3 rounded-2xl shadow-2xl text-xs sm:text-sm font-extrabold flex items-center gap-3 ${
                toast.type === 'error'
                  ? 'text-rose-400 border-rose-500/70 shadow-rose-950/40'
                  : 'text-emerald-400 border-emerald-500/60 shadow-emerald-950/30'
              }`}
            >
              {toast.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              <span className="text-slate-100 leading-snug">{toast.message}</span>
              <button
                type="button"
                aria-label="Close notification"
                onClick={() => setToast(null)}
                className="text-slate-400 hover:text-white text-xs ml-2 font-bold p-1 rounded hover:bg-slate-800 cursor-pointer shrink-0"
              >
                ✕
              </button>
            </div>
          </div>
        </Portal>
      )}

    </div>
  );
}

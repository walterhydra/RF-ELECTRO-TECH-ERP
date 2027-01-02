"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { getApiBaseUrl, fetchApi, compressImageFile } from "@/lib/utils";
import { CATEGORY_MISMATCH_ERROR, getCardCategory, JOB_CATEGORY_META, JobCategory } from "@/lib/job-category";
import { getActiveCategoryOrNull } from "@/lib/active-module";
import {
  Truck,
  Search,
  Plus,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  Package,
  X,
  FileText,
  Calendar,
  Building2,
  Cpu,
  Clock,
  ArrowRight,
  ShieldCheck,
  CheckCircle,
  ExternalLink,
  Navigation,
  Upload,
  Eye,
  Camera,
  Image as ImageIcon,
  RefreshCw,
  MessageCircle,
  MessageSquare,
  Mail,
  Copy,
  Check,
  BellRing,
  Send,
  Trash2
} from "lucide-react";
import { format } from "date-fns";

const DEFAULT_FALLBACK_NOTIFY_PHONE = "9924500464";
const DEFAULT_NOTIFY_PHONE_STORAGE_KEY = "rf_dispatch_default_notify_phone";

const normalizeSharePhone = (raw?: string | null): string => {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `91${digits.slice(1)}`;
  return digits;
};

const buildWhatsAppUrl = (phone: string, text: string, preferWebOnDesktop = false): string => {
  const encoded = encodeURIComponent(text);
  if (preferWebOnDesktop) {
    return phone
      ? `https://web.whatsapp.com/send?phone=${phone}&text=${encoded}`
      : `https://web.whatsapp.com/send?text=${encoded}`;
  }
  return phone
    ? `https://wa.me/${phone}?text=${encoded}`
    : `https://wa.me/?text=${encoded}`;
};

const handleDirectWhatsAppOpen = (e: React.MouseEvent<HTMLAnchorElement>, phone: string, text: string) => {
  if (typeof window === "undefined") return;
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "");
  if (!isMobile) {
    e.preventDefault();
    const url = buildWhatsAppUrl(phone, text, true);
    window.open(url, "_blank", "noopener,noreferrer");
  }
};

const buildDispatchShareMessage = (dispatch: any, mode: "DISPATCH" | "DELIVERY"): string => {
  const customerName = dispatch?.jobCard?.customerPO?.customer?.companyName || "Customer";
  const jobCardNo = dispatch?.jobCard?.jobCardNo || "—";
  const dispatchNo = dispatch?.dispatchNo || "—";
  const qty = Number(dispatch?.dispatchedQty || 0).toLocaleString();
  const carrier = dispatch?.courierName || dispatch?.deliveryPartner || "Local Transport";
  const lrVehicle = dispatch?.trackingLrNo || dispatch?.vehicleNo || "—";
  const destination = dispatch?.destination || "—";

  if (mode === "DELIVERY") {
    const statusText = dispatch?.deliveryStatus === "FAILED" ? "Delivery Failed / Attempted" : "Delivered (POD Recorded)";
    return [
      `*RF Electro Tech – Delivery Update*`,
      `Status: ${statusText}`,
      `Dispatch No: ${dispatchNo}`,
      `Customer: ${customerName}`,
      `Job Card: ${jobCardNo}`,
      `Qty: ${qty} pcs`,
      dispatch?.receiverName ? `Receiver: ${dispatch.receiverName}` : null,
      dispatch?.deliveryRemarks ? `Remarks: ${dispatch.deliveryRemarks}` : null,
      dispatch?.failureReason && dispatch?.deliveryStatus === "FAILED" ? `Reason: ${dispatch.failureReason}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  }

  return [
    `*RF Electro Tech – Material Dispatch Update*`,
    `Namaste ${customerName},`,
    `Your material has been dispatched:`,
    `• Dispatch No: ${dispatchNo}`,
    `• Job Card: ${jobCardNo}`,
    `• Qty: ${qty} pcs`,
    `• Carrier: ${carrier}`,
    `• LR / Vehicle: ${lrVehicle}`,
    `• Destination: ${destination}`,
  ].join("\n");
};

export default function DispatchesPage() {
  const [dispatches, setDispatches] = useState<any[]>([]);
  const [jobCards, setJobCards] = useState<any[]>([]);
  const [lockedCategory, setLockedCategory] = useState<JobCategory | null>(null);
  const [activeCategory, setActiveCategory] = useState<JobCategory>('D');

  useEffect(() => {
    const syncModuleLock = () => {
      const cat = getActiveCategoryOrNull();
      setLockedCategory(cat);
      if (cat) setActiveCategory(cat);
    };
    syncModuleLock();
    window.addEventListener('erp-module-changed', syncModuleLock);
    return () => window.removeEventListener('erp-module-changed', syncModuleLock);
  }, []);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "READY" | "DISPATCHED" | "DELIVERED" | "FAILED">("ALL");
  const [showAllReady, setShowAllReady] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [deletingDispatchId, setDeletingDispatchId] = useState<string | null>(null);
  const [deletingJobCardId, setDeletingJobCardId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const role = String(localStorage.getItem('userRole') || '').toUpperCase();
      setIsSuperAdmin(role.includes('SUPER') || role.includes('MASTER') || role.includes('ADMIN'));
    }
  }, []);

  const [isDispatchModalOpen, setIsDispatchModalOpen] = useState(false);
  const [isDeliveryModalOpen, setIsDeliveryModalOpen] = useState(false);
  const [selectedDispatch, setSelectedDispatch] = useState<any>(null);

  const [dispatchForm, setDispatchForm] = useState({
    jobCardId: "",
    dispatchedQty: "",
    destination: "",
    vehicleNo: "",
    courierName: "",
    deliveryPartner: "",
    driverName: "",
    contactNumber: "",
    trackingLrNo: "",
    dispatchRemarks: "",
  });

  const [deliveryForm, setDeliveryForm] = useState({
    deliveryStatus: "DELIVERED",
    receiverName: "",
    receiverMobile: "",
    deliveryPhotoUrl: "",
    deliveryRemarks: "",
    failureReason: "",
  });

  const [photoLightbox, setPhotoLightbox] = useState<string | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isSubmittingDelivery, setIsSubmittingDelivery] = useState(false);
  const [successMsg, setSuccessMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Free 1-Click WhatsApp / SMS Share Modal State
  const [defaultNotifyPhone, setDefaultNotifyPhone] = useState(DEFAULT_FALLBACK_NOTIFY_PHONE);
  const [shareModalDispatch, setShareModalDispatch] = useState<any>(null);
  const [sharePhone, setSharePhone] = useState("");
  const [shareMode, setShareMode] = useState<"DISPATCH" | "DELIVERY">("DISPATCH");
  const [shareMessage, setShareMessage] = useState("");
  const [copiedShareMsg, setCopiedShareMsg] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(DEFAULT_NOTIFY_PHONE_STORAGE_KEY);
      if (saved && saved.trim()) {
        setDefaultNotifyPhone(saved.trim());
      }
    } catch {
      // Ignore storage error
    }
  }, []);

  // Free SMTP KPI Email Alert Modal State
  const [isKpiModalOpen, setIsKpiModalOpen] = useState(false);
  const [kpiLoading, setKpiLoading] = useState(false);
  const [kpiSending, setKpiSending] = useState(false);
  const [kpiReport, setKpiReport] = useState<any>(null);
  const [kpiSendEvenIfOk, setKpiSendEvenIfOk] = useState(true);
  const [kpiFeedback, setKpiFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [kpiLimits, setKpiLimits] = useState({
    maxRejectionPct: 5,
    maxPendingQcLots: 5,
    maxInTransitDays: 3,
    maxLowStockItems: 0,
    minDailyDispatchQty: 0,
  });

  const getDispatchTargetPhone = (_dispatch?: any): string => {
    return defaultNotifyPhone || DEFAULT_FALLBACK_NOTIFY_PHONE;
  };

  const handleOpenShareModal = (dispatch: any) => {
    const mode: "DISPATCH" | "DELIVERY" = dispatch.deliveryStatus === "DELIVERED" || dispatch.deliveryStatus === "FAILED" ? "DELIVERY" : "DISPATCH";
    const defaultPhone = getDispatchTargetPhone(dispatch);
    setShareModalDispatch(dispatch);
    setShareMode(mode);
    setSharePhone(defaultPhone);
    setShareMessage(buildDispatchShareMessage(dispatch, mode));
    setCopiedShareMsg(false);
  };

  const handleSaveDefaultNotifyPhone = () => {
    const trimmed = sharePhone.trim();
    const next = trimmed || DEFAULT_FALLBACK_NOTIFY_PHONE;
    setDefaultNotifyPhone(next);
    try {
      localStorage.setItem(DEFAULT_NOTIFY_PHONE_STORAGE_KEY, next);
    } catch {
      // Ignore storage error
    }
    setSuccessMsg(`Default WhatsApp / SMS fallback number set to ${next}`);
  };

  const handleCopyShareMessage = async () => {
    try {
      await navigator.clipboard.writeText(shareMessage);
      setCopiedShareMsg(true);
      setTimeout(() => setCopiedShareMsg(false), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const fetchKpiReport = async () => {
    setKpiLoading(true);
    setKpiFeedback(null);
    try {
      const res = await fetchApi("/notifications/kpi-check");
      if (!res.ok) throw new Error(`Failed to check KPIs (${res.status})`);
      const data = await res.json();
      setKpiReport(data);
    } catch (err: any) {
      setKpiFeedback({ type: "err", text: err?.message || "Could not load KPI status." });
    } finally {
      setKpiLoading(false);
    }
  };

  const handleOpenKpiModal = () => {
    setIsKpiModalOpen(true);
    fetchKpiReport();
  };

  const handleSendKpiAlertEmail = async () => {
    setKpiSending(true);
    setKpiFeedback(null);
    try {
      const res = await fetchApi("/notifications/kpi-alert/send", {
        method: "POST",
        body: JSON.stringify({
          sendEvenIfOk: kpiSendEvenIfOk,
          limits: kpiLimits,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.message || `Request failed (${res.status})`);
      setKpiReport(data);
      if (data.emailSent) {
        setKpiFeedback({
          type: "ok",
          text: `Email alert sent to: ${(data.recipients || []).join(", ")}`,
        });
      } else if (data.skippedReason) {
        setKpiFeedback({ type: "ok", text: data.skippedReason });
      } else {
        setKpiFeedback({
          type: "err",
          text: data.emailError || "Email could not be sent. Verify SMTP settings.",
        });
      }
    } catch (err: any) {
      setKpiFeedback({ type: "err", text: err?.message || "Failed to send KPI alert email." });
    } finally {
      setKpiSending(false);
    }
  };

  const handleOpenDeliveryModal = (dispatch: any) => {
    setSelectedDispatch(dispatch);
    setDeliveryForm({
      deliveryStatus: dispatch.deliveryStatus === "DISPATCHED" ? "DELIVERED" : (dispatch.deliveryStatus || "DELIVERED"),
      receiverName: dispatch.receiverName || "",
      receiverMobile: dispatch.receiverMobile || "",
      deliveryPhotoUrl: dispatch.deliveryPhotoUrl || "",
      deliveryRemarks: dispatch.deliveryRemarks || "Shipment received in good condition. Delivery Challan signed by customer gate / receiving department.",
      failureReason: dispatch.failureReason || "",
    });
    setIsDeliveryModalOpen(true);
  };

  const handleProcessPodPhoto = async (file: File) => {
    if (!file) return;
    setIsUploadingPhoto(true);
    try {
      const res = await compressImageFile(file);
      if (res) {
        setDeliveryForm((prev) => ({ ...prev, deliveryPhotoUrl: res }));
      }
    } catch {
      const reader = new FileReader();
      reader.onload = (e) => {
        const res = e.target?.result as string;
        if (res) {
          setDeliveryForm((prev) => ({ ...prev, deliveryPhotoUrl: res }));
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  useEffect(() => {
    fetchData();
    const onModuleChange = () => fetchData();
    window.addEventListener('erp-module-changed', onModuleChange);
    return () => window.removeEventListener('erp-module-changed', onModuleChange);
  }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [dispRes, jobRes] = await Promise.all([
        fetchApi('/dispatches'),
        fetchApi('/job-cards'),
      ]);

      const dispData = dispRes.ok ? await dispRes.json() : [];
      const jobData = jobRes.ok ? await jobRes.json() : [];

      if (Array.isArray(dispData)) {
        setDispatches(dispData);
      }
      if (Array.isArray(jobData)) {
        setJobCards(
          jobData.filter((jc: any) => {
            if (jc.status === "COMPLETED" || jc.status === "READY_FOR_DISPATCH") return true;
            if (jc.status === "DISPATCHED") {
              const already = (jc.dispatches || []).reduce((s: number, d: any) => s + Number(d.dispatchedQty || 0), 0);
              const base = Number(jc.totalPcbQty || jc.custPnlQty || jc.totalQty || 0);
              const rej = Number(jc.rejectedPcbQty || 0);
              return base - rej - already > 0;
            }
            if (jc.status === "DELIVERED") return false;
            if (Array.isArray(jc.subJobCards) && jc.subJobCards.some((s: any) => s.status === "COMPLETED")) return true;
            return false;
          }),
        );
      }
    } catch (err) {
      console.error("Error loading dispatches:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleCreateDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCard = jobCards.find((jc: any) => jc.id === dispatchForm.jobCardId);
    const targetCat = targetCard ? getCardCategory(targetCard) : activeCategory;
    if (targetCard && targetCat !== activeCategory) {
      setErrorMsg(CATEGORY_MISMATCH_ERROR);
      return;
    }
    try {
      const res = await fetchApi('/dispatches', {
        method: "POST",
        body: JSON.stringify({
          ...dispatchForm,
          destination: String(dispatchForm.destination || "").trim(),
          trackingLrNo: String(dispatchForm.trackingLrNo || "").trim().toUpperCase(),
          courierName: String(dispatchForm.courierName || "").trim(),
          vehicleNo: String(dispatchForm.vehicleNo || "").trim().toUpperCase(),
          expectedCategory: targetCat,
          category: targetCat,
          dispatchedQty: Number(dispatchForm.dispatchedQty),
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setErrorMsg(errData.message || `Dispatch rejected (${res.status})`);
        return;
      }
      setErrorMsg('');
      setIsDispatchModalOpen(false);
      setSuccessMsg(`${JOB_CATEGORY_META[activeCategory].dispatchTitle} created successfully`);
      fetchData();
    } catch (error: any) {
      setErrorMsg(error?.message || `Failed to create dispatch`);
    }
  };

  const handleUpdateDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDispatch) return;
    setIsSubmittingDelivery(true);
    try {
      const res = await fetchApi(`/dispatches/${encodeURIComponent(selectedDispatch.id)}/confirm-delivery`, {
        method: "PATCH",
        body: JSON.stringify({ ...deliveryForm, expectedCategory: activeCategory }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.message || `Failed to update delivery (${res.status})`);
      }

      const updatedStatus = deliveryForm.deliveryStatus;
      const updatedPhoto = deliveryForm.deliveryPhotoUrl;
      const updatedReceiver = deliveryForm.receiverName;

      setDispatches(
        dispatches.map((d) =>
          d.id === selectedDispatch.id
            ? {
                ...d,
                deliveryStatus: updatedStatus,
                deliveryPhotoUrl: updatedPhoto || d.deliveryPhotoUrl,
                receiverName: updatedReceiver || d.receiverName,
                deliveredAt: new Date().toISOString(),
              }
            : d,
        ),
      );
      setIsDeliveryModalOpen(false);
      setSelectedDispatch(null);
      setSuccessMsg(`Delivery confirmed for ${selectedDispatch.dispatchNo}! Proof of Delivery (POD) recorded.`);
      fetchData();
    } catch (error: any) {
      setErrorMsg(error?.message || `Failed to update delivery`);
    } finally {
      setIsSubmittingDelivery(false);
    }
  };

  const handleDeleteDispatch = async (dispatch: any) => {
    if (!dispatch?.id || deletingDispatchId === dispatch.id) return;
    const confirmed = window.confirm(
      `Delete Dispatch Gate Pass "${dispatch.dispatchNo}"?\n\nParent Job Card "${dispatch.jobCard?.jobCardNo || '—'}" will automatically move back to Ready to Dispatch if no other gate pass remains.`,
    );
    if (!confirmed) return;

    setDeletingDispatchId(dispatch.id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetchApi(
        `/dispatches/${encodeURIComponent(dispatch.id)}?category=${encodeURIComponent(activeCategory)}`,
        { method: 'DELETE' },
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setErrorMsg(errData?.message || `Failed to delete dispatch (${res.status})`);
        return;
      }
      setSuccessMsg(`Dispatch ${dispatch.dispatchNo} deleted successfully.`);
      await fetchData();
    } catch (error: any) {
      setErrorMsg(error?.message || 'Network error while deleting dispatch.');
    } finally {
      setDeletingDispatchId(null);
    }
  };

  const handleDeleteReadyJobCard = async (jc: any) => {
    if (!jc?.id || deletingJobCardId === jc.id) return;
    const confirmed = window.confirm(
      `Permanently delete Job Card "${jc.jobCardNo}"?\n\nThis will delete its sub-lots, movement history, and linked dispatches. This action cannot be undone.`,
    );
    if (!confirmed) return;

    setDeletingJobCardId(jc.id);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await fetchApi(
        `/job-cards/${encodeURIComponent(jc.id)}?category=${encodeURIComponent(activeCategory)}`,
        { method: 'DELETE' },
      );
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        setErrorMsg(errData?.message || `Failed to delete Job Card (${res.status})`);
        return;
      }
      setSuccessMsg(`Job Card ${jc.jobCardNo} deleted successfully.`);
      await fetchData();
    } catch (error: any) {
      setErrorMsg(error?.message || 'Network error while deleting Job Card.');
    } finally {
      setDeletingJobCardId(null);
    }
  };

  const categoryDispatches = dispatches.filter((d) => {
    const cat = d.jobCard ? getCardCategory(d.jobCard) : ((d.category as JobCategory) || 'D');
    return cat === activeCategory;
  });

  const categoryReadyJobCards = jobCards.filter((jc) => getCardCategory(jc) === activeCategory);

  const getJobCardGoodRemaining = (jc: any) => {
    const alreadyDispatched = (jc?.dispatches || []).reduce(
      (s: number, d: any) => s + Number(d.dispatchedQty || 0),
      0,
    );
    const base = Number(jc?.totalPcbQty || jc?.custPnlQty || jc?.totalQty || 0);
    const rej = Number(jc?.rejectedPcbQty || 0);
    return Math.max(0, base - rej - alreadyDispatched);
  };

  const applyJobCardToDispatchForm = (selectedJc: any, openModal = false) => {
    const goodQty = selectedJc ? getJobCardGoodRemaining(selectedJc) : '';
    const dest =
      selectedJc?.customerPO?.customer?.shippingAddress ||
      selectedJc?.customerPO?.customer?.address ||
      (selectedJc?.customerPO?.customer?.companyName ? `${selectedJc.customerPO.customer.companyName} - Store` : '') ||
      (selectedJc?.customerCode ? `${selectedJc.customerCode} - Store` : '');
    const custPhone = selectedJc?.customerPO?.customer?.phone || '';
    setDispatchForm((prev) => ({
      ...prev,
      jobCardId: selectedJc?.id || '',
      dispatchedQty: goodQty ? String(goodQty) : prev.dispatchedQty,
      destination: dest || prev.destination,
      contactNumber: custPhone || prev.contactNumber,
    }));
    if (openModal) {
      setErrorMsg('');
      setIsDispatchModalOpen(true);
    }
  };

  const filteredReadyJobCards = categoryReadyJobCards.filter((jc: any) => {
    const q = searchTerm.toLowerCase().trim();
    if (!q) return true;
    return (
      String(jc.jobCardNo || '').toLowerCase().includes(q) ||
      String(jc.rfePartCode || '').toLowerCase().includes(q) ||
      String(jc.customerPartNo || '').toLowerCase().includes(q) ||
      String(jc.customerCode || jc.customerPO?.customer?.companyName || '').toLowerCase().includes(q) ||
      String(jc.product?.name || '').toLowerCase().includes(q)
    );
  });

  const visibleReadyJobCards = showAllReady ? filteredReadyJobCards : filteredReadyJobCards.slice(0, 50);

  const failedCount = categoryDispatches.filter((d) => d.deliveryStatus === "FAILED").length;

  const filteredDispatches = categoryDispatches.filter((d) => {
    if (statusFilter !== "ALL" && d.deliveryStatus !== statusFilter) return false;
    const q = searchTerm.toLowerCase();
    if (!q) return true;
    return (
      d.dispatchNo?.toLowerCase().includes(q) ||
      d.jobCard?.jobCardNo?.toLowerCase().includes(q) ||
      d.destination?.toLowerCase().includes(q) ||
      d.courierName?.toLowerCase().includes(q)
    );
  });

  const totalDispatches = categoryDispatches.length;
  const inTransitCount = categoryDispatches.filter((d) => d.deliveryStatus === "DISPATCHED").length;
  const deliveredCount = categoryDispatches.filter((d) => d.deliveryStatus === "DELIVERED").length;
  const totalVolumeDispatched = categoryDispatches.reduce((acc, curr) => acc + (curr.dispatchedQty || 0), 0);

  return (
    <div className="space-y-6 p-6 max-w-[1400px] mx-auto pb-16 bg-slate-100 min-h-screen text-slate-900 font-sans">
      
      {/* Top Banner & Header */}
      <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
            <Truck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 tracking-tight">Dispatch & Delivery Logistics Master</h1>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-mono bg-blue-50 text-blue-700 font-semibold border border-blue-200">
                Gate Pass & Challan Hub
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Create gate passes, track outbound shipments, manage carrier LR numbers & log customer delivery acknowledgments.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={handleOpenKpiModal}
            className="bg-slate-900 hover:bg-slate-800 text-white font-bold px-4 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-all shadow-sm shrink-0 cursor-pointer"
            title="Check KPI threshold limits & send free SMTP email alerts"
          >
            <Mail className="w-4 h-4 text-amber-400" />
            <span>KPI Email Alerts</span>
          </button>

          <button
            onClick={() => {
              setDispatchForm((prev) => ({ ...prev, jobCardId: '' }));
              setIsDispatchModalOpen(true);
            }}
            className="bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold px-5 py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 transition-all shadow-sm shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            <span>{JOB_CATEGORY_META[activeCategory].dispatchTitle}</span>
          </button>
        </div>
      </div>

      {/* 3 Separate Job Dispatch Options (D, S, M) */}
      <div className={`bg-white border border-slate-200 p-3 rounded-2xl shadow-sm grid grid-cols-1 ${lockedCategory ? 'sm:grid-cols-1' : 'sm:grid-cols-3'} gap-2.5`}>
        {(lockedCategory ? [lockedCategory] : (['D', 'S', 'M'] as JobCategory[])).map((cat, idx) => {
          const meta = JOB_CATEGORY_META[cat];
          const isSelected = activeCategory === cat;
          const catDispCount = dispatches.filter((d) => (d.jobCard ? getCardCategory(d.jobCard) : (d.category || 'D')) === cat).length;
          const catReadyCount = jobCards.filter((jc) => getCardCategory(jc) === cat).length;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(cat)}
              className={`px-4 py-3 rounded-xl text-xs font-extrabold flex items-center justify-between gap-2 border transition-all cursor-pointer ${
                isSelected ? meta.activeTabClass : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <span>{idx + 1}. {meta.dispatchTitle}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${isSelected ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'}`}>
                {catReadyCount} Ready / {catDispCount} Sent
              </span>
            </button>
          );
        })}
      </div>

      {/* Error Notification */}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-xl text-xs flex items-center justify-between shadow-2xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600" />
            <span className="font-semibold">{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg('')} className="text-rose-700 hover:text-rose-900 font-bold text-sm">✕</button>
        </div>
      )}

      {/* Success Notification */}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-xl text-xs flex items-center justify-between shadow-2xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span className="font-semibold">{successMsg}</span>
          </div>
          <button onClick={() => setSuccessMsg('')} className="text-emerald-700 hover:text-emerald-900 font-bold text-sm">✕</button>
        </div>
      )}

      {/* Metrics Overview Cards (clickable status shortcuts) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setStatusFilter("ALL")}
          className={`text-left bg-white border p-4 rounded-xl flex items-center gap-3.5 shadow-sm transition-all cursor-pointer ${
            statusFilter === "ALL" ? "border-blue-500 ring-2 ring-blue-500/15" : "border-slate-200 hover:border-slate-300"
          }`}
        >
          <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Total Outbound Shipments</p>
            <p className="text-lg font-bold text-slate-900 mt-0.5">{totalDispatches} Gate Passes</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter("DISPATCHED")}
          className={`text-left bg-white border p-4 rounded-xl flex items-center gap-3.5 shadow-sm transition-all cursor-pointer ${
            statusFilter === "DISPATCHED" ? "border-amber-500 ring-2 ring-amber-500/20" : "border-slate-200 hover:border-amber-300"
          }`}
        >
          <div className="w-10 h-10 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shrink-0">
            <Navigation className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Dispatched / In Transit</p>
            <p className="text-lg font-bold text-amber-700 mt-0.5">{inTransitCount} In Transit</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setStatusFilter("DELIVERED")}
          className={`text-left bg-white border p-4 rounded-xl flex items-center gap-3.5 shadow-sm transition-all cursor-pointer ${
            statusFilter === "DELIVERED" ? "border-emerald-500 ring-2 ring-emerald-500/20" : "border-slate-200 hover:border-emerald-300"
          }`}
        >
          <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Delivered &amp; Signed</p>
            <p className="text-lg font-bold text-emerald-700 mt-0.5">{deliveredCount} Completed</p>
          </div>
        </button>

        <div className="bg-white border border-slate-200 p-4 rounded-xl flex items-center gap-3.5 shadow-sm">
          <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 shrink-0">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-slate-500">Total Volume Shipped</p>
            <p className="text-lg font-bold text-slate-900 mt-0.5">{totalVolumeDispatched.toLocaleString()} PCBs</p>
          </div>
        </div>
      </div>

      {/* Search & Status Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-sm">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by Gate Pass #, Job Card #, Destination, Carrier..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-10 py-2 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-amber-500 font-medium"
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-700"
            >
              ✕
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: "ALL" as const, label: `All (${totalDispatches})`, activeCls: "bg-slate-900 text-white border-slate-900" },
            { key: "READY" as const, label: `Ready to Dispatch (${categoryReadyJobCards.length})`, activeCls: "bg-blue-600 text-white border-blue-600" },
            { key: "DISPATCHED" as const, label: `Dispatched (${inTransitCount})`, activeCls: "bg-amber-600 text-white border-amber-600" },
            { key: "DELIVERED" as const, label: `Delivered (${deliveredCount})`, activeCls: "bg-emerald-600 text-white border-emerald-600" },
            { key: "FAILED" as const, label: `Failed (${failedCount})`, activeCls: "bg-rose-600 text-white border-rose-600" },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                statusFilter === tab.key
                  ? tab.activeCls
                  : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <span className="text-xs text-slate-500 font-mono hidden xl:inline shrink-0">
          {statusFilter === "READY"
            ? `${filteredReadyJobCards.length} of ${categoryReadyJobCards.length} Ready`
            : `${filteredDispatches.length} of ${categoryDispatches.length}`}
        </span>
      </div>

      {/* Main Dispatches Table (Gate Passes Sent) */}
      {statusFilter !== "READY" && (
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-4 whitespace-nowrap">Gate Pass / Dispatch #</th>
                <th className="py-3.5 px-4">Customer & Job Card</th>
                <th className="py-3.5 px-4">Carrier & Destination</th>
                <th className="py-3.5 px-4 text-right whitespace-nowrap">Shipped Qty</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Delivery Status</th>
                <th className="py-3.5 px-4 text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filteredDispatches.map((dispatch) => (
                <tr key={dispatch.id} className="hover:bg-slate-50/80 transition-colors">
                  
                  {/* Gate Pass # */}
                  <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                    <span className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 shadow-2xs inline-block">
                      {dispatch.dispatchNo}
                    </span>
                    <div className="text-[10px] text-slate-500 font-normal mt-1 flex items-center gap-1">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      <span>{format(new Date(dispatch.createdAt), "dd MMM yyyy, HH:mm")}</span>
                    </div>
                  </td>

                  {/* Customer & Job Card */}
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-2">
                      <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="font-semibold text-slate-900">{dispatch.jobCard?.customerPO?.customer?.companyName || '—'}</span>
                    </div>
                    <div className="mt-1 pl-5 flex items-center gap-1.5 font-mono text-[11px]">
                      <span className="px-2 py-0.5 rounded bg-blue-50 border border-blue-200 text-blue-700 font-bold">
                        JC: {dispatch.jobCard?.jobCardNo || '—'}
                      </span>
                    </div>
                  </td>

                  {/* Carrier & Destination */}
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-slate-900">{dispatch.courierName || dispatch.deliveryPartner || "Local Transport"}</div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      LR / Vehicle: <span className="font-bold text-slate-700">{dispatch.trackingLrNo || dispatch.vehicleNo || '—'}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1 font-mono">
                      <MapPin className="h-3 w-3 text-amber-600 shrink-0" />
                      <span className="truncate max-w-[200px] inline-block">{dispatch.destination}</span>
                    </div>
                  </td>

                  {/* Shipped Qty */}
                  <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-900 text-sm whitespace-nowrap">
                    {(dispatch.dispatchedQty || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">pcs</span>
                  </td>

                  {/* Status */}
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    {dispatch.deliveryStatus === "DISPATCHED" && (
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 inline-flex items-center gap-1 shadow-2xs">
                        <Navigation className="w-3.5 h-3.5 text-amber-600 animate-pulse" /> IN TRANSIT
                      </span>
                    )}
                    {dispatch.deliveryStatus === "DELIVERED" && (
                      <div className="flex flex-col gap-1 items-start">
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1 shadow-2xs">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> DELIVERED
                        </span>
                        {dispatch.receiverName && (
                          <span className="text-[11px] text-slate-500 font-medium">
                            Receiver: <strong className="text-slate-800">{dispatch.receiverName}</strong>
                          </span>
                        )}
                        {dispatch.deliveryPhotoUrl && (
                          <button
                            type="button"
                            onClick={() => setPhotoLightbox(dispatch.deliveryPhotoUrl)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[10px] font-bold cursor-pointer transition-colors"
                            title="Click to view signed proof of delivery challan"
                          >
                            <ImageIcon className="w-3 h-3 text-blue-600" />
                            <span>View Signed POD</span>
                          </button>
                        )}
                      </div>
                    )}
                    {dispatch.deliveryStatus === "FAILED" && (
                      <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 inline-flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5 text-rose-600" /> FAILED
                      </span>
                    )}
                  </td>

                  {/* Actions */}
                  <td className="py-3.5 px-4 text-right">
                    <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-[220px]">
                      
                      {dispatch.deliveryPhotoUrl && (
                        <button
                          onClick={() => setPhotoLightbox(dispatch.deliveryPhotoUrl)}
                          className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl transition-all inline-flex items-center gap-1 text-xs font-semibold shadow-2xs cursor-pointer"
                          title="View Proof of Delivery Challan"
                        >
                          <Eye className="w-3.5 h-3.5 text-blue-600" />
                          <span>View POD</span>
                        </button>
                      )}

                      <Link
                        href={`/challan-pdf/${encodeURIComponent(dispatch.dispatchNo || dispatch.id)}`}
                        target="_blank"
                        className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl transition-all inline-flex items-center gap-1 text-xs font-semibold shadow-2xs cursor-pointer"
                        title="View & Print Official Delivery Challan PDF"
                      >
                        <FileText className="w-3.5 h-3.5 text-blue-600" />
                        <span className="hidden lg:inline">Challan PDF</span>
                      </Link>

                      {dispatch.deliveryStatus === "DISPATCHED" && (
                        <button
                          onClick={() => handleOpenDeliveryModal(dispatch)}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl transition-all shadow-sm text-xs inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Confirm Delivery</span>
                        </button>
                      )}

                      {dispatch.deliveryStatus === "DELIVERED" && !dispatch.deliveryPhotoUrl && (
                        <button
                          onClick={() => handleOpenDeliveryModal(dispatch)}
                          className="px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl transition-all text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          title="Attach signed delivery challan photo"
                        >
                          <Upload className="w-3.5 h-3.5 text-slate-600" />
                          <span>Attach POD</span>
                        </button>
                      )}

                      {(() => {
                        const rawTargetPhone = getDispatchTargetPhone(dispatch);
                        const phone = normalizeSharePhone(rawTargetPhone);
                        const mode: "DISPATCH" | "DELIVERY" =
                          dispatch.deliveryStatus === "DELIVERED" || dispatch.deliveryStatus === "FAILED"
                            ? "DELIVERY"
                            : "DISPATCH";
                        const rawMessage = buildDispatchShareMessage(dispatch, mode);
                        const msg = encodeURIComponent(rawMessage);
                        const waHref = buildWhatsAppUrl(phone, rawMessage, false);
                        return (
                          <>
                            <a
                              href={waHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => handleDirectWhatsAppOpen(e, phone, rawMessage)}
                              className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl transition-all inline-flex items-center gap-1 text-xs font-bold shadow-2xs shrink-0"
                              title={`Open WhatsApp chat directly for +${phone || "919924500464"}`}
                            >
                              <MessageCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              <span>WhatsApp</span>
                            </a>
                            <a
                              href={phone ? `sms:+${phone}?body=${msg}` : `sms:?body=${msg}`}
                              className="px-2.5 py-1.5 bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200 rounded-xl transition-all inline-flex items-center gap-1 text-xs font-bold shadow-2xs shrink-0"
                              title={`Open SMS chat directly for +${phone || "919924500464"}`}
                            >
                              <MessageSquare className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                              <span>SMS</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleOpenShareModal(dispatch)}
                              className="px-2 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 rounded-xl transition-all inline-flex items-center gap-1 text-xs font-bold shadow-2xs cursor-pointer shrink-0"
                              title={`Edit number / message (Current: ${rawTargetPhone})`}
                            >
                              <Send className="w-3.5 h-3.5 text-slate-500" />
                            </button>
                          </>
                        );
                      })()}

                      {isSuperAdmin && (
                        <button
                          type="button"
                          disabled={deletingDispatchId === dispatch.id}
                          onClick={() => handleDeleteDispatch(dispatch)}
                          className="px-2 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl transition-all inline-flex items-center gap-1 text-xs font-bold shadow-2xs cursor-pointer shrink-0 disabled:opacity-50"
                          title={`Delete Gate Pass ${dispatch.dispatchNo}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                    </div>
                  </td>

                </tr>
              ))}

              {filteredDispatches.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <Package className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="text-sm font-medium">No dispatch records found.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* Packing / Completed Job Cards Ready to Dispatch */}
      {(statusFilter === "READY" || statusFilter === "ALL") && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
          <div className="px-5 py-3.5 border-b border-slate-200 bg-blue-50/70 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Packing &amp; Completed Job Cards — Ready to Dispatch ({filteredReadyJobCards.length})
              </h2>
              <p className="text-[11px] text-slate-500">
                Completed {activeCategory} Number job cards waiting for Gate Pass / Dispatch challan creation.
              </p>
            </div>
            {filteredReadyJobCards.length > 50 && (
              <button
                type="button"
                onClick={() => setShowAllReady((prev) => !prev)}
                className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {showAllReady ? "Show First 50" : `Show All (${filteredReadyJobCards.length})`}
              </button>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">Job Card #</th>
                  <th className="py-3 px-4">Customer &amp; Part</th>
                  <th className="py-3 px-4 whitespace-nowrap">Stage / Status</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Good Qty (PCB / SQM)</th>
                  <th className="py-3 px-4 whitespace-nowrap">Completed</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {visibleReadyJobCards.map((jc: any) => {
                  const remGood = getJobCardGoodRemaining(jc);
                  const baseQty = Number(jc.totalPcbQty || jc.custPnlQty || jc.totalQty || 0);
                  const areaSqm = Number(jc.custPnlAreaSqm || jc.prodPnlAreaSqm || 0);
                  const remSqm = baseQty > 0 && areaSqm > 0 ? (areaSqm * remGood) / baseQty : areaSqm;
                  const custName = jc.customerPO?.customer?.companyName || jc.customerCode || "—";
                  const partLabel = jc.customerPartNo || jc.product?.name || "—";
                  const completedDate = jc.completedAt ? new Date(jc.completedAt) : null;
                  return (
                    <tr key={jc.id} className="hover:bg-blue-50/40 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900">{jc.jobCardNo}</div>
                        <div className="text-[10px] font-mono text-slate-500">{jc.rfePartCode || "—"}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{custName}</div>
                        <div className="text-[11px] text-slate-500">{partLabel}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {jc.currentStageName || jc.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono whitespace-nowrap">
                        <div className="font-bold text-slate-900">{remGood.toLocaleString()} pcs</div>
                        <div className="text-[10px] text-slate-500">{remSqm.toFixed(2)} Sqm</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-600 text-[11px]">
                        {completedDate && !isNaN(completedDate.getTime())
                          ? completedDate.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
                          : "—"}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => applyJobCardToDispatchForm(jc, true)}
                            className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-lg text-[11px] inline-flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs"
                          >
                            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                            <span>{Array.isArray(jc.dispatches) && jc.dispatches.length > 0 ? "Dispatch Rem." : "Dispatch"}</span>
                          </button>
                          {isSuperAdmin && (
                            <button
                              type="button"
                              disabled={deletingJobCardId === jc.id}
                              onClick={() => handleDeleteReadyJobCard(jc)}
                              className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg transition-all cursor-pointer shadow-2xs disabled:opacity-50"
                              title={`Delete Job Card ${jc.jobCardNo}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredReadyJobCards.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      <Package className="w-7 h-7 text-slate-300 mx-auto mb-1.5" />
                      <p className="text-xs font-medium">No completed job cards waiting for dispatch.</p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal 1: Create Dispatch */}
      {isDispatchModalOpen && (
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-xl p-6 space-y-6 my-8 animate-in fade-in zoom-in-95 duration-200 text-slate-900">
            <div className="flex justify-between items-center border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 font-bold shrink-0">
                  <Truck className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{JOB_CATEGORY_META[activeCategory].dispatchTitle}</h2>
                  <p className="text-xs text-slate-500 font-mono">DELIVERY CHALLAN ENTRY • {activeCategory} NUMBER ONLY</p>
                </div>
              </div>
              <button
                onClick={() => setIsDispatchModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 text-sm font-bold p-1 rounded-lg hover:bg-slate-100 transition-colors"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateDispatch} className="space-y-4 text-xs">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">SELECT COMPLETED {activeCategory} NUMBER JOB CARD *</label>
                <select
                  required
                  value={dispatchForm.jobCardId}
                  onChange={(e) => {
                    const selectedJc = categoryReadyJobCards.find((jc: any) => jc.id === e.target.value);
                    applyJobCardToDispatchForm(selectedJc);
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-amber-500 font-medium"
                >
                  <option value="">-- Choose {activeCategory} Number Job Card Ready for Dispatch --</option>
                  {categoryReadyJobCards.map((jc: any) => (
                    <option key={jc.id} value={jc.id}>
                      {jc.jobCardNo} ({jc.rfePartCode || '—'}) — {jc.customerPartNo || jc.product?.name || 'PCB'} ({jc.totalPcbQty || jc.totalQty || 0} PCS)
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">DISPATCHED QTY (PCS) *</label>
                  <input
                    type="number"
                    required
                    value={dispatchForm.dispatchedQty}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, dispatchedQty: e.target.value })}
                    placeholder="e.g. 2500"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-slate-900 font-mono font-bold text-xs focus:bg-white focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">CARRIER / LOGISTICS PARTNER</label>
                  <input
                    type="text"
                    value={dispatchForm.courierName}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, courierName: e.target.value })}
                    placeholder="e.g. VRL Express, BlueDart"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-amber-500 font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">VEHICLE NUMBER</label>
                  <input
                    type="text"
                    value={dispatchForm.vehicleNo}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, vehicleNo: e.target.value })}
                    placeholder="e.g. MH-12-AB-1234"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-slate-900 font-mono text-xs focus:bg-white focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">TRACKING / LR NUMBER</label>
                  <input
                    type="text"
                    value={dispatchForm.trackingLrNo}
                    onChange={(e) => setDispatchForm({ ...dispatchForm, trackingLrNo: e.target.value })}
                    placeholder="e.g. LR-889977"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-slate-900 font-mono text-xs focus:bg-white focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">CUSTOMER / ALERT MOBILE NUMBER (WHATSAPP & SMS)</label>
                <input
                  type="text"
                  value={dispatchForm.contactNumber}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, contactNumber: e.target.value })}
                  placeholder="e.g. 9924500464"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-slate-900 font-mono text-xs focus:bg-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">DESTINATION DELIVERY ADDRESS *</label>
                <textarea
                  rows={2}
                  required
                  value={dispatchForm.destination}
                  onChange={(e) => setDispatchForm({ ...dispatchForm, destination: e.target.value })}
                  placeholder="Full delivery address with contact person..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-amber-500 resize-none font-medium"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsDispatchModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold transition-all shadow-sm"
                >
                  Save & Generate Gate Pass
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Confirm Delivery & Attach POD */}
      {isDeliveryModalOpen && selectedDispatch && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-lg p-6 space-y-5 text-slate-900 animate-in fade-in zoom-in-95 duration-200 my-auto">
            <div className="flex justify-between items-center border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 font-bold shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Confirm Customer Delivery (POD)</h2>
                  <p className="text-xs text-slate-500 font-mono">{selectedDispatch.dispatchNo} • {selectedDispatch.jobCard?.jobCardNo || 'Dispatch Record'}</p>
                </div>
              </div>
              <button
                onClick={() => setIsDeliveryModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 text-sm font-bold p-1 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleUpdateDelivery} className="space-y-4 text-xs font-sans">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">DELIVERY STATUS</label>
                <select
                  value={deliveryForm.deliveryStatus}
                  onChange={(e) => setDeliveryForm({ ...deliveryForm, deliveryStatus: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-slate-900 font-bold text-xs focus:bg-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="DELIVERED">DELIVERED (Handed Over with Signed Challan)</option>
                  <option value="FAILED">FAILED / ATTEMPTED DELIVERY</option>
                  <option value="DISPATCHED">STILL IN TRANSIT</option>
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    RECEIVER NAME <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={deliveryForm.receiverName}
                    onChange={(e) => setDeliveryForm({ ...deliveryForm, receiverName: e.target.value })}
                    placeholder="Customer rep who signed challan..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-emerald-500 font-medium"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">RECEIVER MOBILE</label>
                  <input
                    type="text"
                    value={deliveryForm.receiverMobile}
                    onChange={(e) => setDeliveryForm({ ...deliveryForm, receiverMobile: e.target.value })}
                    placeholder="e.g. +91 98765 43210"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-slate-900 font-mono text-xs focus:bg-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {/* Proof of Delivery Photo Upload */}
              <div className="space-y-2 pt-1 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-bold text-slate-800">
                    SIGNED CHALLAN / PROOF OF DELIVERY (POD) PHOTO
                  </label>
                  {deliveryForm.deliveryPhotoUrl && (
                    <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Attached
                    </span>
                  )}
                </div>

                <input
                  type="file"
                  id="dispatchPodPhotoInput"
                  accept="image/*"
                  capture="environment"
                  onClick={(e) => {
                    (e.target as HTMLInputElement).value = '';
                  }}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      await handleProcessPodPhoto(file);
                    }
                  }}
                  className="hidden"
                />

                {deliveryForm.deliveryPhotoUrl ? (
                  <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        onClick={() => setPhotoLightbox(deliveryForm.deliveryPhotoUrl)}
                        className="relative group cursor-pointer w-14 h-14 rounded-lg border border-slate-300 shrink-0 bg-white overflow-hidden shadow-2xs"
                        title="Click to view full photo"
                      >
                        <img
                          src={deliveryForm.deliveryPhotoUrl}
                          alt="Delivery Proof"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                        />
                        <div className="absolute inset-0 bg-slate-900/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                          <Eye className="w-4 h-4" />
                        </div>
                      </div>
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 text-xs truncate">Signed Delivery Challan Verified</p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {deliveryForm.deliveryPhotoUrl.startsWith('data:') ? 'Image uploaded from device (Compressed Base64)' : deliveryForm.deliveryPhotoUrl}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPhotoLightbox(deliveryForm.deliveryPhotoUrl)}
                        className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Inspect</span>
                      </button>
                      <label
                        htmlFor="dispatchPodPhotoInput"
                        className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Replace</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setDeliveryForm((prev) => ({ ...prev, deliveryPhotoUrl: '' }))}
                        className="px-2 py-1.5 bg-white hover:bg-rose-50 text-rose-600 border border-slate-300 hover:border-rose-300 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                        title="Remove photo"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className="border border-dashed border-slate-300 hover:border-slate-500 rounded-xl p-4 bg-slate-50 transition-colors text-center cursor-pointer group"
                    onClick={() => document.getElementById('dispatchPodPhotoInput')?.click()}
                  >
                    <div className="w-9 h-9 rounded-full bg-slate-200 group-hover:bg-slate-900 group-hover:text-white text-slate-700 flex items-center justify-center transition-colors mx-auto mb-2">
                      <Camera className="w-4 h-4" />
                    </div>
                    <span className="block text-xs font-bold text-slate-800">
                      {isUploadingPhoto ? 'Compressing and attaching...' : 'Click to upload signed challan photo, or take camera picture'}
                    </span>
                    <span className="block text-[11px] text-slate-500 font-normal mt-0.5">
                      Supports PNG, JPG, WEBP • Auto-compressed for instant sync
                    </span>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">DELIVERY REMARKS</label>
                <textarea
                  rows={2}
                  value={deliveryForm.deliveryRemarks}
                  onChange={(e) => setDeliveryForm({ ...deliveryForm, deliveryRemarks: e.target.value })}
                  placeholder="Acknowledged in good condition without damage..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-slate-900 text-xs focus:bg-white focus:outline-none focus:border-emerald-500 resize-none font-medium"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsDeliveryModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingDelivery}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingDelivery ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving POD...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Confirm Delivery & Save POD</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal 3: 1-Click WhatsApp / SMS Share (Free Forever) */}
      {shareModalDispatch && (() => {
        const cleanedPhone = normalizeSharePhone(sharePhone);
        const encodedText = encodeURIComponent(shareMessage);
        const waHref = cleanedPhone
          ? `https://wa.me/${cleanedPhone}?text=${encodedText}`
          : `https://wa.me/?text=${encodedText}`;
        const smsHref = cleanedPhone
          ? `sms:+${cleanedPhone}?body=${encodedText}`
          : `sms:?body=${encodedText}`;
        return (
          <div
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto"
            onClick={() => setShareModalDispatch(null)}
          >
            <div
              className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-lg p-6 space-y-4 text-slate-900"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex justify-between items-center border-b border-slate-100 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Send on WhatsApp / SMS (Free)</h2>
                    <p className="text-[11px] text-slate-500 font-mono">
                      {shareModalDispatch.dispatchNo} • JC: {shareModalDispatch.jobCard?.jobCardNo || '—'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShareModalDispatch(null)}
                  className="text-slate-400 hover:text-slate-700 text-sm font-bold p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShareMode("DISPATCH");
                    setShareMessage(buildDispatchShareMessage(shareModalDispatch, "DISPATCH"));
                  }}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    shareMode === "DISPATCH"
                      ? "bg-amber-500 text-slate-950 border-amber-500"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Dispatch Message
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShareMode("DELIVERY");
                    setShareMessage(buildDispatchShareMessage(shareModalDispatch, "DELIVERY"));
                  }}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    shareMode === "DELIVERY"
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                  }`}
                >
                  Delivery / POD Message
                </button>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  RECIPIENT MOBILE NUMBER (With or without +91)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={sharePhone}
                    onChange={(e) => setSharePhone(e.target.value)}
                    placeholder="e.g. 9924500464"
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-slate-900 font-mono text-xs focus:bg-white focus:outline-none focus:border-emerald-500"
                  />
                  <button
                    type="button"
                    onClick={handleSaveDefaultNotifyPhone}
                    className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-[11px] font-bold whitespace-nowrap cursor-pointer"
                    title="Use this number automatically when a dispatch has no saved phone"
                  >
                    Set Default
                  </button>
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  Active 1-click WhatsApp / SMS number: <span className="font-mono font-semibold text-slate-600">{defaultNotifyPhone}</span>. Change and click &quot;Set Default&quot; to update.
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold text-slate-600">MESSAGE PREVIEW</label>
                  <button
                    type="button"
                    onClick={handleCopyShareMessage}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
                  >
                    {copiedShareMsg ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedShareMsg ? "Copied!" : "Copy Text"}</span>
                  </button>
                </div>
                <textarea
                  rows={8}
                  value={shareMessage}
                  onChange={(e) => setShareMessage(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-slate-900 text-xs font-mono leading-relaxed focus:bg-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
                <a
                  href={smsHref}
                  className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-all shadow-sm"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Open SMS App</span>
                </a>
                <a
                  href={waHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => handleDirectWhatsAppOpen(e, cleanedPhone, shareMessage)}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-all shadow-sm"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Send on WhatsApp</span>
                </a>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal 4: KPI Threshold Email Alerts (Free SMTP) */}
      {isKpiModalOpen && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center z-50 p-4 overflow-y-auto"
          onClick={() => setIsKpiModalOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-2xl p-6 space-y-5 text-slate-900 my-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center border-b border-slate-100 pb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
                  <BellRing className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900">KPI Threshold Monitor & Email Alerts</h2>
                  <p className="text-[11px] text-slate-500">
                    Free automated SMTP email alerts when KPIs cross set limits (Dispatch & POD emails fire automatically).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsKpiModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 text-sm font-bold p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {kpiFeedback && (
              <div
                className={`px-3.5 py-2.5 rounded-xl text-xs font-semibold border ${
                  kpiFeedback.type === "ok"
                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                    : "bg-rose-50 text-rose-800 border-rose-200"
                }`}
              >
                {kpiFeedback.text}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-[11px]">
              <label className="bg-slate-50 border border-slate-200 rounded-xl p-2">
                <span className="block font-bold text-slate-500 mb-1">Max Rej %</span>
                <input
                  type="number"
                  step="0.5"
                  value={kpiLimits.maxRejectionPct}
                  onChange={(e) => setKpiLimits((p) => ({ ...p, maxRejectionPct: Number(e.target.value) }))}
                  className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 font-mono font-bold text-slate-900"
                />
              </label>
              <label className="bg-slate-50 border border-slate-200 rounded-xl p-2">
                <span className="block font-bold text-slate-500 mb-1">Max QC Lots</span>
                <input
                  type="number"
                  value={kpiLimits.maxPendingQcLots}
                  onChange={(e) => setKpiLimits((p) => ({ ...p, maxPendingQcLots: Number(e.target.value) }))}
                  className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 font-mono font-bold text-slate-900"
                />
              </label>
              <label className="bg-slate-50 border border-slate-200 rounded-xl p-2">
                <span className="block font-bold text-slate-500 mb-1">Delay Days</span>
                <input
                  type="number"
                  value={kpiLimits.maxInTransitDays}
                  onChange={(e) => setKpiLimits((p) => ({ ...p, maxInTransitDays: Number(e.target.value) }))}
                  className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 font-mono font-bold text-slate-900"
                />
              </label>
              <label className="bg-slate-50 border border-slate-200 rounded-xl p-2">
                <span className="block font-bold text-slate-500 mb-1">Max Low RM</span>
                <input
                  type="number"
                  value={kpiLimits.maxLowStockItems}
                  onChange={(e) => setKpiLimits((p) => ({ ...p, maxLowStockItems: Number(e.target.value) }))}
                  className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 font-mono font-bold text-slate-900"
                />
              </label>
              <label className="bg-slate-50 border border-slate-200 rounded-xl p-2 col-span-2 sm:col-span-1">
                <span className="block font-bold text-slate-500 mb-1">Min Disp/Day</span>
                <input
                  type="number"
                  value={kpiLimits.minDailyDispatchQty}
                  onChange={(e) => setKpiLimits((p) => ({ ...p, minDailyDispatchQty: Number(e.target.value) }))}
                  className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1 font-mono font-bold text-slate-900"
                />
              </label>
            </div>

            {kpiLoading ? (
              <div className="py-8 text-center text-xs text-slate-500">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-500" />
                Checking live ERP KPIs...
              </div>
            ) : kpiReport?.metrics ? (
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-[10px] font-mono uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">KPI Metric</th>
                      <th className="py-2.5 px-3 text-right">Actual</th>
                      <th className="py-2.5 px-3 text-center">Limit</th>
                      <th className="py-2.5 px-3 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {kpiReport.metrics.map((m: any) => (
                      <tr key={m.key}>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900">{m.label}</div>
                          <div className="text-[10px] text-slate-500">{m.detail}</div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                          {m.actual} {m.unit}
                        </td>
                        <td className="py-2.5 px-3 text-center text-slate-600 font-mono text-[11px]">
                          {m.limitType === "INFO" ? "Info" : `${m.limitType} ${m.limitValue} ${m.unit}`}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          {m.breached ? (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              ALERT
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              OK
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            {kpiReport?.recipients?.length > 0 && (
              <div className="text-[11px] text-slate-500">
                Alert email recipients:{" "}
                <span className="font-mono font-semibold text-slate-700">
                  {kpiReport.recipients.join(", ")}
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={kpiSendEvenIfOk}
                  onChange={(e) => setKpiSendEvenIfOk(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span>Send summary email even if all KPIs are OK</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={fetchKpiReport}
                  disabled={kpiLoading}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${kpiLoading ? "animate-spin" : ""}`} />
                  <span>Refresh</span>
                </button>
                <button
                  type="button"
                  onClick={handleSendKpiAlertEmail}
                  disabled={kpiSending}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-sm"
                >
                  {kpiSending ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>{kpiSending ? "Sending..." : "Send KPI Alert Email"}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox Photo Preview Modal */}
      {photoLightbox && (
        <div 
          className="fixed inset-0 bg-slate-950/85 backdrop-blur-md z-[100] flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={() => setPhotoLightbox(null)}
        >
          <div 
            className="relative max-w-4xl max-h-[90vh] bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 bg-slate-950 border-b border-slate-800 text-white shrink-0">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span className="font-bold text-sm tracking-wide">Signed Delivery Challan / Proof of Delivery (POD)</span>
              </div>
              <div className="flex items-center gap-3">
                <a
                  href={photoLightbox}
                  download="proof-of-delivery.jpg"
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-blue-400 hover:text-blue-300 font-semibold underline flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Full Image</span>
                </a>
                <button
                  type="button"
                  onClick={() => setPhotoLightbox(null)}
                  className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 hover:text-white transition-colors cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="p-4 overflow-auto flex items-center justify-center max-h-[calc(90vh-60px)] bg-slate-950/50">
              <img 
                src={photoLightbox} 
                alt="Delivery Proof Document" 
                className="max-h-[75vh] w-auto max-w-full object-contain rounded-lg shadow-lg border border-slate-800"
              />
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

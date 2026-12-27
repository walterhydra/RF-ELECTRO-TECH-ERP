'use client';

import React, { useState, useEffect } from 'react';
import { TraceLine } from '@/components/layout/TraceLine';
import { Package, Clock, CheckCircle2, AlertCircle, Cpu, Paperclip, ExternalLink, RefreshCw } from 'lucide-react';
import { getApiBaseUrl } from '@/lib/utils';

interface PortalOrder {
  id: string;
  poNo: string;
  orderQty: number;
  poDate: string;
  expectedDeliveryDate: string;
  status: string;
  attachmentUrl?: string | null;
  product?: {
    name: string;
    code: string;
    specCardNo: string;
    pcbSize: string;
    layers: number;
  };
  jobCards?: {
    id: string;
    jobCardNo: string;
    status: string;
    totalQty: number;
    completedAt?: string | null;
  }[];
}

export default function PortalOrdersPage() {
  const [orders, setOrders] = useState<PortalOrder[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const fetchOrders = async () => {
    setIsLoading(true);
    setError('');
    try {
      const token = localStorage.getItem('portal_token') || localStorage.getItem('token');
      if (!token) {
        setOrders([]);
        setError('Please sign in to view your orders.');
        return;
      }

      const res = await fetch(`${getApiBaseUrl()}/portal/orders`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.message || 'Could not load orders from server.');
      }
      const data = await res.json();
      setOrders(Array.isArray(data.orders) ? data.orders : Array.isArray(data) ? data : []);
    } catch (e: any) {
      setError(e?.message || 'Failed to load orders.');
      setOrders([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders();
  }, []);

  const getStageInfo = (order: PortalOrder) => {
    const specNo = String(order.product?.specCardNo || '').toUpperCase();
    const isSingleSide = specNo.startsWith('S') || Number(order.product?.layers) === 1;
    const isMultilayer = specNo.startsWith('M') || Number(order.product?.layers) >= 4;
    const totalStages = isSingleSide ? 13 : isMultilayer ? 28 : 20;

    if (order.status === 'READY' || order.status === 'DISPATCHED') {
      return { stage: totalStages, totalStages, name: 'Final QC & Dispatch Ready', status: 'COMPLETED' as const };
    }
    if (!order.jobCards || order.jobCards.length === 0) {
      return { stage: 1, totalStages, name: 'Order Entry & CAM Engineering', status: 'IN_PROGRESS' as const };
    }
    const hasCompleted = order.jobCards.some((jc) => jc.status === 'COMPLETED');
    if (hasCompleted) {
      return { stage: Math.max(1, totalStages - 2), totalStages, name: 'Surface Finish & Final Inspection', status: 'IN_PROGRESS' as const };
    }
    return {
      stage: Math.max(2, Math.round(totalStages / 2)),
      totalStages,
      name: isSingleSide ? 'In Production (Single Side Flow)' : isMultilayer ? 'In Production (Multilayer Flow)' : 'In Production (Double Side Flow)',
      status: 'IN_PROGRESS' as const,
    };
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'OPEN':
        return <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-400 border border-blue-500/30">LOGGED / CAM PREP</span>;
      case 'IN_PRODUCTION':
        return <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">IN PRODUCTION</span>;
      case 'READY':
        return <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">READY FOR SHIPMENT</span>;
      case 'DISPATCHED':
        return <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-400 border border-purple-500/30">SHIPPED</span>;
      default:
        return <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-500/20 text-slate-400">{status}</span>;
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2.5">
            <Package className="w-7 h-7 text-amber-500" />
            <span>Your Active Orders & Production Status</span>
          </h1>
          <p className="text-xs text-slate-400 font-mono mt-1">
            REAL-TIME TRACEABILITY • CLIENT COMMITTED SCHEDULES • REDACTED SCRAP DATA
          </p>
        </div>

        <button
          onClick={fetchOrders}
          disabled={isLoading}
          className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-medium flex items-center gap-2 transition-all w-fit disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-amber-400' : ''}`} />
          <span>Refresh Tracking</span>
        </button>
      </div>

      {error && (
        <div className="bg-rose-500/10 border border-rose-500/30 text-rose-300 px-4 py-3 rounded-xl text-xs font-semibold flex items-center justify-between gap-3">
          <span>{error}</span>
          <button onClick={fetchOrders} className="underline cursor-pointer">Retry</button>
        </div>
      )}

      <div className="space-y-4">
        {orders.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center space-y-3">
            <Package className="w-12 h-12 text-slate-600 mx-auto" />
            <h3 className="text-base font-bold text-slate-300">No Orders Found</h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              You do not have any active purchase orders registered against your customer account yet.
            </p>
          </div>
        ) : (
          orders.map((order) => {
            const stageInfo = getStageInfo(order);
            return (
              <div key={order.id} className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-5 shadow-lg hover:border-slate-700 transition-all">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-mono text-amber-400 font-bold bg-amber-500/10 px-2.5 py-0.5 rounded border border-amber-500/20">
                        PO # {order.poNo}
                      </span>
                      {getStatusBadge(order.status)}
                    </div>
                    <h3 className="text-lg font-bold text-white flex items-center gap-2 pt-1">
                      <Cpu className="w-5 h-5 text-slate-400" />
                      <span>{order.product?.name || 'Custom PCB'}</span>
                      <span className="text-xs font-mono text-slate-400 bg-slate-800 px-2 py-0.5 rounded border border-slate-700">
                        [{order.product?.specCardNo || 'D000'}] • {order.product?.layers || 2}L
                      </span>
                    </h3>
                  </div>

                  <div className="text-right font-mono text-xs space-y-1 bg-slate-950 px-4 py-2.5 rounded-lg border border-slate-800">
                    <div className="flex items-center justify-end gap-2 text-slate-300">
                      <span className="text-slate-500">ORDERED QTY:</span>
                      <span className="font-bold text-white text-sm">{Number(order.orderQty ?? 0).toLocaleString()} PCS</span>
                    </div>
                    <div className="flex items-center justify-end gap-2 text-emerald-400">
                      <Clock className="w-3.5 h-3.5" />
                      <span>
                        EST. DELIVERY:{' '}
                        {order.expectedDeliveryDate && !isNaN(new Date(order.expectedDeliveryDate).getTime())
                          ? new Date(order.expectedDeliveryDate).toLocaleDateString().toUpperCase()
                          : 'TBD'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 bg-slate-950/60 p-4 rounded-xl border border-slate-800/80">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-slate-400">CURRENT MANUFACTURING STAGE:</span>
                    <span className="font-bold text-amber-400">{stageInfo.name}</span>
                  </div>
                  <TraceLine currentStageOrder={stageInfo.stage} totalStages={stageInfo.totalStages} status={stageInfo.status} />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-1 text-xs">
                  <div className="flex items-center gap-4 text-slate-400 font-mono text-[11px]">
                    <span>Logged: {new Date(order.poDate).toLocaleDateString()}</span>
                    <span>•</span>
                    <span>Job Cards: {order.jobCards?.length || 0} Launched</span>
                  </div>

                  <div className="flex items-center gap-3">
                    {order.attachmentUrl && (
                      <a
                        href={order.attachmentUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-amber-400 text-xs font-mono flex items-center gap-1.5 transition-colors border border-slate-700"
                      >
                        <Paperclip className="w-3.5 h-3.5 text-amber-400" />
                        <span>View PO / Spec PDF</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

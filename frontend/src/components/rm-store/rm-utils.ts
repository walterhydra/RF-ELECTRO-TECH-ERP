import { fetchApi, getApiBaseUrl } from '@/lib/utils';

export async function rmFetchJson<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetchApi(path, options);
  const text = await res.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  if (!res.ok) {
    if (res.status === 413) {
      throw new Error(
        'Upload size exceeds live server limit (413). Please upload smaller/compressed photos or a PDF under 800 KB.',
      );
    }
    const msg =
      (data && typeof data === 'object' && (Array.isArray(data.message) ? data.message.join(', ') : data.message)) ||
      `Request failed (${res.status})`;
    throw new Error(String(msg));
  }
  return data as T;
}

export function getRmUserRole(): string {
  if (typeof window === 'undefined') return '';
  return String(localStorage.getItem('userRole') || '').trim().toUpperCase();
}

export function isRmSuperAdmin(role?: string): boolean {
  const r = (role || getRmUserRole()).toUpperCase();
  return r === 'SUPER_ADMIN' || r === 'SUPER ADMIN';
}

export function canRmEditGateEntry(role?: string): boolean {
  const r = (role || getRmUserRole()).toUpperCase();
  return (
    r === 'SECURITY_GUARD' ||
    r === 'SECURITY GUARD' ||
    r === 'STORE_KEEPER' ||
    r === 'STORE KEEPER' ||
    isRmSuperAdmin(r)
  );
}

export function canRmVerifyStore(role?: string): boolean {
  const r = (role || getRmUserRole()).toUpperCase();
  return (
    r === 'STORE_KEEPER' ||
    r === 'STORE KEEPER' ||
    r === 'STORE_DISPATCH' ||
    r === 'STORE DISPATCH' ||
    r === 'DISPATCH MANAGER' ||
    isRmSuperAdmin(r)
  );
}

export function canRmEditIqc(role?: string): boolean {
  const r = (role || getRmUserRole()).toUpperCase();
  return r === 'IQC_INSPECTOR' || r === 'IQC INSPECTOR' || isRmSuperAdmin(r);
}

export function canRmManageMasters(role?: string): boolean {
  const r = (role || getRmUserRole()).toUpperCase();
  return (
    canRmVerifyStore(r) ||
    r === 'PRODUCTION_PLANNER' ||
    r === 'PRODUCTION PLANNER' ||
    r === 'PRODUCTION MANAGER' ||
    isRmSuperAdmin(r)
  );
}

export const RM_TRANSPORT_MODES = [
  'Car',
  'Bike',
  'Electric 3 Wheeler',
  'Electric 2 Wheeler',
  'Mini Truck',
  'Large Truck',
  'Container with Truck',
] as const;

export const RM_PROCESS_DEPARTMENTS = [
  'SHEARING',
  'DRILLING',
  'CIRCUIT PRINT & ETCH',
  'CCD',
  'AVI / QC',
  'MASKING PRINT',
  'LEGEND PRINT',
  'TOOL',
  'ROUTING',
  'V-CUT',
  'BBT',
  'OSP',
  'LACQUER',
  'HAL',
  'FQC (AI)',
  'PDI-AQL',
  'PACKING',
  'DISPATCH',
  'DRILL QC',
  'DML LINE',
  'PIT',
  'PLATING',
  'ETCHING',
  'AVI',
  'SS QC',
  'PISM',
  'PISM QC',
  'PCC',
  'CAM',
  'MAINTENANCE',
  'MARKETING',
  'ETP',
] as const;

export const RM_PURCHASERS = [
  'Paramveer Singh',
  'Robin Singh',
  'Manit Rathi',
  'Chanchal',
  'P. Lalpesh',
  'Dinesh Rana',
  'KP Giri',
  'Amit',
  'Mukhvinder Gill',
  'Varun',
] as const;

export const RM_UOMS = ['KG', 'Gram', 'Sheet', 'Ltr', 'Nos', 'Pair'] as const;

export const RM_PREDEFINED_SCRAP_MATERIALS = [
  'Spent Ammonia',
  'Spent HCl',
  'NG Photo Tool',
  'Solder & Copper Dust',
  'DS FR-4 Laminate Scrap',
  'SS MCPCB Laminate Scrap',
  'SS CEM-1 Laminate Scrap',
  'MCPCB PNL Border Scrap',
  'FR-4 PNL Border Scrap',
  'PIT Film Scrap',
  'Rejected PCB Scrap',
  'Other Metal Scrap',
  'PIT Fixture Scrap',
  'Other Plastic Scrap',
  'Copper Damage Scrap',
] as const;

export const RM_PR_PRIORITIES = [
  { key: 'TOP_MOST_URGENT', label: 'Top Most Urgent', cls: 'bg-rose-100 text-rose-800 border-rose-300' },
  { key: 'VERY_URGENT', label: 'Very Urgent', cls: 'bg-orange-100 text-orange-800 border-orange-300' },
  { key: 'URGENT', label: 'Urgent', cls: 'bg-amber-100 text-amber-800 border-amber-300' },
  { key: 'NORMAL', label: 'Normal', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  { key: 'ANYTIME', label: 'Anytime', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
] as const;

export const RM_PR_STATUS_OPTIONS = [
  'PENDING',
  'ASSIGNED_TO_PURCHASER',
  'UNDER_PROCESS',
  'PO_GENERATED',
  'PI_RECEIVED',
  'PARTIALLY_RECEIVED',
  'COMPLETED',
  'REJECTED',
  'CANCELLED',
] as const;

export const RM_SUPPLIER_RESPONSE_STATUSES = [
  'RESPONSE_PENDING',
  'RESPONSE_RECEIVED',
  'UNDER_REVIEW',
  'ACCEPTED',
  'FURTHER_CLARIFICATION_REQUIRED',
] as const;

export function formatPendingAge(fromDate?: string | Date | null, toDate?: string | Date | null): string {
  if (!fromDate) return '—';
  const start = new Date(fromDate).getTime();
  const end = toDate ? new Date(toDate).getTime() : Date.now();
  if (isNaN(start) || isNaN(end) || end < start) return '0h';
  const mins = Math.floor((end - start) / 60000);
  const d = Math.floor(mins / (60 * 24));
  const h = Math.floor((mins % (60 * 24)) / 60);
  const m = mins % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export const RM_IQC_CATEGORY_CODES = new Set(['RFMS1', 'RFMS3']);

export function isRmIqcRequiredCategory(categoryCode?: string | null): boolean {
  return RM_IQC_CATEGORY_CODES.has(String(categoryCode || '').trim().toUpperCase());
}

export function canRmPurchaseApprove(role?: string): boolean {
  const r = (role || getRmUserRole()).toUpperCase();
  return (
    r === 'PURCHASE_OFFICER' ||
    r === 'PURCHASE OFFICER' ||
    r === 'STORE_KEEPER' ||
    r === 'STORE KEEPER' ||
    isRmSuperAdmin(r)
  );
}

export function canRmApprove(role?: string): boolean {
  const r = (role || getRmUserRole()).toUpperCase();
  return (
    isRmSuperAdmin(r) ||
    r === 'PRODUCTION_PLANNER' ||
    r === 'PRODUCTION PLANNER' ||
    r === 'PRODUCTION MANAGER' ||
    r === 'PURCHASE_OFFICER' ||
    r === 'PURCHASE OFFICER' ||
    r === 'STORE_KEEPER' ||
    r === 'STORE KEEPER'
  );
}

export const RM_OVERALL_STATUS_LABEL: Record<string, string> = {
  NEW_GATE_ENTRY: 'New Gate Entry',
  PENDING_VERIFICATION: 'Pending for Verification',
  ON_HOLD: 'On Hold',
  REJECTED: 'Rejected',
  PASSED: 'Passed',
  PASS_UNDER_DEVIATION: 'Pass Under Deviation',
};

export function resolveRmUploadUrl(fileUrl?: string | null): string {
  if (!fileUrl) return '';
  if (/^https?:\/\//i.test(fileUrl) || fileUrl.startsWith('data:')) return fileUrl;
  const apiBase = getApiBaseUrl(); // e.g. http://localhost:3001/api/v1
  const origin = apiBase.replace(/\/api\/v1\/?$/i, '');
  return `${origin}${fileUrl.startsWith('/') ? '' : '/'}${fileUrl}`;
}

export function formatCurrency(val?: number | null): string {
  const n = Number(val || 0);
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatQty(val?: number | null, uom?: string): string {
  const n = Number(val || 0);
  const str = Number.isInteger(n) ? n.toLocaleString('en-IN') : n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return uom ? `${str} ${uom}` : str;
}

export function formatDate(val?: string | Date | null): string {
  if (!val) return '—';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function formatDateTime(val?: string | Date | null): string {
  if (!val) return '—';
  const d = new Date(val);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      try {
        URL.revokeObjectURL(objectUrl);
        const attempts = [
          { maxDim: 1280, quality: 0.76, maxLen: 320_000 },
          { maxDim: 1024, quality: 0.62, maxLen: 260_000 },
          { maxDim: 860, quality: 0.5, maxLen: 220_000 },
        ];
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable'));
          return;
        }
        let best = '';
        for (const { maxDim, quality, maxLen } of attempts) {
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          canvas.width = w;
          canvas.height = h;
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          best = canvas.toDataURL('image/jpeg', quality);
          if (best.length <= maxLen) break;
        }
        resolve(best);
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Failed to decode image for compression'));
    };
    img.src = objectUrl;
  });
}

function readRawDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export async function fileToBase64(file: File): Promise<string> {
  const type = String(file.type || '').toLowerCase();
  const isCompressibleImage =
    type.startsWith('image/') && !type.includes('svg') && !type.includes('gif');

  if (isCompressibleImage) {
    // Skip re-encoding if file is already tiny (< 140 KB)
    if (file.size <= 140 * 1024) {
      return readRawDataUrl(file);
    }
    try {
      const compressed = await compressImageToDataUrl(file);
      const rawEstLen = Math.ceil((file.size * 4) / 3) + 40;
      if (compressed && compressed.length < rawEstLen) {
        return compressed;
      }
    } catch {
      // Fallback to raw DataURL if browser cannot decode image on canvas (e.g. HEIC)
    }
  }
  return readRawDataUrl(file);
}

export function exportRowsToExcelCsv(fileName: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const esc = (v: any) => {
    const s = String(v ?? '');
    if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const csv = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const RM_STATUS_BADGE: Record<string, string> = {
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  OK: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  PASSED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  LIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  RECEIVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  SKIPPED_DIRECT_STORE: 'bg-sky-50 text-sky-700 border-sky-200',
  DIRECT_STORE: 'bg-sky-50 text-sky-700 border-sky-200',
  IQC: 'bg-violet-50 text-violet-700 border-violet-200',
  PASS_UNDER_DEVIATION: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  DISPOSED: 'bg-slate-100 text-slate-700 border-slate-200',
  NEW_GATE_ENTRY: 'bg-blue-50 text-blue-700 border-blue-200',
  PENDING_VERIFICATION: 'bg-amber-50 text-amber-700 border-amber-200',
  ON_HOLD: 'bg-amber-50 text-amber-700 border-amber-200',
  ISSUE_FLAGGED: 'bg-orange-50 text-orange-700 border-orange-200',
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  PENDING_APPROVAL: 'bg-amber-50 text-amber-700 border-amber-200',
  HOLD: 'bg-amber-50 text-amber-700 border-amber-200',
  PO_PLACED: 'bg-blue-50 text-blue-700 border-blue-200',
  PO_GENERATED: 'bg-blue-50 text-blue-700 border-blue-200',
  PI_RECEIVED: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  ASSIGNED_TO_PURCHASER: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  UNDER_PROCESS: 'bg-violet-50 text-violet-700 border-violet-200',
  PARTIALLY_RECEIVED: 'bg-teal-50 text-teal-700 border-teal-200',
  CANCELLED: 'bg-slate-100 text-slate-500 border-slate-200',
  RSUP: 'bg-amber-50 text-amber-800 border-amber-200',
  ASUP: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  BSUP: 'bg-rose-50 text-rose-700 border-rose-200',
  RESPONSE_PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  RESPONSE_RECEIVED: 'bg-blue-50 text-blue-700 border-blue-200',
  UNDER_REVIEW: 'bg-violet-50 text-violet-700 border-violet-200',
  ACCEPTED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  FURTHER_CLARIFICATION_REQUIRED: 'bg-orange-50 text-orange-700 border-orange-200',
  NOT_READY: 'bg-slate-100 text-slate-500 border-slate-200',
  NOT_REQUIRED: 'bg-slate-100 text-slate-500 border-slate-200',
  MISMATCH: 'bg-rose-50 text-rose-700 border-rose-200',
  REJECTED: 'bg-rose-50 text-rose-700 border-rose-200',
  EXPIRED: 'bg-rose-50 text-rose-700 border-rose-200',
  SCRAP: 'bg-slate-200 text-slate-800 border-slate-300',
  DEPLETED: 'bg-slate-100 text-slate-400 border-slate-200',
};

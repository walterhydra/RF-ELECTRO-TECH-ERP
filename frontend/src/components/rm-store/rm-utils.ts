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
  return r === 'SECURITY_GUARD' || r === 'SECURITY GUARD' || isRmSuperAdmin(r);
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

export function canRmApprove(role?: string): boolean {
  const r = (role || getRmUserRole()).toUpperCase();
  return (
    isRmSuperAdmin(r) ||
    r === 'PRODUCTION_PLANNER' ||
    r === 'PRODUCTION PLANNER' ||
    r === 'PRODUCTION MANAGER'
  );
}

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

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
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
  APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  LIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  RECEIVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  DISPOSED: 'bg-slate-100 text-slate-700 border-slate-200',
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  PENDING_APPROVAL: 'bg-amber-50 text-amber-700 border-amber-200',
  HOLD: 'bg-amber-50 text-amber-700 border-amber-200',
  PO_PLACED: 'bg-blue-50 text-blue-700 border-blue-200',
  NOT_READY: 'bg-slate-100 text-slate-500 border-slate-200',
  MISMATCH: 'bg-rose-50 text-rose-700 border-rose-200',
  REJECTED: 'bg-rose-50 text-rose-700 border-rose-200',
  EXPIRED: 'bg-rose-50 text-rose-700 border-rose-200',
  SCRAP: 'bg-slate-200 text-slate-800 border-slate-300',
  DEPLETED: 'bg-slate-100 text-slate-400 border-slate-200',
};

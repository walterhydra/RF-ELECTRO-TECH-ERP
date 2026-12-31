import { BadRequestException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';

const ALLOWED_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'text/csv': 'csv',
};

const ALLOWED_RAW_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv']);
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024; // 12 MB per file

export function getRoleName(user: any): string {
  return String(user?.roleName || user?.role?.name || user?.role || '').trim().toUpperCase();
}

export function isSuperAdmin(user: any): boolean {
  return getRoleName(user) === 'SUPER_ADMIN';
}

export function canEditGateEntry(user: any): boolean {
  const role = getRoleName(user);
  return role === 'SECURITY_GUARD';
}

export function canDeleteGateEntry(user: any): boolean {
  return isSuperAdmin(user);
}

export function canVerifyStore(user: any): boolean {
  const role = getRoleName(user);
  return role === 'STORE_KEEPER' || role === 'STORE_DISPATCH' || role === 'SUPER_ADMIN';
}

export function canEditIqc(user: any): boolean {
  const role = getRoleName(user);
  return role === 'IQC_INSPECTOR' || role === 'SUPER_ADMIN';
}

export function canManageMasters(user: any): boolean {
  const role = getRoleName(user);
  return (
    role === 'STORE_KEEPER' ||
    role === 'STORE_DISPATCH' ||
    role === 'PRODUCTION_PLANNER' ||
    role === 'SUPER_ADMIN'
  );
}

export function canIssueReturn(user: any): boolean {
  const role = getRoleName(user);
  return role === 'STORE_KEEPER' || role === 'STORE_DISPATCH' || role === 'SUPER_ADMIN';
}

export const TRANSPORT_MODES = [
  'Car',
  'Bike',
  'Electric 3 Wheeler',
  'Electric 2 Wheeler',
  'Mini Truck',
  'Large Truck',
  'Container with Truck',
] as const;

export const IQC_REQUIRED_CATEGORY_CODES = new Set(['RFMS1', 'RFMS3']);

export function resolveRoutingType(categoryCode?: string | null): 'IQC' | 'DIRECT_STORE' {
  const code = String(categoryCode || '').trim().toUpperCase();
  return IQC_REQUIRED_CATEGORY_CODES.has(code) ? 'IQC' : 'DIRECT_STORE';
}

export function canPurchaseApprove(user: any): boolean {
  const role = getRoleName(user);
  return role === 'PURCHASE_OFFICER' || role === 'SUPER_ADMIN';
}

export function canApproveScrapOrPr(user: any): boolean {
  const role = getRoleName(user);
  return role === 'SUPER_ADMIN' || role === 'PRODUCTION_PLANNER' || role === 'PURCHASE_OFFICER';
}

export function computeHeaderOverallStatus(itemStatuses: string[]): string {
  if (!itemStatuses || itemStatuses.length === 0) return 'NEW_GATE_ENTRY';
  if (itemStatuses.every((s) => s === 'REJECTED')) return 'REJECTED';
  if (itemStatuses.some((s) => s === 'ON_HOLD')) return 'ON_HOLD';
  if (itemStatuses.some((s) => s === 'PENDING_VERIFICATION')) return 'PENDING_VERIFICATION';
  if (itemStatuses.some((s) => s === 'NEW_GATE_ENTRY')) return 'NEW_GATE_ENTRY';
  if (itemStatuses.some((s) => s === 'PASS_UNDER_DEVIATION')) return 'PASS_UNDER_DEVIATION';
  if (itemStatuses.some((s) => s === 'REJECTED')) return 'ON_HOLD';
  return 'PASSED';
}

export function saveBase64Upload(
  dataUrlOrUrl: string | undefined | null,
  subDir: 'gate' | 'invoices' | 'iqc' | 'docs' | 'damage' | 'packaging',
  originalFileName?: string,
): { url: string; fileName: string } | null {
  if (!dataUrlOrUrl || typeof dataUrlOrUrl !== 'string') return null;
  const trimmed = dataUrlOrUrl.trim();
  if (!trimmed) return null;

  // Allow already-saved relative /uploads/rm-store/... URLs untouched
  if (trimmed.startsWith('/uploads/rm-store/') && !trimmed.includes('..')) {
    return { url: trimmed, fileName: originalFileName || path.basename(trimmed) };
  }

  const match = trimmed.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) {
    throw new BadRequestException('Invalid file upload format. Expected Base64 data URL.');
  }

  const mime = match[1].toLowerCase().trim();
  const base64Body = match[2].replace(/\s+/g, '');
  let ext = ALLOWED_EXTENSIONS[mime];
  if (!ext && originalFileName) {
    const rawExt = path.extname(originalFileName).replace('.', '').toLowerCase();
    if (ALLOWED_RAW_EXT.has(rawExt)) ext = rawExt;
  }
  if (!ext) {
    throw new BadRequestException(`Unsupported file type "${mime}". Allowed: PNG, JPG, WEBP, PDF, DOC, DOCX, XLS, XLSX, CSV.`);
  }

  const buf = Buffer.from(base64Body, 'base64');
  if (buf.length === 0) {
    throw new BadRequestException('Uploaded file is empty.');
  }
  if (buf.length > MAX_UPLOAD_BYTES) {
    throw new BadRequestException('File size exceeds 12 MB limit.');
  }

  const safeDir = path.join(process.cwd(), 'uploads', 'rm-store', subDir);
  fs.mkdirSync(safeDir, { recursive: true });
  const fileName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  fs.writeFileSync(path.join(safeDir, fileName), buf);
  return {
    url: `/uploads/rm-store/${subDir}/${fileName}`,
    fileName: originalFileName ? path.basename(originalFileName).slice(0, 180) : fileName,
  };
}

export function formatDocNumber(prefix: string, seq: number, date = new Date()): string {
  const year = date.getFullYear();
  return `${prefix}-${year}-${String(seq).padStart(4, '0')}`;
}

export function startOfDay(dateStr: string): Date {
  const d = new Date(`${dateStr}T00:00:00.000Z`);
  if (isNaN(d.getTime())) throw new BadRequestException(`Invalid date "${dateStr}"`);
  return d;
}

export function endOfDay(dateStr: string): Date {
  const d = new Date(`${dateStr}T23:59:59.999Z`);
  if (isNaN(d.getTime())) throw new BadRequestException(`Invalid date "${dateStr}"`);
  return d;
}

export function buildDateFilter(params: { date?: string; month?: string; year?: string; dateFrom?: string; dateTo?: string }) {
  if (params.date) {
    return { gte: startOfDay(params.date), lte: endOfDay(params.date) };
  }
  if (params.month && /^\d{4}-\d{2}$/.test(params.month)) {
    const [y, m] = params.month.split('-').map(Number);
    const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));
    return { gte: start, lte: end };
  }
  if (params.year && /^\d{4}$/.test(params.year)) {
    const y = Number(params.year);
    return {
      gte: new Date(Date.UTC(y, 0, 1, 0, 0, 0, 0)),
      lte: new Date(Date.UTC(y, 11, 31, 23, 59, 59, 999)),
    };
  }
  if (params.dateFrom || params.dateTo) {
    const f: { gte?: Date; lte?: Date } = {};
    if (params.dateFrom) f.gte = startOfDay(params.dateFrom);
    if (params.dateTo) f.lte = endOfDay(params.dateTo);
    return f;
  }
  return undefined;
}

export function calcDaysRemaining(expiryDate?: Date | string | null): number | null {
  if (!expiryDate) return null;
  const exp = new Date(expiryDate);
  if (isNaN(exp.getTime())) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const expUtc = Date.UTC(exp.getUTCFullYear(), exp.getUTCMonth(), exp.getUTCDate());
  return Math.floor((expUtc - todayUtc) / (1000 * 60 * 60 * 24));
}

export function num(v: any, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

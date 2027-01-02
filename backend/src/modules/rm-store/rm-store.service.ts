import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import * as QRCode from 'qrcode';
import { PrismaService } from '../../prisma/prisma.service';
import {
  assertUuid,
  buildDateFilter,
  calcDaysRemaining,
  calcPendingDuration,
  canApproveScrapOrPr,
  canDeleteGateEntry,
  canEditGateEntry,
  canEditIqc,
  canIssueReturn,
  canManageMasters,
  canPurchaseApprove,
  canVerifyStore,
  computeHeaderOverallStatus,
  formatDocNumber,
  isSuperAdmin,
  num,
  resolveRoutingType,
  RM_PR_PRIORITIES,
  RM_PR_STATUSES,
  round2,
  saveBase64Upload,
  TRANSPORT_MODES,
} from './rm-store.helpers';

const RM_MAIN_CATEGORIES = [
  { code: 'RFMS1', name: 'RAW MATERIAL', sortOrder: 1 },
  { code: 'RFMS2', name: 'CNC DEP MATERIAL', sortOrder: 2 },
  { code: 'RFMS3', name: 'CHEMICAL', sortOrder: 3 },
  { code: 'RFMS4', name: 'MAINTENANCE', sortOrder: 4 },
  { code: 'RFMS5', name: 'HOUSE KEEPING', sortOrder: 5 },
  { code: 'RFMS6', name: '4M PE', sortOrder: 6 },
  { code: 'RFMS7', name: 'PCB LAB', sortOrder: 7 },
  { code: 'RFMS8', name: 'CONSUMABLES', sortOrder: 8 },
  { code: 'RFMS9', name: 'STATIONERY', sortOrder: 9 },
  { code: 'RFMS10', name: 'OTHER MATERIAL', sortOrder: 10 },
];

const RFMS_SUBCATEGORY_TAXONOMY: Record<
  string,
  Array<{ num: number; name: string; subCategories2: Array<{ num: number; name: string }> }>
> = {
  RFMS1: [
    {
      num: 1,
      name: 'LAMINATE (CCL)',
      subCategories2: [
        { num: 1, name: 'DS LAMINATE' },
        { num: 2, name: 'SS LAMINATE' },
        { num: 3, name: 'OTHER LAMINATE SHEET' },
      ],
    },
    {
      num: 2,
      name: 'PCB FILM',
      subCategories2: [
        { num: 1, name: 'DRY FILMS' },
        { num: 2, name: 'DAIZO FILM' },
        { num: 3, name: 'PROTECTOR FILM' },
        { num: 4, name: 'PHOTO PLOTTER FILM' },
      ],
    },
    { num: 3, name: 'SOLDER BAR', subCategories2: [] },
    { num: 4, name: 'PLATING ANODES', subCategories2: [] },
    {
      num: 5,
      name: 'PCB INK',
      subCategories2: [
        { num: 1, name: 'SOLDER MASK INK' },
        { num: 2, name: 'UV NOTATION INK' },
        { num: 3, name: 'CARBON INK' },
        { num: 4, name: 'PEELABLE INK' },
        { num: 5, name: 'UV CIRCUIT INK' },
        { num: 6, name: 'SCREEN COATING INK' },
      ],
    },
  ],
  RFMS2: [
    { num: 1, name: 'DRILL BIT', subCategories2: [] },
    { num: 2, name: 'SLOT BIT', subCategories2: [] },
    { num: 3, name: 'GLASS (FR-4) ROUTER', subCategories2: [] },
    { num: 4, name: 'METAL (AL) ROUTER', subCategories2: [] },
    { num: 5, name: 'CUTTER BLADE', subCategories2: [] },
  ],
  RFMS3: [
    { num: 1, name: 'DML', subCategories2: [] },
    { num: 2, name: 'PIT-PISM', subCategories2: [] },
    { num: 3, name: 'PLATING', subCategories2: [] },
    { num: 4, name: 'ETCHING', subCategories2: [] },
    { num: 5, name: 'HASL', subCategories2: [] },
    { num: 6, name: 'OSP-LAC', subCategories2: [] },
    { num: 7, name: 'DESMEAR', subCategories2: [] },
    { num: 8, name: 'BROWN OXIDE', subCategories2: [] },
    { num: 9, name: 'OTHER CHEMICAL', subCategories2: [] },
  ],
  RFMS4: [
    { num: 1, name: 'ELECTRICAL', subCategories2: [] },
    { num: 2, name: 'MECHANICAL', subCategories2: [] },
    { num: 3, name: 'LIGHTINGS', subCategories2: [] },
    { num: 4, name: 'TOOLS', subCategories2: [] },
    { num: 5, name: 'HARDWARE', subCategories2: [] },
    { num: 6, name: 'LUBRICANTS', subCategories2: [] },
    { num: 7, name: 'PLUMBING', subCategories2: [] },
    { num: 8, name: 'HVAC', subCategories2: [] },
    { num: 9, name: 'PAINTS & COATINGS', subCategories2: [] },
    { num: 10, name: 'OTHERS (MAINTENANCE)', subCategories2: [] },
  ],
  RFMS5: [],
  RFMS6: [],
  RFMS7: [{ num: 1, name: 'LAB CHEMICALS', subCategories2: [] }],
  RFMS8: [],
  RFMS9: [],
  RFMS10: [],
};

@Injectable()
export class RmStoreService {
  constructor(private readonly prisma: PrismaService) {}

  private async ensureCategories() {
    const existing = await this.prisma.rmCategory.findMany({
      select: { code: true, name: true },
    });
    if (existing.length < RM_MAIN_CATEGORIES.length) {
      for (const cat of RM_MAIN_CATEGORIES) {
        await this.prisma.rmCategory.upsert({
          where: { code: cat.code },
          update: { name: cat.name, sortOrder: cat.sortOrder },
          create: cat,
        });
      }
      return;
    }
    const legacyRenames: Record<string, { oldName: string; newName: string }> = {
      RFMS2: { oldName: 'CNC MATERIAL', newName: 'CNC DEP MATERIAL' },
      RFMS10: { oldName: 'OTHER', newName: 'OTHER MATERIAL' },
    };
    for (const row of existing) {
      const rule = legacyRenames[row.code];
      if (rule && row.name === rule.oldName) {
        await this.prisma.rmCategory.update({
          where: { code: row.code },
          data: { name: rule.newName },
        });
      }
    }
  }

  private async notifyRoles(
    roles: string[],
    type: NotificationType,
    title: string,
    message: string,
    refEntityType: string,
    refEntityId?: string,
  ) {
    try {
      const users = await this.prisma.user.findMany({
        where: { isActive: true, role: { name: { in: roles as any } } },
        select: { id: true },
      });
      if (users.length === 0) return;
      await this.prisma.notification.createMany({
        data: users.map((u) => ({
          recipientUserId: u.id,
          type,
          title: title.slice(0, 150),
          message,
          referenceEntityType: refEntityType,
          referenceEntityId: refEntityId || null,
        })),
      });
    } catch {
      // Non-fatal alert dispatch
    }
  }

  private async nextSeqNumber(
    prefix: string,
    model: 'gate' | 'issue' | 'return' | 'scrap' | 'pr',
    db: any = this.prisma,
  ): Promise<string> {
    const year = new Date().getFullYear();
    const codePrefix = `${prefix}-${year}-`;
    let existingCodes: string[] = [];
    if (model === 'gate') {
      const rows = await db.rmGateEntry.findMany({ where: { entryNo: { startsWith: codePrefix } }, select: { entryNo: true } });
      existingCodes = rows.map((r: any) => r.entryNo);
    } else if (model === 'issue') {
      const rows = await db.rmMaterialIssue.findMany({ where: { issueNo: { startsWith: codePrefix } }, select: { issueNo: true } });
      existingCodes = rows.map((r: any) => r.issueNo);
    } else if (model === 'return') {
      const rows = await db.rmMaterialReturn.findMany({ where: { returnNo: { startsWith: codePrefix } }, select: { returnNo: true } });
      existingCodes = rows.map((r: any) => r.returnNo);
    } else if (model === 'scrap') {
      const rows = await db.rmScrapRecord.findMany({ where: { scrapNo: { startsWith: codePrefix } }, select: { scrapNo: true } });
      existingCodes = rows.map((r: any) => r.scrapNo);
    } else if (model === 'pr') {
      const rows = await db.rmPurchaseRequest.findMany({ where: { prNo: { startsWith: codePrefix } }, select: { prNo: true } });
      existingCodes = rows.map((r: any) => r.prNo);
    }

    let maxSeq = 0;
    for (const code of existingCodes) {
      const suffix = String(code || '').slice(codePrefix.length);
      if (/^\d+$/.test(suffix)) {
        const n = Number(suffix);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    }
    return formatDocNumber(prefix, maxSeq + 1, new Date(year, 0, 1));
  }

  private async ensureBucket(tx: any, itemId: string, fallbackUnitCost = 0) {
    let bucket = await tx.rmStockBucket.findUnique({ where: { itemId } });
    if (!bucket) {
      bucket = await tx.rmStockBucket.create({
        data: { itemId, avgUnitCost: fallbackUnitCost },
      });
    }
    return bucket;
  }

  private async checkAndTriggerMinStockPr(tx: any, itemId: string, userId: string, liveQty: number) {
    const item = await tx.rmItem.findUnique({ where: { id: itemId } });
    if (!item || item.minStockLevel <= 0 || liveQty >= item.minStockLevel) return;

    const existingOpen = await tx.rmPurchaseRequest.findFirst({
      where: {
        itemId,
        status: {
          in: [
            'PENDING',
            'ASSIGNED_TO_PURCHASER',
            'UNDER_PROCESS',
            'PO_GENERATED',
            'PI_RECEIVED',
            'PARTIALLY_RECEIVED',
            'PENDING_APPROVAL',
            'APPROVED',
            'PO_PLACED',
          ],
        },
      },
    });
    if (existingOpen) return;

    const targetQty = Math.max(item.maxStockLevel || item.avgStockLevel || item.minStockLevel * 2, item.minStockLevel) - liveQty;
    const requestedQty = round2(Math.max(targetQty, 1));
    const prNo = await this.nextSeqNumber('PR', 'pr', tx);
    const pr = await tx.rmPurchaseRequest.create({
      data: {
        prNo,
        itemId,
        purchaseType: 'EXISTING',
        requestedQty,
        source: 'AUTO_MIN_STOCK',
        status: 'PENDING',
        priority: 'URGENT',
        supplierId: item.preferredSupplierId || null,
        estimatedCost: round2(requestedQty * (item.unitPrice || 0)),
        remarks: `Auto-generated: Live stock (${round2(liveQty)} ${item.uom}) fell below Minimum Stock Level (${item.minStockLevel} ${item.uom}).`,
        requestedById: userId,
      },
    });
    await this.notifyRoles(
      ['SUPER_ADMIN', 'STORE_KEEPER', 'PRODUCTION_PLANNER'],
      NotificationType.LOW_STOCK_ALERT,
      `Low Stock & Auto PR: ${item.itemCode}`,
      `${item.itemName} stock (${round2(liveQty)} ${item.uom}) is below Min (${item.minStockLevel}). Auto PR ${pr.prNo} raised for ${requestedQty} ${item.uom}.`,
      'RM_PURCHASE_REQUEST',
      pr.id,
    );
  }

  /**
   * Moves any LIVE batch whose expiryDate < today into EXPIRED bucket atomically.
   * Ensures expired material can never be issued.
   */
  async syncExpiredBatches(userId?: string) {
    const now = new Date();
    const todayUtcStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

    const expiredLive = await this.prisma.rmBatch.findMany({
      where: {
        expiryDate: { lt: todayUtcStart },
        availableQty: { gt: 0 },
        status: 'LIVE',
      },
      include: { item: true },
    });

    if (expiredLive.length === 0) return { movedCount: 0 };

    let fallbackUserId = userId;
    if (!fallbackUserId) {
      const admin = await this.prisma.user.findFirst({ where: { isActive: true }, select: { id: true } });
      fallbackUserId = admin?.id;
    }
    if (!fallbackUserId) return { movedCount: 0 };

    let movedCount = 0;
    for (const batch of expiredLive) {
      try {
        await this.prisma.$transaction(async (tx) => {
          const fresh = await tx.rmBatch.findUnique({ where: { id: batch.id } });
          if (!fresh || fresh.availableQty <= 0 || fresh.status !== 'LIVE') return;
          const moveQty = round2(fresh.availableQty);
          const bucket = await this.ensureBucket(tx, fresh.itemId, fresh.unitCost);

          await tx.rmBatch.update({
            where: { id: fresh.id },
            data: {
              availableQty: 0,
              expiredQty: round2(fresh.expiredQty + moveQty),
              status: 'EXPIRED',
            },
          });

          const newLive = round2(Math.max(0, bucket.liveQty - moveQty));
          const newExpired = round2(bucket.expiredQty + moveQty);
          await tx.rmStockBucket.update({
            where: { id: bucket.id },
            data: { liveQty: newLive, expiredQty: newExpired },
          });

          await tx.rmStockTransaction.create({
            data: {
              itemId: fresh.itemId,
              batchId: fresh.id,
              txType: 'EXPIRY_MOVE',
              bucket: 'LIVE',
              direction: 'OUT',
              qty: moveQty,
              unitCost: fresh.unitCost,
              totalValue: round2(moveQty * fresh.unitCost),
              balanceAfter: newLive,
              sourceType: 'SYSTEM',
              sourceRef: fresh.batchNo,
              remarks: `Auto-moved expired batch ${fresh.batchNo} out of Live Inventory.`,
              createdById: fallbackUserId!,
            },
          });

          await tx.rmStockTransaction.create({
            data: {
              itemId: fresh.itemId,
              batchId: fresh.id,
              txType: 'EXPIRY_MOVE',
              bucket: 'EXPIRED',
              direction: 'IN',
              qty: moveQty,
              unitCost: fresh.unitCost,
              totalValue: round2(moveQty * fresh.unitCost),
              balanceAfter: newExpired,
              sourceType: 'SYSTEM',
              sourceRef: fresh.batchNo,
              remarks: `Batch ${fresh.batchNo} expired on ${fresh.expiryDate?.toISOString().slice(0, 10)}.`,
              createdById: fallbackUserId!,
            },
          });
          await this.checkAndTriggerMinStockPr(tx, fresh.itemId, fallbackUserId!, newLive);
          movedCount += 1;
        });

        await this.notifyRoles(
          ['SUPER_ADMIN', 'STORE_KEEPER', 'IQC_INSPECTOR'],
          NotificationType.EXPIRY_ALERT,
          `Material Expired: ${batch.item.itemCode}`,
          `Batch ${batch.batchNo} (${batch.availableQty} ${batch.item.uom}) of ${batch.item.itemName} expired and is blocked from issue.`,
          'RM_BATCH',
          batch.id,
        );
      } catch {
        // Continue with remaining batches
      }
    }
    return { movedCount };
  }

  // ── Categories & Lookups ─────────────────────────────────────────────────
  async listCategories() {
    await this.ensureCategories();
    return this.prisma.rmCategory.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      include: { _count: { select: { items: true } } },
    });
  }

  async getLookups() {
    await this.ensureCategories();
    const [categories, suppliers, departments, items, jobCards] = await Promise.all([
      this.prisma.rmCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.rmSupplier.findMany({
        where: { isActive: true, approvalStatus: { not: 'BSUP' } },
        orderBy: { name: 'asc' },
        select: { id: true, supplierCode: true, name: true, gstNo: true, email: true, phone: true, approvalStatus: true },
      }),
      this.prisma.department.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
      this.prisma.rmItem.findMany({
        where: { isActive: true },
        orderBy: { itemCode: 'asc' },
        include: { category: true, stockBucket: true, preferredSupplier: { select: { id: true, name: true, supplierCode: true } } },
      }),
      this.prisma.jobCard.findMany({
        where: { status: { in: ['IN_PROGRESS', 'LAUNCHED', 'CREATED', 'COMPLETED'] } },
        orderBy: { createdAt: 'desc' },
        take: 150,
        select: { id: true, jobCardNo: true, category: true, status: true, prodPnlAreaSqm: true, custPnlAreaSqm: true, totalPcbQty: true },
      }),
    ]);
    return { categories, suppliers, departments, items, jobCards };
  }

  // ── Dashboard (11 Clickable Real-Time Metrics) ───────────────────────────
  async getDashboard(filters: { categoryId?: string; month?: string; dateFrom?: string; dateTo?: string }, userId?: string) {
    await this.ensureCategories();
    await this.syncExpiredBatches(userId);

    const now = new Date();
    const curMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const curMonthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999));

    const itemWhere: any = { isActive: true };
    if (filters.categoryId) itemWhere.categoryId = filters.categoryId;

    const [categories, items, pendingIqcCount, pendingPrCount, pendingVerificationCount, pendingPurchaseCount, batches, rejectedLogsAll, rejectedLogsMonth, purRejAll, purRejMonth] = await Promise.all([
      this.prisma.rmCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.rmItem.findMany({
        where: itemWhere,
        include: { category: true, stockBucket: true, preferredSupplier: { select: { id: true, name: true } } },
        orderBy: { itemCode: 'asc' },
      }),
      this.prisma.rmGateEntryItem.count({
        where: { routingType: 'IQC', iqcStatus: 'PENDING', ...(filters.categoryId ? { item: { categoryId: filters.categoryId } } : {}) },
      }),
      this.prisma.rmPurchaseRequest.count({
        where: {
          status: {
            in: [
              'PENDING',
              'ASSIGNED_TO_PURCHASER',
              'UNDER_PROCESS',
              'PO_GENERATED',
              'PI_RECEIVED',
              'PARTIALLY_RECEIVED',
              'PENDING_APPROVAL',
              'APPROVED',
              'PO_PLACED',
            ],
          },
          ...(filters.categoryId ? { item: { categoryId: filters.categoryId } } : {}),
        },
      }),
      this.prisma.rmGateEntryItem.count({
        where: { storeStatus: 'PENDING', ...(filters.categoryId ? { item: { categoryId: filters.categoryId } } : {}) },
      }),
      this.prisma.rmGateEntryItem.count({
        where: { purchaseApprovalStatus: 'PENDING', ...(filters.categoryId ? { item: { categoryId: filters.categoryId } } : {}) },
      }),
      this.prisma.rmBatch.findMany({
        where: {
          expiryDate: { not: null },
          ...(filters.categoryId ? { item: { categoryId: filters.categoryId } } : {}),
        },
        include: { item: { select: { id: true, itemCode: true, itemName: true, uom: true, nearExpiryDays: true, categoryId: true } } },
      }),
      this.prisma.rmIqcLog.aggregate({
        where: { rejectedQty: { gt: 0 }, ...(filters.categoryId ? { item: { categoryId: filters.categoryId } } : {}) },
        _sum: { rejectedQty: true },
        _count: true,
      }),
      this.prisma.rmIqcLog.aggregate({
        where: {
          rejectedQty: { gt: 0 },
          createdAt: { gte: curMonthStart, lte: curMonthEnd },
          ...(filters.categoryId ? { item: { categoryId: filters.categoryId } } : {}),
        },
        _sum: { rejectedQty: true },
        _count: true,
      }),
      this.prisma.rmGateEntryItem.aggregate({
        where: { purchaseApprovalStatus: 'REJECTED', ...(filters.categoryId ? { item: { categoryId: filters.categoryId } } : {}) },
        _sum: { storeVerifiedQty: true },
        _count: true,
      }),
      this.prisma.rmGateEntryItem.aggregate({
        where: {
          purchaseApprovalStatus: 'REJECTED',
          purchaseApprovedAt: { gte: curMonthStart, lte: curMonthEnd },
          ...(filters.categoryId ? { item: { categoryId: filters.categoryId } } : {}),
        },
        _sum: { storeVerifiedQty: true },
        _count: true,
      }),
    ]);

    let totalQty = 0;
    let totalLiveValue = 0;
    let outOfStockCount = 0;
    let belowMinCount = 0;
    let belowAvgCount = 0;
    let aboveMaxCount = 0;
    let totalRejectedBucketQty = 0;
    let totalHoldBucketQty = 0;
    let totalExpiredBucketQty = 0;
    let totalScrapBucketQty = 0;

    const categoryMap = new Map<string, { id: string; code: string; name: string; itemCount: number; totalQty: number; totalValue: number; outOfStockCount: number; belowMinCount: number }>();
    for (const c of categories) {
      categoryMap.set(c.id, { id: c.id, code: c.code, name: c.name, itemCount: 0, totalQty: 0, totalValue: 0, outOfStockCount: 0, belowMinCount: 0 });
    }

    for (const item of items) {
      const b = item.stockBucket;
      const liveQty = b?.liveQty || 0;
      const unitCost = (b?.avgUnitCost || 0) > 0 ? b!.avgUnitCost : item.unitPrice || 0;
      const value = liveQty * unitCost;

      totalQty += liveQty;
      totalLiveValue += value;
      totalRejectedBucketQty += b?.rejectedQty || 0;
      totalHoldBucketQty += b?.holdQty || 0;
      totalExpiredBucketQty += b?.expiredQty || 0;
      totalScrapBucketQty += b?.scrapQty || 0;

      const isOut = liveQty <= 0;
      const isBelowMin = item.minStockLevel > 0 && liveQty < item.minStockLevel;
      const isBelowAvg = item.avgStockLevel > 0 && liveQty < item.avgStockLevel;
      const isAboveMax = item.maxStockLevel > 0 && liveQty > item.maxStockLevel;
      if (isOut) outOfStockCount += 1;
      if (isBelowMin) belowMinCount += 1;
      if (isBelowAvg) belowAvgCount += 1;
      if (isAboveMax) aboveMaxCount += 1;

      const catEntry = categoryMap.get(item.categoryId);
      if (catEntry) {
        catEntry.itemCount += 1;
        catEntry.totalQty = round2(catEntry.totalQty + liveQty);
        catEntry.totalValue = round2(catEntry.totalValue + value);
        if (isOut) catEntry.outOfStockCount += 1;
        if (isBelowMin) catEntry.belowMinCount += 1;
      }
    }

    let nearExpiryCount = 0;
    let nearExpiryQty = 0;
    let expiredCurrentMonthCount = 0;
    let expiredCurrentMonthQty = 0;
    let expiredAllCount = 0;
    let expiredAllQty = 0;

    for (const batch of batches) {
      const days = calcDaysRemaining(batch.expiryDate);
      if (days === null) continue;
      if (days >= 0 && days <= (batch.item.nearExpiryDays || 30) && batch.availableQty > 0) {
        nearExpiryCount += 1;
        nearExpiryQty += batch.availableQty;
      }
      if (days < 0 && (batch.expiredQty > 0 || batch.availableQty > 0 || batch.status === 'EXPIRED')) {
        const q = batch.expiredQty > 0 ? batch.expiredQty : batch.availableQty;
        expiredAllCount += 1;
        expiredAllQty += q;
        const expDate = new Date(batch.expiryDate!);
        if (expDate >= curMonthStart && expDate <= curMonthEnd) {
          expiredCurrentMonthCount += 1;
          expiredCurrentMonthQty += q;
        }
      }
    }

    // Real 6-month LIVE stock value trend (computed backwards from current live valuation using real RmStockTransaction ledger)
    const istOffsetMs = 5.5 * 60 * 60 * 1000;
    const istNow = new Date(now.getTime() + istOffsetMs);
    const curYear = istNow.getUTCFullYear();
    const curMonth = istNow.getUTCMonth();
    const trendMonths: Array<{ key: string; label: string; startUtc: Date; endUtc: Date }> = [];
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    for (let offset = 5; offset >= 0; offset--) {
      const mDate = new Date(Date.UTC(curYear, curMonth - offset, 1));
      const y = mDate.getUTCFullYear();
      const m = mDate.getUTCMonth();
      const nextDate = new Date(Date.UTC(y, m + 1, 1));
      const startUtc = new Date(mDate.getTime() - istOffsetMs);
      const endUtc = new Date(nextDate.getTime() - istOffsetMs - 1);
      trendMonths.push({
        key: `${y}-${String(m + 1).padStart(2, '0')}`,
        label: `${monthNames[m]}-${String(y).slice(-2)}`,
        startUtc,
        endUtc,
      });
    }

    const liveTxs = await this.prisma.rmStockTransaction.findMany({
      where: {
        bucket: 'LIVE',
        createdAt: { gte: trendMonths[0].startUtc },
        ...(filters.categoryId ? { item: { categoryId: filters.categoryId } } : {}),
      },
      select: { direction: true, qty: true, unitCost: true, totalValue: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });

    const netDeltaByMonth = new Map<string, number>();
    for (const tm of trendMonths) netDeltaByMonth.set(tm.key, 0);
    for (const tx of liveTxs) {
      const txIst = new Date(tx.createdAt.getTime() + istOffsetMs);
      const key = `${txIst.getUTCFullYear()}-${String(txIst.getUTCMonth() + 1).padStart(2, '0')}`;
      if (!netDeltaByMonth.has(key)) continue;
      const val = (tx.totalValue || 0) > 0 ? tx.totalValue : (tx.qty || 0) * (tx.unitCost || 0);
      const signed = tx.direction === 'IN' ? val : -val;
      netDeltaByMonth.set(key, (netDeltaByMonth.get(key) || 0) + signed);
    }

    const stockValueTrend: Array<{ month: string; key: string; value: number }> = new Array(trendMonths.length);
    let runningEndVal = round2(totalLiveValue);
    for (let i = trendMonths.length - 1; i >= 0; i--) {
      const tm = trendMonths[i];
      stockValueTrend[i] = {
        month: tm.label,
        key: tm.key,
        value: Math.max(0, round2(runningEndVal)),
      };
      runningEndVal -= netDeltaByMonth.get(tm.key) || 0;
    }

    return {
      updatedAt: new Date().toISOString(),
      metrics: {
        allItemsCount: items.length,
        totalQty: round2(totalQty),
        totalStockValue: round2(totalLiveValue),
        outOfStockCount,
        belowMinCount,
        belowAvgCount,
        aboveMaxCount,
        pendingIqcCount,
        pendingPurchaseCount: pendingPrCount,
        pendingVerificationCount,
        pendingPurchaseApprovalCount: pendingPurchaseCount,
        nearExpiryCount,
        nearExpiryQty: round2(nearExpiryQty),
        expiredCurrentMonthCount,
        expiredCurrentMonthQty: round2(expiredCurrentMonthQty),
        expiredAllCount,
        expiredAllQty: round2(expiredAllQty),
        rejectedCurrentMonthCount: (rejectedLogsMonth._count || 0) + (purRejMonth._count || 0),
        rejectedCurrentMonthQty: round2((rejectedLogsMonth._sum?.rejectedQty || 0) + (purRejMonth._sum?.storeVerifiedQty || 0)),
        rejectedAllCount: (rejectedLogsAll._count || 0) + (purRejAll._count || 0),
        rejectedAllQty: round2((rejectedLogsAll._sum?.rejectedQty || 0) + (purRejAll._sum?.storeVerifiedQty || 0)),
        holdBucketQty: round2(totalHoldBucketQty),
        rejectedBucketQty: round2(totalRejectedBucketQty),
        expiredBucketQty: round2(totalExpiredBucketQty),
        scrapBucketQty: round2(totalScrapBucketQty),
      },
      categorySummary: Array.from(categoryMap.values()),
      stockValueTrend,
    };
  }

  // ── Supplier Master (B) ──────────────────────────────────────────────────
  async listSuppliers(search?: string) {
    const where: any = {};
    if (search?.trim()) {
      const q = search.trim();
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { supplierCode: { contains: q, mode: 'insensitive' } },
        { gstNo: { contains: q, mode: 'insensitive' } },
        { contactPerson: { contains: q, mode: 'insensitive' } },
      ];
    }
    return this.prisma.rmSupplier.findMany({
      where,
      orderBy: [{ approvalStatus: 'asc' }, { name: 'asc' }],
      include: {
        _count: { select: { preferredItems: true, suppliedItems: true, gateEntries: true, purchaseRequests: true } },
        suppliedItems: { include: { item: { select: { id: true, itemCode: true, itemName: true, uom: true } } } },
        blockedBy: { select: { name: true, email: true } },
        approvedBy: { select: { name: true, email: true } },
      },
    });
  }

  async getSupplierDetail(id: string) {
    const supplier = await this.prisma.rmSupplier.findUnique({
      where: { id },
      include: {
        preferredItems: { include: { category: true, stockBucket: true } },
        suppliedItems: { include: { item: { include: { category: true, stockBucket: true } } } },
        performanceReports: { orderBy: { reportMonth: 'desc' }, take: 12 },
        gateEntries: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: { item: { select: { id: true, itemCode: true, itemName: true, uom: true } } },
        },
        purchaseRequests: {
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: { item: { select: { id: true, itemCode: true, itemName: true, uom: true } } },
        },
      },
    });
    if (!supplier) throw new NotFoundException('Supplier not found');
    return supplier;
  }

  async createSupplier(body: any, user: any) {
    if (!canManageMasters(user)) {
      throw new ForbiddenException('Only Store Keeper, Planner, or Super Admin can create suppliers.');
    }
    const supplierCode = String(body.supplierCode || '').trim().toUpperCase();
    const name = String(body.name || '').trim();
    if (!supplierCode || !name) throw new BadRequestException('Supplier Code and Supplier Name are required.');

    const exists = await this.prisma.rmSupplier.findUnique({ where: { supplierCode } });
    if (exists) throw new ConflictException(`Supplier Code "${supplierCode}" already exists.`);

    return this.prisma.rmSupplier.create({
      data: {
        supplierCode,
        name,
        contactPerson: body.contactPerson?.trim() || null,
        phone: body.phone?.trim() || null,
        email: body.email?.trim() || null,
        gstNo: body.gstNo?.trim().toUpperCase() || null,
        address: body.address?.trim() || null,
        isActive: body.isActive !== false,
      },
    });
  }

  async updateSupplier(id: string, body: any, user: any) {
    if (!isSuperAdmin(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can edit existing supplier records.');
    }
    const existing = await this.prisma.rmSupplier.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Supplier not found');

    if (body.supplierCode) {
      const nextCode = String(body.supplierCode).trim().toUpperCase();
      if (nextCode !== existing.supplierCode) {
        const dup = await this.prisma.rmSupplier.findUnique({ where: { supplierCode: nextCode } });
        if (dup) throw new ConflictException(`Supplier Code "${nextCode}" already exists.`);
      }
    }

    const saveCert = (data: any, fname?: string) => (data ? saveBase64Upload(data, 'certs', fname)?.url || undefined : undefined);
    const parseOptDate = (v: any, label: string) => {
      if (v === undefined) return undefined;
      if (!v) return null;
      const d = new Date(v);
      if (isNaN(d.getTime())) throw new BadRequestException(`Invalid ${label} expiry date.`);
      return d;
    };

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.rmSupplier.update({
        where: { id },
        data: {
          supplierCode: body.supplierCode ? String(body.supplierCode).trim().toUpperCase() : undefined,
          name: body.name ? String(body.name).trim() : undefined,
          contactPerson: body.contactPerson !== undefined ? body.contactPerson?.trim() || null : undefined,
          phone: body.phone !== undefined ? body.phone?.trim() || null : undefined,
          email: body.email !== undefined ? body.email?.trim() || null : undefined,
          gstNo: body.gstNo !== undefined ? body.gstNo?.trim().toUpperCase() || null : undefined,
          msmeNo: body.msmeNo !== undefined ? body.msmeNo?.trim().toUpperCase() || null : undefined,
          address: body.address !== undefined ? body.address?.trim() || null : undefined,
          gstCertUrl: saveCert(body.gstCertFile, body.gstCertFileName),
          msmeCertUrl: saveCert(body.msmeCertFile, body.msmeCertFileName),
          isoCertUrl: saveCert(body.isoCertFile, body.isoCertFileName),
          isoExpiryDate: parseOptDate(body.isoExpiryDate, 'ISO'),
          emsCertUrl: saveCert(body.emsCertFile, body.emsCertFileName),
          emsExpiryDate: parseOptDate(body.emsExpiryDate, 'EMS'),
          iatfCertUrl: saveCert(body.iatfCertFile, body.iatfCertFileName),
          iatfExpiryDate: parseOptDate(body.iatfExpiryDate, 'IATF'),
          rohsCertUrl: saveCert(body.rohsCertFile, body.rohsCertFileName),
          rohsExpiryDate: parseOptDate(body.rohsExpiryDate, 'RoHS'),
          reachCertUrl: saveCert(body.reachCertFile, body.reachCertFileName),
          reachExpiryDate: parseOptDate(body.reachExpiryDate, 'REACH'),
          isActive: body.isActive !== undefined ? Boolean(body.isActive) : undefined,
        },
      });
      if (Array.isArray(body.suppliedItemIds)) {
        const cleanIds = Array.from(new Set(body.suppliedItemIds.filter(Boolean))) as string[];
        await tx.rmSupplierItem.deleteMany({ where: { supplierId: id } });
        if (cleanIds.length > 0) {
          await tx.rmSupplierItem.createMany({
            data: cleanIds.map((itemId) => ({ supplierId: id, itemId })),
            skipDuplicates: true,
          });
        }
      }
      return updated;
    });
  }

  private normLabel(value?: string | null): string {
    return String(value || '').trim().toUpperCase().replace(/\s+/g, ' ');
  }

  private async buildTaxonomyMap() {
    const [categories, dbItems] = await Promise.all([
      this.prisma.rmCategory.findMany({ orderBy: { sortOrder: 'asc' } }),
      this.prisma.rmItem.findMany({
        select: { categoryId: true, subCategory1: true, subCategory2: true, itemCode: true },
        orderBy: { itemCode: 'asc' },
      }),
    ]);

    const catById = new Map(categories.map((c) => [c.id, c]));
    const taxonomy: Record<
      string,
      {
        categoryId: string;
        categoryCode: string;
        categoryName: string;
        mainNum: number;
        subCategories1: Array<{ num: number; name: string; subCategories2: Array<{ num: number; name: string }> }>;
      }
    > = {};

    for (const c of categories) {
      const m = c.code.match(/^RFMS(\d+)$/);
      const baseSc1 = (RFMS_SUBCATEGORY_TAXONOMY[c.code] || []).map((s1) => ({
        num: s1.num,
        name: s1.name,
        subCategories2: s1.subCategories2.map((s2) => ({ ...s2 })),
      }));
      taxonomy[c.code] = {
        categoryId: c.id,
        categoryCode: c.code,
        categoryName: c.name,
        mainNum: m ? Number(m[1]) : c.sortOrder,
        subCategories1: baseSc1,
      };
    }

    // Include any new custom Sub Category 1/2 already saved in DB
    for (const it of dbItems) {
      const cat = catById.get(it.categoryId);
      if (!cat || !taxonomy[cat.code]) continue;
      const sc1Name = String(it.subCategory1 || '').trim();
      if (!sc1Name) continue;
      const bucket = taxonomy[cat.code].subCategories1;
      let sc1 = bucket.find((x) => this.normLabel(x.name) === this.normLabel(sc1Name));
      if (!sc1) {
        const nextNum = bucket.reduce((mx, x) => Math.max(mx, x.num), 0) + 1;
        sc1 = { num: nextNum, name: sc1Name, subCategories2: [] };
        bucket.push(sc1);
      }
      const sc2Name = String(it.subCategory2 || '').trim();
      if (sc2Name) {
        let sc2 = sc1.subCategories2.find((x) => this.normLabel(x.name) === this.normLabel(sc2Name));
        if (!sc2) {
          const nextNum2 = sc1.subCategories2.reduce((mx, x) => Math.max(mx, x.num), 0) + 1;
          sc2 = { num: nextNum2, name: sc2Name };
          sc1.subCategories2.push(sc2);
        }
      }
    }

    return { categories, taxonomy };
  }

  async getItemTaxonomy() {
    await this.ensureCategories();
    const { taxonomy } = await this.buildTaxonomyMap();
    return Object.values(taxonomy);
  }

  async getNextItemCode(params: { categoryId?: string; subCategory1?: string; subCategory2?: string }) {
    if (!params.categoryId) {
      throw new BadRequestException('categoryId is required');
    }
    await this.ensureCategories();
    const { categories, taxonomy } = await this.buildTaxonomyMap();
    const cat = categories.find((c) => c.id === params.categoryId);
    if (!cat || !taxonomy[cat.code]) {
      throw new NotFoundException('RM Category not found');
    }

    const entry = taxonomy[cat.code];
    const mainNum = entry.mainNum;
    const reqSc1 = String(params.subCategory1 || '').trim();
    const reqSc2 = String(params.subCategory2 || '').trim();

    let sc1Num = 0;
    let sc2Num = 0;
    let sc1Label = 'None';
    let sc2Label = 'None';
    let isNewSc1 = false;
    let isNewSc2 = false;

    if (reqSc1) {
      const foundSc1 = entry.subCategories1.find((x) => this.normLabel(x.name) === this.normLabel(reqSc1));
      if (foundSc1) {
        sc1Num = foundSc1.num;
        sc1Label = foundSc1.name;
        if (reqSc2) {
          const foundSc2 = foundSc1.subCategories2.find((x) => this.normLabel(x.name) === this.normLabel(reqSc2));
          if (foundSc2) {
            sc2Num = foundSc2.num;
            sc2Label = foundSc2.name;
          } else {
            sc2Num = foundSc1.subCategories2.reduce((mx, x) => Math.max(mx, x.num), 0) + 1;
            sc2Label = reqSc2;
            isNewSc2 = true;
          }
        }
      } else {
        sc1Num = entry.subCategories1.reduce((mx, x) => Math.max(mx, x.num), 0) + 1;
        sc1Label = reqSc1;
        isNewSc1 = true;
        if (reqSc2) {
          sc2Num = 1;
          sc2Label = reqSc2;
          isNewSc2 = true;
        }
      }
    }

    const prefix = `RFMS${mainNum}${sc1Num}${sc2Num}`;
    const existingCodes = await this.prisma.rmItem.findMany({
      where: { categoryId: cat.id, itemCode: { startsWith: prefix } },
      select: { itemCode: true },
    });

    let maxSerial = 0;
    const usedSet = new Set<string>();
    for (const row of existingCodes) {
      usedSet.add(row.itemCode.toUpperCase());
      const suffix = row.itemCode.slice(prefix.length);
      if (/^\d+$/.test(suffix)) {
        // Serial numbers are always at least 2 digits (01..99, 100+).
        // This prevents RFMS41006 (ELECTRICAL #6) from matching prefix RFMS4100 (OTHERS #10).
        if (suffix.length < 2) {
          continue;
        }
        // Ignore codes belonging to a 2-digit SC1 (e.g. RFMS410001 has suffix "001" when checking RFMS410)
        if (sc1Num === 1 && suffix.length >= 3 && suffix.startsWith('0') && row.itemCode.startsWith(`RFMS${mainNum}10`)) {
          continue;
        }
        const n = Number(suffix);
        if (Number.isFinite(n) && n > maxSerial) maxSerial = n;
      }
    }

    let nextSerial = maxSerial + 1;
    let serialStr = nextSerial < 100 ? String(nextSerial).padStart(2, '0') : String(nextSerial);
    let itemCode = `${prefix}${serialStr}`;
    while (usedSet.has(itemCode)) {
      nextSerial++;
      serialStr = nextSerial < 100 ? String(nextSerial).padStart(2, '0') : String(nextSerial);
      itemCode = `${prefix}${serialStr}`;
    }

    return {
      itemCode,
      prefix,
      breakdown: {
        brand: 'RFMS',
        mainNum,
        mainCategory: cat.name,
        sc1Num,
        subCategory1: sc1Label,
        sc2Num,
        subCategory2: sc2Label,
        serial: serialStr,
        isNewSc1,
        isNewSc2,
      },
    };
  }

  // ── Item Master (A) ──────────────────────────────────────────────────────
  async listItems(params: { search?: string; categoryId?: string; stockStatus?: string }) {
    const where: any = {};
    if (params.categoryId) where.categoryId = params.categoryId;
    if (params.search?.trim()) {
      const q = params.search.trim();
      where.OR = [
        { itemCode: { contains: q, mode: 'insensitive' } },
        { itemName: { contains: q, mode: 'insensitive' } },
        { subCategory1: { contains: q, mode: 'insensitive' } },
        { subCategory2: { contains: q, mode: 'insensitive' } },
        { storageLocation: { contains: q, mode: 'insensitive' } },
      ];
    }

    const items = await this.prisma.rmItem.findMany({
      where,
      orderBy: { itemCode: 'asc' },
      include: {
        category: true,
        preferredSupplier: { select: { id: true, supplierCode: true, name: true } },
        stockBucket: true,
        documents: { where: { isLatestApproved: true }, orderBy: { createdAt: 'desc' } },
      },
    });

    const enriched = items.map((item) => {
      const b = item.stockBucket;
      const liveQty = b?.liveQty || 0;
      const unitCost = (b?.avgUnitCost || 0) > 0 ? b!.avgUnitCost : item.unitPrice || 0;
      return {
        ...item,
        liveQty,
        holdQty: b?.holdQty || 0,
        rejectedQty: b?.rejectedQty || 0,
        expiredQty: b?.expiredQty || 0,
        scrapQty: b?.scrapQty || 0,
        avgUnitCost: round2(unitCost),
        stockValue: round2(liveQty * unitCost),
        isOutOfStock: liveQty <= 0,
        isBelowMin: item.minStockLevel > 0 && liveQty < item.minStockLevel,
        isBelowAvg: item.avgStockLevel > 0 && liveQty < item.avgStockLevel,
      };
    });

    if (params.stockStatus === 'OUT') return enriched.filter((i) => i.isOutOfStock);
    if (params.stockStatus === 'BELOW_MIN') return enriched.filter((i) => i.isBelowMin);
    if (params.stockStatus === 'BELOW_AVG') return enriched.filter((i) => i.isBelowAvg);
    return enriched;
  }

  async getItemDetail(id: string) {
    const item = await this.prisma.rmItem.findUnique({
      where: { id },
      include: {
        category: true,
        preferredSupplier: true,
        stockBucket: true,
        documents: {
          orderBy: { createdAt: 'desc' },
          include: { uploadedBy: { select: { name: true, email: true } } },
        },
        batches: { orderBy: [{ expiryDate: 'asc' }, { createdAt: 'desc' }] },
        transactions: {
          orderBy: { createdAt: 'desc' },
          take: 100,
          include: {
            createdBy: { select: { name: true, email: true } },
            department: { select: { name: true } },
            jobCard: { select: { jobCardNo: true } },
          },
        },
      },
    });
    if (!item) throw new NotFoundException('RM Item not found');
    return item;
  }

  async createItem(body: any, user: any) {
    if (!canManageMasters(user)) {
      throw new ForbiddenException('Only Store Keeper, Planner, or Super Admin can create items.');
    }
    const itemCode = String(body.itemCode || '').trim().toUpperCase();
    const itemName = String(body.itemName || '').trim();
    const categoryId = body.categoryId;
    const uom = String(body.uom || '').trim();

    if (!itemCode || !itemName || !categoryId || !uom) {
      throw new BadRequestException('Item Code, Item Name, Main Category, and UOM are required.');
    }
    const subCat1 = body.subCategory1?.trim() || null;
    const subCat2 = body.subCategory2?.trim() || null;
    if (subCat2 && !subCat1) {
      throw new BadRequestException('Sub Category 1 is required when specifying Sub Category 2.');
    }

    const dup = await this.prisma.rmItem.findUnique({ where: { itemCode } });
    if (dup) throw new ConflictException(`Item Code "${itemCode}" already exists.`);

    const minStockLevel = Math.max(0, num(body.minStockLevel));
    const avgStockLevel = Math.max(0, num(body.avgStockLevel));
    const maxStockLevel = Math.max(0, num(body.maxStockLevel));
    if (maxStockLevel > 0 && (minStockLevel > maxStockLevel || avgStockLevel > maxStockLevel)) {
      throw new BadRequestException('Max Stock Level must be greater than or equal to Min and Avg Stock Levels.');
    }

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.rmItem.create({
        data: {
          itemCode,
          itemName,
          categoryId,
          subCategory1: subCat1,
          subCategory2: subCat2,
          uom,
          minStockLevel,
          avgStockLevel,
          maxStockLevel,
          shelfLifeDays: body.shelfLifeDays ? Math.max(1, Math.round(num(body.shelfLifeDays))) : null,
          nearExpiryDays: body.nearExpiryDays ? Math.max(1, Math.round(num(body.nearExpiryDays))) : 30,
          leadTimeDays:
            body.leadTimeDays !== undefined && body.leadTimeDays !== '' && body.leadTimeDays !== null
              ? Math.max(0, Math.round(num(body.leadTimeDays)))
              : null,
          hasExpiryCondition:
            body.hasExpiryCondition !== undefined
              ? body.hasExpiryCondition === true || String(body.hasExpiryCondition).toLowerCase() === 'true' || String(body.hasExpiryCondition).toLowerCase() === 'yes'
              : false,
          iqcRequired:
            body.iqcRequired !== undefined
              ? body.iqcRequired === true || String(body.iqcRequired).toLowerCase() === 'true' || String(body.iqcRequired).toLowerCase() === 'yes'
              : true,
          storageLocation: body.storageLocation?.trim() || null,
          preferredSupplierId: body.preferredSupplierId || null,
          unitPrice: Math.max(0, num(body.unitPrice)),
          standardConsumptionPerSqm:
            body.standardConsumptionPerSqm !== undefined && body.standardConsumptionPerSqm !== '' && body.standardConsumptionPerSqm !== null
              ? Math.max(0, num(body.standardConsumptionPerSqm))
              : null,
        },
        include: { category: true, preferredSupplier: true },
      });
      await tx.rmStockBucket.create({
        data: { itemId: item.id, avgUnitCost: item.unitPrice },
      });
      return item;
    });
  }

  async updateItem(id: string, body: any, user: any) {
    if (!isSuperAdmin(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can edit existing Item Master records.');
    }
    const existing = await this.prisma.rmItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Item not found');

    if (body.itemCode) {
      const nextCode = String(body.itemCode).trim().toUpperCase();
      if (nextCode !== existing.itemCode) {
        const dup = await this.prisma.rmItem.findUnique({ where: { itemCode: nextCode } });
        if (dup) throw new ConflictException(`Item Code "${nextCode}" already exists.`);
      }
    }

    const nextSc1 = body.subCategory1 !== undefined ? body.subCategory1?.trim() || null : existing.subCategory1;
    const nextSc2 = body.subCategory2 !== undefined ? body.subCategory2?.trim() || null : existing.subCategory2;
    if (nextSc2 && !nextSc1) {
      throw new BadRequestException('Sub Category 1 is required when specifying Sub Category 2.');
    }

    const nextMin = body.minStockLevel !== undefined ? Math.max(0, num(body.minStockLevel)) : existing.minStockLevel;
    const nextAvg = body.avgStockLevel !== undefined ? Math.max(0, num(body.avgStockLevel)) : existing.avgStockLevel;
    const nextMax = body.maxStockLevel !== undefined ? Math.max(0, num(body.maxStockLevel)) : existing.maxStockLevel;
    if (nextMax > 0 && (nextMin > nextMax || nextAvg > nextMax)) {
      throw new BadRequestException('Max Stock Level must be greater than or equal to Min and Avg Stock Levels.');
    }

    return this.prisma.rmItem.update({
      where: { id },
      data: {
        itemCode: body.itemCode ? String(body.itemCode).trim().toUpperCase() : undefined,
        itemName: body.itemName ? String(body.itemName).trim() : undefined,
        categoryId: body.categoryId || undefined,
        subCategory1: body.subCategory1 !== undefined ? nextSc1 : undefined,
        subCategory2: body.subCategory2 !== undefined ? nextSc2 : undefined,
        uom: body.uom ? String(body.uom).trim() : undefined,
        minStockLevel: body.minStockLevel !== undefined ? Math.max(0, num(body.minStockLevel)) : undefined,
        avgStockLevel: body.avgStockLevel !== undefined ? Math.max(0, num(body.avgStockLevel)) : undefined,
        maxStockLevel: body.maxStockLevel !== undefined ? Math.max(0, num(body.maxStockLevel)) : undefined,
        shelfLifeDays:
          body.shelfLifeDays !== undefined
            ? body.shelfLifeDays
              ? Math.max(1, Math.round(num(body.shelfLifeDays)))
              : null
            : undefined,
        nearExpiryDays: body.nearExpiryDays !== undefined ? Math.max(1, Math.round(num(body.nearExpiryDays))) : undefined,
        leadTimeDays:
          body.leadTimeDays !== undefined
            ? body.leadTimeDays === '' || body.leadTimeDays === null
              ? null
              : Math.max(0, Math.round(num(body.leadTimeDays)))
            : undefined,
        hasExpiryCondition:
          body.hasExpiryCondition !== undefined
            ? body.hasExpiryCondition === true || String(body.hasExpiryCondition).toLowerCase() === 'true' || String(body.hasExpiryCondition).toLowerCase() === 'yes'
            : undefined,
        iqcRequired:
          body.iqcRequired !== undefined
            ? body.iqcRequired === true || String(body.iqcRequired).toLowerCase() === 'true' || String(body.iqcRequired).toLowerCase() === 'yes'
            : undefined,
        storageLocation: body.storageLocation !== undefined ? body.storageLocation?.trim() || null : undefined,
        preferredSupplierId: body.preferredSupplierId !== undefined ? body.preferredSupplierId || null : undefined,
        unitPrice: body.unitPrice !== undefined ? Math.max(0, num(body.unitPrice)) : undefined,
        standardConsumptionPerSqm:
          body.standardConsumptionPerSqm !== undefined
            ? body.standardConsumptionPerSqm === '' || body.standardConsumptionPerSqm === null
              ? null
              : Math.max(0, num(body.standardConsumptionPerSqm))
            : undefined,
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : undefined,
      },
      include: { category: true, preferredSupplier: true, stockBucket: true },
    });
  }

  async deleteItem(id: string, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can delete items.');
    }
    const item = await this.prisma.rmItem.findUnique({
      where: { id },
      include: {
        _count: {
          select: {
            gateEntries: true,
            gateEntryItems: true,
            iqcLogs: true,
            batches: true,
            transactions: true,
            issues: true,
            returns: true,
            scrapRecords: true,
            purchaseRequests: true,
            documents: true,
            expiryExtensions: true,
            inProcessRejections: true,
          },
        },
      },
    });
    if (!item) throw new NotFoundException('Item not found');

    const totalRefs = Object.values(item._count).reduce((sum, v) => sum + v, 0);
    if (totalRefs > 0) {
      throw new BadRequestException(
        `Cannot delete "${item.itemCode}" because it has linked ERP history (${totalRefs} record(s)). Mark it Inactive instead.`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.rmStockBucket.deleteMany({ where: { itemId: id } });
      await tx.rmItem.delete({ where: { id } });
    });
    return { success: true, message: `Item ${item.itemCode} deleted.` };
  }

  async checkDuplicateItemName(name?: string, excludeId?: string) {
    const q = String(name || '').trim().replace(/\s+/g, ' ');
    if (q.length < 3) return [];
    const candidates = await this.prisma.rmItem.findMany({
      where: {
        ...(excludeId ? { id: { not: excludeId } } : {}),
        itemName: { contains: q, mode: 'insensitive' },
      },
      orderBy: { itemCode: 'asc' },
      take: 5,
      select: {
        id: true,
        itemCode: true,
        itemName: true,
        isActive: true,
        subCategory1: true,
        category: { select: { code: true, name: true } },
      },
    });
    return candidates;
  }

  async getItemQr(id: string, origin?: string) {
    const item = await this.prisma.rmItem.findUnique({
      where: { id },
      include: { category: { select: { code: true, name: true } } },
    });
    if (!item) throw new NotFoundException('RM Item not found');

    const safeOrigin =
      origin && /^https?:\/\/[^/\s]+$/i.test(origin.trim())
        ? origin.trim().replace(/\/+$/, '')
        : 'https://rfgenix.com';
    const qrUrl = `${safeOrigin}/rm-store/items?search=${encodeURIComponent(item.itemCode)}`;
    const qrDataUrl = await QRCode.toDataURL(qrUrl, {
      width: 320,
      margin: 1,
      errorCorrectionLevel: 'M',
    });

    return {
      id: item.id,
      itemCode: item.itemCode,
      itemName: item.itemName,
      categoryCode: item.category?.code || '',
      categoryName: item.category?.name || '',
      subCategory1: item.subCategory1 || '',
      storageLocation: item.storageLocation || '',
      uom: item.uom,
      qrUrl,
      qrDataUrl,
    };
  }

  async bulkUpsertItems(body: any, user: any) {
    if (!isSuperAdmin(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can bulk update Item Master records.');
    }
    const rows: any[] = Array.isArray(body?.rows) ? body.rows : [];
    if (rows.length === 0) {
      throw new BadRequestException('No rows provided for bulk import.');
    }
    if (rows.length > 1000) {
      throw new BadRequestException('Maximum 1,000 rows allowed per bulk upload.');
    }

    await this.ensureCategories();
    const [categories, suppliers] = await Promise.all([
      this.prisma.rmCategory.findMany(),
      this.prisma.rmSupplier.findMany({ select: { id: true, supplierCode: true } }),
    ]);
    const catByCode = new Map(categories.map((c) => [c.code.toUpperCase(), c.id]));
    const supByCode = new Map(suppliers.map((s) => [s.supplierCode.toUpperCase(), s.id]));

    let created = 0;
    let updated = 0;
    let skipped = 0;
    const errors: Array<{ row: number; itemCode: string; message: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const raw = rows[i] || {};
      const rowNum = i + 2; // 1-based CSV with header on row 1
      const itemCode = String(raw.itemCode || '').trim().toUpperCase();
      if (!itemCode) {
        skipped++;
        continue;
      }

      try {
        const existing = await this.prisma.rmItem.findUnique({ where: { itemCode } });
        const hasVal = (v: any) => v !== undefined && v !== null && String(v).trim() !== '';

        // Validate numeric fields when provided
        const parseNonNeg = (v: any, label: string): number | undefined => {
          if (!hasVal(v)) return undefined;
          const n = Number(v);
          if (!Number.isFinite(n) || n < 0) throw new Error(`${label} must be a non-negative number.`);
          return n;
        };
        const minStockLevel = parseNonNeg(raw.minStockLevel, 'Min Stock');
        const avgStockLevel = parseNonNeg(raw.avgStockLevel, 'Avg Stock');
        const maxStockLevel = parseNonNeg(raw.maxStockLevel, 'Max Stock');
        const unitPrice = parseNonNeg(raw.unitPrice, 'Unit Price');
        const stdCons = parseNonNeg(raw.standardConsumptionPerSqm, 'Std Consumption/SQM');
        const shelfLifeRaw = hasVal(raw.shelfLifeDays) ? Number(raw.shelfLifeDays) : undefined;
        if (shelfLifeRaw !== undefined && (!Number.isFinite(shelfLifeRaw) || shelfLifeRaw < 1)) {
          throw new Error('Shelf Life Days must be at least 1.');
        }
        const nearExpiryRaw = hasVal(raw.nearExpiryDays) ? Number(raw.nearExpiryDays) : undefined;
        if (nearExpiryRaw !== undefined && (!Number.isFinite(nearExpiryRaw) || nearExpiryRaw < 1)) {
          throw new Error('Near-Expiry Alert Days must be at least 1.');
        }
        const leadTimeRaw = hasVal(raw.leadTimeDays) ? Number(raw.leadTimeDays) : undefined;
        if (leadTimeRaw !== undefined && (!Number.isFinite(leadTimeRaw) || leadTimeRaw < 0)) {
          throw new Error('Lead Time (Days) must be a non-negative integer.');
        }
        const hasExpiryRaw = hasVal(raw.hasExpiryCondition)
          ? ['yes', 'true', '1', 'y'].includes(String(raw.hasExpiryCondition).trim().toLowerCase())
          : undefined;
        const iqcRequiredRaw = hasVal(raw.iqcRequired)
          ? ['yes', 'true', '1', 'y'].includes(String(raw.iqcRequired).trim().toLowerCase())
          : undefined;

        let preferredSupplierId: string | null | undefined = undefined;
        if (raw.preferredSupplierCode !== undefined) {
          const sc = String(raw.preferredSupplierCode || '').trim().toUpperCase();
          if (!sc) {
            preferredSupplierId = null;
          } else {
            const supId = supByCode.get(sc);
            if (!supId) throw new Error(`Supplier code "${sc}" not found in Supplier Master.`);
            preferredSupplierId = supId;
          }
        }

        const effMin = minStockLevel ?? existing?.minStockLevel ?? 0;
        const effAvg = avgStockLevel ?? existing?.avgStockLevel ?? 0;
        const effMax = maxStockLevel ?? existing?.maxStockLevel ?? 0;
        if (effMax > 0 && (effMin > effMax || effAvg > effMax)) {
          throw new Error('Max Stock must be >= Min Stock and Avg Stock.');
        }

        if (existing) {
          const catId = hasVal(raw.categoryCode) ? catByCode.get(String(raw.categoryCode).trim().toUpperCase()) : undefined;
          if (hasVal(raw.categoryCode) && !catId) {
            throw new Error(`Unknown category code "${raw.categoryCode}".`);
          }
          const nextSc1 = raw.subCategory1 !== undefined ? String(raw.subCategory1 || '').trim() || null : existing.subCategory1;
          const nextSc2 = raw.subCategory2 !== undefined ? String(raw.subCategory2 || '').trim() || null : existing.subCategory2;
          if (nextSc2 && !nextSc1) {
            throw new Error('Sub Category 1 is required when Sub Category 2 is specified.');
          }
          await this.prisma.rmItem.update({
            where: { id: existing.id },
            data: {
              ...(hasVal(raw.itemName) ? { itemName: String(raw.itemName).trim() } : {}),
              ...(catId ? { categoryId: catId } : {}),
              ...(raw.subCategory1 !== undefined ? { subCategory1: nextSc1 } : {}),
              ...(raw.subCategory2 !== undefined ? { subCategory2: nextSc2 } : {}),
              ...(hasVal(raw.uom) ? { uom: String(raw.uom).trim().toUpperCase() } : {}),
              ...(minStockLevel !== undefined ? { minStockLevel } : {}),
              ...(avgStockLevel !== undefined ? { avgStockLevel } : {}),
              ...(maxStockLevel !== undefined ? { maxStockLevel } : {}),
              ...(shelfLifeRaw !== undefined ? { shelfLifeDays: Math.round(shelfLifeRaw) } : {}),
              ...(nearExpiryRaw !== undefined ? { nearExpiryDays: Math.round(nearExpiryRaw) } : {}),
              ...(leadTimeRaw !== undefined ? { leadTimeDays: Math.round(leadTimeRaw) } : {}),
              ...(hasExpiryRaw !== undefined ? { hasExpiryCondition: hasExpiryRaw } : {}),
              ...(iqcRequiredRaw !== undefined ? { iqcRequired: iqcRequiredRaw } : {}),
              ...(raw.storageLocation !== undefined ? { storageLocation: String(raw.storageLocation || '').trim() || null } : {}),
              ...(preferredSupplierId !== undefined ? { preferredSupplierId } : {}),
              ...(unitPrice !== undefined ? { unitPrice } : {}),
              ...(stdCons !== undefined ? { standardConsumptionPerSqm: stdCons } : {}),
            },
          });
          updated++;
        } else {
          const itemName = String(raw.itemName || '').trim();
          const catCode = String(raw.categoryCode || '').trim().toUpperCase();
          const categoryId = catByCode.get(catCode);
          if (!itemName || !categoryId) {
            throw new Error('New item requires itemName and valid categoryCode (RFMS1–RFMS10).');
          }
          const sc1 = hasVal(raw.subCategory1) ? String(raw.subCategory1).trim() : null;
          const sc2 = hasVal(raw.subCategory2) ? String(raw.subCategory2).trim() : null;
          if (sc2 && !sc1) {
            throw new Error('Sub Category 1 is required when Sub Category 2 is specified.');
          }
          await this.prisma.$transaction(async (tx) => {
            const item = await tx.rmItem.create({
              data: {
                itemCode,
                itemName,
                categoryId,
                subCategory1: sc1,
                subCategory2: sc2,
                uom: hasVal(raw.uom) ? String(raw.uom).trim().toUpperCase() : 'NOS',
                minStockLevel: minStockLevel ?? 0,
                avgStockLevel: avgStockLevel ?? 0,
                maxStockLevel: maxStockLevel ?? 0,
                shelfLifeDays: shelfLifeRaw !== undefined ? Math.round(shelfLifeRaw) : null,
                nearExpiryDays: nearExpiryRaw !== undefined ? Math.round(nearExpiryRaw) : 30,
                leadTimeDays: leadTimeRaw !== undefined ? Math.round(leadTimeRaw) : null,
                hasExpiryCondition: hasExpiryRaw ?? false,
                iqcRequired: iqcRequiredRaw ?? (catCode === 'RFMS1' || catCode === 'RFMS3'),
                storageLocation: hasVal(raw.storageLocation) ? String(raw.storageLocation).trim() : null,
                preferredSupplierId: preferredSupplierId ?? null,
                unitPrice: unitPrice ?? 0,
                standardConsumptionPerSqm: stdCons ?? null,
              },
            });
            await tx.rmStockBucket.create({
              data: { itemId: item.id, avgUnitCost: item.unitPrice },
            });
          });
          created++;
        }
      } catch (err: any) {
        errors.push({ row: rowNum, itemCode, message: err?.message || 'Invalid row' });
      }
    }

    return { total: rows.length, created, updated, skipped, errors };
  }

  // ── SOP / TDS / MSDS Technical Documents (C) ─────────────────────────────
  async listDocuments(params: { itemId?: string; docType?: string; latestOnly?: string }) {
    const where: any = {};
    if (params.itemId) where.itemId = params.itemId;
    if (params.docType) where.docType = params.docType.toUpperCase();
    if (params.latestOnly === 'true') where.isLatestApproved = true;

    return this.prisma.rmItemDocument.findMany({
      where,
      orderBy: [{ isLatestApproved: 'desc' }, { createdAt: 'desc' }],
      include: {
        item: { select: { id: true, itemCode: true, itemName: true, category: { select: { code: true, name: true } } } },
        uploadedBy: { select: { name: true, email: true } },
      },
    });
  }

  async uploadDocument(body: any, user: any) {
    if (!isSuperAdmin(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can upload or update SOP/TDS/MSDS documents. Other users have View-Only access.');
    }
    const itemId = body.itemId;
    const docType = String(body.docType || 'SOP').toUpperCase();
    if (!['SOP', 'TDS', 'MSDS', 'OTHER'].includes(docType)) {
      throw new BadRequestException('docType must be SOP, TDS, MSDS, or OTHER.');
    }
    const title = String(body.title || '').trim();
    const version = String(body.version || 'v1.0').trim();
    if (!itemId || !title) throw new BadRequestException('itemId and title are required.');

    const saved = saveBase64Upload(body.fileData, 'docs', body.fileName);
    if (!saved) throw new BadRequestException('Document file is required.');

    return this.prisma.$transaction(async (tx) => {
      // Mark previous approved versions of same item + docType as archived history
      await tx.rmItemDocument.updateMany({
        where: { itemId, docType, isLatestApproved: true },
        data: { isLatestApproved: false },
      });
      return tx.rmItemDocument.create({
        data: {
          itemId,
          docType,
          title,
          version,
          fileUrl: saved.url,
          fileName: saved.fileName,
          isLatestApproved: true,
          uploadedById: user.id,
          approvedAt: new Date(),
        },
        include: {
          item: { select: { id: true, itemCode: true, itemName: true } },
          uploadedBy: { select: { name: true, email: true } },
        },
      });
    });
  }

  // ── Gate Entry Helpers (Audit Trail, Header Sync & Direct Store Stock) ───
  private async logGateAudit(
    tx: any,
    params: {
      gateEntryId: string;
      gateEntryItemId?: string | null;
      action: string;
      fromStatus?: string | null;
      toStatus?: string | null;
      remarks?: string | null;
      user: any;
    },
  ) {
    await tx.rmGateEntryAuditLog.create({
      data: {
        gateEntryId: params.gateEntryId,
        gateEntryItemId: params.gateEntryItemId || null,
        action: params.action,
        fromStatus: params.fromStatus || null,
        toStatus: params.toStatus || null,
        remarks: params.remarks?.trim() || null,
        actorUserId: params.user.id,
        actorName: params.user?.name || null,
        actorRole: String(params.user?.roleName || params.user?.role?.name || params.user?.role || '').trim().toUpperCase() || null,
      },
    });
  }

  private async syncGateEntryHeader(tx: any, gateEntryId: string) {
    const items = await tx.rmGateEntryItem.findMany({
      where: { gateEntryId },
      orderBy: { lineNo: 'asc' },
    });
    if (items.length === 0) return null;
    const headerStatus = computeHeaderOverallStatus(items.map((i: any) => i.overallStatus));
    const first = items[0];
    const allPosted = items.every((i: any) => Boolean(i.storeStockPostedAt));
    const latestPostedAt = allPosted
      ? items.reduce((max: Date | null, i: any) => (!max || (i.storeStockPostedAt && i.storeStockPostedAt > max) ? i.storeStockPostedAt : max), null)
      : first.storeStockPostedAt || null;
    const latestFinalAt = items.reduce(
      (max: Date | null, i: any) => (!max || (i.finalApprovedAt && i.finalApprovedAt > max) ? i.finalApprovedAt : max),
      first.finalApprovedAt || null,
    );
    return tx.rmGateEntry.update({
      where: { id: gateEntryId },
      data: {
        overallStatus: headerStatus,
        storeStatus: first.storeStatus,
        storeVerifiedQty: first.storeVerifiedQty,
        storeDiscrepancyNote: first.qtyMismatchRemark || first.damageRemark || first.packagingRemark || null,
        storeVerifiedAt: first.storeVerifiedAt,
        storeVerifiedById: first.storeVerifiedById,
        iqcStatus: first.iqcStatus,
        iqcApprovedQty: first.iqcApprovedQty,
        iqcRejectedQty: first.iqcRejectedQty,
        iqcHoldQty: first.iqcHoldQty,
        iqcRemarks: first.iqcRemarks,
        iqcReportUrl: first.iqcReportUrl,
        iqcInspectedAt: first.iqcInspectedAt,
        iqcInspectedById: first.iqcInspectedById,
        finalApprovedAt: latestFinalAt,
        storeStockPostedAt: latestPostedAt,
      },
    });
  }

  private async postDirectStoreStock(
    tx: any,
    entry: any,
    line: any,
    item: any,
    qty: number,
    user: any,
    isDeviation: boolean,
    remarks?: string | null,
  ) {
    const unitCost = (line.unitPrice || 0) > 0 ? line.unitPrice : item.unitPrice || 0;
    const bucket = await this.ensureBucket(tx, line.itemId, unitCost);
    const daysLeft = calcDaysRemaining(line.expiryDate);
    const isAlreadyExpired = daysLeft !== null && daysLeft < 0;

    const batch = await tx.rmBatch.create({
      data: {
        itemId: line.itemId,
        batchNo: line.batchNo || `${entry.entryNo}-L${line.lineNo}`,
        mfgDate: line.mfgDate,
        expiryDate: line.expiryDate,
        shelfLifeDays: item.shelfLifeDays,
        receivedQty: qty,
        availableQty: isAlreadyExpired ? 0 : qty,
        expiredQty: isAlreadyExpired ? qty : 0,
        unitCost,
        status: isAlreadyExpired ? 'EXPIRED' : 'LIVE',
        gateEntryId: entry.id,
        gateEntryItemId: line.id,
      },
    });

    let newLive = bucket.liveQty;
    let newExpired = bucket.expiredQty;
    let newAvgCost = bucket.avgUnitCost || item.unitPrice || 0;
    if (isAlreadyExpired) {
      newExpired = round2(newExpired + qty);
    } else {
      const oldVal = bucket.liveQty * (bucket.avgUnitCost || item.unitPrice || 0);
      const inVal = qty * unitCost;
      newLive = round2(bucket.liveQty + qty);
      newAvgCost = newLive > 0 ? round2((oldVal + inVal) / newLive) : unitCost;
    }

    await tx.rmStockBucket.update({
      where: { id: bucket.id },
      data: { liveQty: newLive, expiredQty: newExpired, avgUnitCost: newAvgCost },
    });
    if (!isAlreadyExpired && newAvgCost > 0) {
      await tx.rmItem.update({ where: { id: line.itemId }, data: { unitPrice: newAvgCost } });
    }

    const txType = isAlreadyExpired ? 'EXPIRY_MOVE' : isDeviation ? 'DEVIATION_DIRECT_IN' : 'DIRECT_STORE_IN';
    await tx.rmStockTransaction.create({
      data: {
        itemId: line.itemId,
        batchId: batch.id,
        txType,
        bucket: isAlreadyExpired ? 'EXPIRED' : 'LIVE',
        direction: 'IN',
        qty,
        unitCost,
        totalValue: round2(qty * unitCost),
        balanceAfter: isAlreadyExpired ? newExpired : newLive,
        sourceType: isDeviation ? 'PURCHASE_DEVIATION' : 'DIRECT_STORE',
        sourceRef: entry.entryNo,
        remarks: `${isDeviation ? '[DEVIATION] ' : ''}${remarks?.trim() || `Direct Store Receipt (${entry.entryNo})`}`,
        createdById: user.id,
      },
    });

    return batch;
  }

  private async postPurchaseHoldOrRejectBatch(
    tx: any,
    entry: any,
    line: any,
    item: any,
    qty: number,
    target: 'HOLD' | 'REJECTED',
    user: any,
    remarks: string,
  ) {
    const unitCost = (line.unitPrice || 0) > 0 ? line.unitPrice : item.unitPrice || 0;
    const bucket = await this.ensureBucket(tx, line.itemId, unitCost);
    const existingHoldBatch = await tx.rmBatch.findFirst({
      where: { gateEntryItemId: line.id, holdQty: { gt: 0 } },
      orderBy: { createdAt: 'desc' },
    });

    if (target === 'HOLD') {
      if (existingHoldBatch) return existingHoldBatch;
      const batch = await tx.rmBatch.create({
        data: {
          itemId: line.itemId,
          batchNo: line.batchNo || `${entry.entryNo}-L${line.lineNo}`,
          mfgDate: line.mfgDate,
          expiryDate: line.expiryDate,
          shelfLifeDays: item.shelfLifeDays,
          receivedQty: qty,
          availableQty: 0,
          holdQty: qty,
          unitCost,
          status: 'HOLD',
          gateEntryId: entry.id,
          gateEntryItemId: line.id,
        },
      });
      const newHold = round2(bucket.holdQty + qty);
      await tx.rmStockBucket.update({ where: { id: bucket.id }, data: { holdQty: newHold } });
      await tx.rmStockTransaction.create({
        data: {
          itemId: line.itemId,
          batchId: batch.id,
          txType: 'PURCHASE_HOLD',
          bucket: 'HOLD',
          direction: 'IN',
          qty,
          unitCost,
          totalValue: round2(qty * unitCost),
          balanceAfter: newHold,
          sourceType: 'PURCHASE_APPROVAL',
          sourceRef: entry.entryNo,
          remarks: `[HOLD] ${remarks}`,
          createdById: user.id,
        },
      });
      return batch;
    }

    if (existingHoldBatch) {
      const moveQty = round2(existingHoldBatch.holdQty);
      const batch = await tx.rmBatch.update({
        where: { id: existingHoldBatch.id },
        data: { holdQty: 0, rejectedQty: round2(existingHoldBatch.rejectedQty + moveQty), status: 'REJECTED' },
      });
      const newHold = round2(Math.max(0, bucket.holdQty - moveQty));
      const newRej = round2(bucket.rejectedQty + moveQty);
      await tx.rmStockBucket.update({ where: { id: bucket.id }, data: { holdQty: newHold, rejectedQty: newRej } });
      await tx.rmStockTransaction.create({
        data: {
          itemId: line.itemId,
          batchId: batch.id,
          txType: 'PURCHASE_HOLD_TO_REJECT',
          bucket: 'REJECTED',
          direction: 'IN',
          qty: moveQty,
          unitCost,
          totalValue: round2(moveQty * unitCost),
          balanceAfter: newRej,
          sourceType: 'PURCHASE_APPROVAL',
          sourceRef: entry.entryNo,
          remarks: `[REJECTED FROM HOLD] ${remarks}`,
          createdById: user.id,
        },
      });
      return batch;
    }

    const batch = await tx.rmBatch.create({
      data: {
        itemId: line.itemId,
        batchNo: line.batchNo || `${entry.entryNo}-L${line.lineNo}`,
        mfgDate: line.mfgDate,
        expiryDate: line.expiryDate,
        shelfLifeDays: item.shelfLifeDays,
        receivedQty: qty,
        availableQty: 0,
        rejectedQty: qty,
        unitCost,
        status: 'REJECTED',
        gateEntryId: entry.id,
        gateEntryItemId: line.id,
      },
    });
    const newRej = round2(bucket.rejectedQty + qty);
    await tx.rmStockBucket.update({ where: { id: bucket.id }, data: { rejectedQty: newRej } });
    await tx.rmStockTransaction.create({
      data: {
        itemId: line.itemId,
        batchId: batch.id,
        txType: 'PURCHASE_REJECT',
        bucket: 'REJECTED',
        direction: 'IN',
        qty,
        unitCost,
        totalValue: round2(qty * unitCost),
        balanceAfter: newRej,
        sourceType: 'PURCHASE_APPROVAL',
        sourceRef: entry.entryNo,
        remarks: `[REJECTED] ${remarks}`,
        createdById: user.id,
      },
    });
    return batch;
  }

  private async releasePurchaseHoldForDeviation(tx: any, entry: any, line: any, user: any, remarks: string) {
    const existingHoldBatch = await tx.rmBatch.findFirst({
      where: { gateEntryItemId: line.id, holdQty: { gt: 0 } },
      orderBy: { createdAt: 'desc' },
    });
    if (!existingHoldBatch) return;
    const moveQty = round2(existingHoldBatch.holdQty);
    const bucket = await this.ensureBucket(tx, line.itemId, existingHoldBatch.unitCost);
    await tx.rmBatch.update({ where: { id: existingHoldBatch.id }, data: { holdQty: 0, status: 'DEPLETED' } });
    const newHold = round2(Math.max(0, bucket.holdQty - moveQty));
    await tx.rmStockBucket.update({ where: { id: bucket.id }, data: { holdQty: newHold } });
    await tx.rmStockTransaction.create({
      data: {
        itemId: line.itemId,
        batchId: existingHoldBatch.id,
        txType: 'PURCHASE_HOLD_RELEASE',
        bucket: 'HOLD',
        direction: 'OUT',
        qty: moveQty,
        unitCost: existingHoldBatch.unitCost,
        totalValue: round2(moveQty * existingHoldBatch.unitCost),
        balanceAfter: newHold,
        sourceType: 'PURCHASE_APPROVAL',
        sourceRef: entry.entryNo,
        remarks: `[RELEASED UNDER DEVIATION] ${remarks}`,
        createdById: user.id,
      },
    });
  }

  private safeParseStringArray(raw?: string | null): string[] {
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private serializeGateEntry(row: any) {
    const items = (row.items || []).map((li: any) => ({
      ...li,
      photoUrls: this.safeParseStringArray(li.photoUrlsJson),
    }));
    const pendingVerificationCount = items.filter((i: any) => i.storeStatus === 'PENDING').length;
    const pendingPurchaseCount = items.filter((i: any) => i.purchaseApprovalStatus === 'PENDING').length;
    const holdCount = items.filter((i: any) => i.overallStatus === 'ON_HOLD').length;
    return {
      ...row,
      photoUrls: this.safeParseStringArray(row.photoUrlsJson),
      items,
      pendingVerificationCount,
      pendingPurchaseCount,
      holdCount,
    };
  }

  // ── Store Receipt / Gate Entry (Step 1, 2, 2B Purchase & 3 Routing) ──────
  async listGateEntries(params: {
    date?: string;
    month?: string;
    year?: string;
    itemId?: string;
    categoryId?: string;
    overallStatus?: string;
    routingType?: string;
    purchaseApprovalStatus?: string;
    storeStatus?: string;
    iqcStatus?: string;
  }) {
    const where: any = {};
    const dt = buildDateFilter(params);
    if (dt) where.createdAt = dt;
    if (params.itemId) {
      where.OR = [{ itemId: params.itemId }, { items: { some: { itemId: params.itemId } } }];
    }
    if (params.categoryId) {
      where.AND = [
        ...(where.AND || []),
        {
          OR: [
            { item: { categoryId: params.categoryId } },
            { items: { some: { item: { categoryId: params.categoryId } } } },
          ],
        },
      ];
    }
    if (params.overallStatus && params.overallStatus !== 'ALL') {
      where.overallStatus = params.overallStatus.toUpperCase();
    }
    const lineCond: any = {};
    if (params.routingType && params.routingType !== 'ALL') {
      lineCond.routingType = params.routingType.toUpperCase();
    }
    if (params.purchaseApprovalStatus && params.purchaseApprovalStatus !== 'ALL') {
      lineCond.purchaseApprovalStatus = params.purchaseApprovalStatus.toUpperCase();
    }
    if (Object.keys(lineCond).length > 0) {
      where.AND = [...(where.AND || []), { items: { some: lineCond } }];
    }
    if (params.storeStatus) where.storeStatus = params.storeStatus.toUpperCase();
    if (params.iqcStatus) where.iqcStatus = params.iqcStatus.toUpperCase();

    const rows = await this.prisma.rmGateEntry.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        item: { include: { category: true } },
        supplier: true,
        securityBy: { select: { name: true, email: true } },
        storeVerifiedBy: { select: { name: true, email: true } },
        iqcInspectedBy: { select: { name: true, email: true } },
        items: {
          orderBy: { lineNo: 'asc' },
          include: {
            item: { include: { category: true } },
            storeVerifiedBy: { select: { name: true, email: true } },
            purchaseApprovedBy: { select: { name: true, email: true } },
            iqcInspectedBy: { select: { name: true, email: true } },
            iqcLogs: { orderBy: { createdAt: 'desc' }, include: { inspectedBy: { select: { name: true } } } },
          },
        },
        auditLogs: { orderBy: { createdAt: 'desc' }, take: 30 },
      },
    });

    return rows.map((r) => this.serializeGateEntry(r));
  }

  async getGateEntryDetail(id: string) {
    const row = await this.prisma.rmGateEntry.findUnique({
      where: { id },
      include: {
        item: { include: { category: true } },
        supplier: true,
        securityBy: { select: { name: true, email: true } },
        storeVerifiedBy: { select: { name: true, email: true } },
        iqcInspectedBy: { select: { name: true, email: true } },
        items: {
          orderBy: { lineNo: 'asc' },
          include: {
            item: { include: { category: true } },
            storeVerifiedBy: { select: { name: true, email: true } },
            purchaseApprovedBy: { select: { name: true, email: true } },
            iqcInspectedBy: { select: { name: true, email: true } },
            batches: { orderBy: { createdAt: 'desc' } },
            iqcLogs: { orderBy: { createdAt: 'desc' }, include: { inspectedBy: { select: { name: true } } } },
          },
        },
        auditLogs: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!row) throw new NotFoundException('Gate Entry not found');
    return this.serializeGateEntry(row);
  }

  async createGateEntry(body: any, user: any) {
    if (!canEditGateEntry(user)) {
      throw new ForbiddenException('Only Security ID, Store ID, or Super Admin can create Gate Entries.');
    }

    const supplier = await this.prisma.rmSupplier.findUnique({ where: { id: body.supplierId } });
    if (!supplier) throw new NotFoundException('Supplier not found');

    const rawMode = String(body.transportMode || '').trim();
    if (!rawMode) {
      throw new BadRequestException('Transport Mode is required.');
    }
    if (!TRANSPORT_MODES.includes(rawMode as any)) {
      throw new BadRequestException(`Invalid Transport Mode "${rawMode}". Allowed: ${TRANSPORT_MODES.join(', ')}`);
    }

    const invoiceSaved = saveBase64Upload(body.invoiceFile, 'invoices', body.invoiceFileName);
    if (!invoiceSaved) {
      throw new BadRequestException('Invoice Copy attachment is mandatory to submit a Gate Entry.');
    }

    const vehicleNumber = body.vehicleNumber?.trim() || null;
    const deliveredBy = (body.deliveredBy ?? body.broughtBy)?.trim() || null;
    const companyName = body.companyName?.trim() || supplier.name;

    // Module 10: Order Type (WITHOUT_PO_PI | WITH_PO | WITH_PI) + partial delivery tracking
    const orderType = String(body.orderType || 'WITHOUT_PO_PI').trim().toUpperCase();
    if (!['WITHOUT_PO_PI', 'WITH_PO', 'WITH_PI'].includes(orderType)) {
      throw new BadRequestException('orderType must be WITHOUT_PO_PI, WITH_PO, or WITH_PI.');
    }
    let linkedPr: any = null;
    let poRefNo: string | null = body.poRefNo?.trim() || null;
    let piRefNo: string | null = body.piRefNo?.trim() || null;
    if (orderType === 'WITH_PO' || orderType === 'WITH_PI') {
      if (body.purchaseRequestId) {
        linkedPr = await this.prisma.rmPurchaseRequest.findUnique({ where: { id: body.purchaseRequestId } });
      } else if (orderType === 'WITH_PO' && poRefNo) {
        linkedPr = await this.prisma.rmPurchaseRequest.findFirst({ where: { poNo: poRefNo } });
      } else if (orderType === 'WITH_PI' && piRefNo) {
        linkedPr = await this.prisma.rmPurchaseRequest.findFirst({ where: { piNo: piRefNo } });
      }
      if (!linkedPr) {
        throw new BadRequestException(`Please select an existing ${orderType === 'WITH_PO' ? 'Purchase Order (PO)' : 'Proforma Invoice (PI)'} record.`);
      }
      if (['COMPLETED', 'RECEIVED', 'REJECTED', 'CANCELLED'].includes(linkedPr.status)) {
        throw new BadRequestException(
          `Cannot receive against ${linkedPr.prNo} because it is already closed in "${linkedPr.status}" status.`,
        );
      }
      if (orderType === 'WITH_PO') poRefNo = poRefNo || linkedPr.poNo || linkedPr.prNo;
      if (orderType === 'WITH_PI') piRefNo = piRefNo || linkedPr.piNo || linkedPr.prNo;
    }

    const rawLines: any[] =
      Array.isArray(body.items) && body.items.length > 0
        ? body.items
        : [
            {
              itemId: body.itemId,
              receivedQty: body.receivedQty,
              unitPrice: body.unitPrice,
              batchNo: body.batchNo,
              mfgDate: body.mfgDate,
              expiryDate: body.expiryDate,
              photos: body.photos,
            },
          ];

    if (rawLines.length === 0) {
      throw new BadRequestException('At least one material must be added to the Gate Entry.');
    }

    const validatedLines: Array<{
      lineNo: number;
      item: any;
      receivedQty: number;
      unitPrice: number;
      batchNo: string | null;
      mfgDate: Date | null;
      expiryDate: Date | null;
      photoUrls: string[];
      routingType: 'IQC' | 'DIRECT_STORE';
    }> = [];

    for (let idx = 0; idx < rawLines.length; idx++) {
      const ln = rawLines[idx] || {};
      const item = await this.prisma.rmItem.findUnique({ where: { id: ln.itemId }, include: { category: true } });
      if (!item) throw new NotFoundException(`Line ${idx + 1}: Material not found in Item Master.`);

      const receivedQty = round2(num(ln.receivedQty));
      if (receivedQty <= 0) {
        throw new BadRequestException(`Line ${idx + 1} (${item.itemCode}): Received Quantity must be greater than zero.`);
      }

      const photoList = Array.isArray(ln.photos) ? ln.photos : idx === 0 && Array.isArray(body.photos) ? body.photos : [];
      const photoUrls: string[] = [];
      for (const p of photoList.slice(0, 2)) {
        const saved = saveBase64Upload(typeof p === 'string' ? p : p?.data, 'gate', typeof p === 'object' ? p?.fileName : undefined);
        if (saved) photoUrls.push(saved.url);
      }
      if (photoUrls.length === 0) {
        throw new BadRequestException(`Line ${idx + 1} (${item.itemCode}): Material Photograph is mandatory.`);
      }

      let mfgDate: Date | null = ln.mfgDate ? new Date(ln.mfgDate) : null;
      let expiryDate: Date | null = ln.expiryDate ? new Date(ln.expiryDate) : null;
      if (mfgDate && isNaN(mfgDate.getTime())) throw new BadRequestException(`Line ${idx + 1}: Invalid Manufacturing Date.`);
      if (expiryDate && isNaN(expiryDate.getTime())) throw new BadRequestException(`Line ${idx + 1}: Invalid Expiry Date.`);

      if (item.hasExpiryCondition) {
        if (!mfgDate || !expiryDate) {
          throw new BadRequestException(
            `Line ${idx + 1} (${item.itemCode}): Both Manufacturing Date and Expiry Date are mandatory because Expiry Condition is enabled in Item Master.`,
          );
        }
        if (expiryDate < mfgDate) {
          throw new BadRequestException(`Line ${idx + 1} (${item.itemCode}): Expiry Date cannot be earlier than Manufacturing Date.`);
        }
      } else if (mfgDate && !expiryDate && item.shelfLifeDays) {
        expiryDate = new Date(mfgDate.getTime() + item.shelfLifeDays * 24 * 60 * 60 * 1000);
      }

      const unitPrice =
        ln.unitPrice !== undefined && ln.unitPrice !== '' && ln.unitPrice !== null ? Math.max(0, num(ln.unitPrice)) : item.unitPrice || 0;

      validatedLines.push({
        lineNo: idx + 1,
        item,
        receivedQty,
        unitPrice,
        batchNo: ln.batchNo?.trim() || null,
        mfgDate,
        expiryDate,
        photoUrls,
        routingType: resolveRoutingType(item.category?.code, item.iqcRequired),
      });
    }

    // Module 10: Prevent over-receipt / duplicate receipt against linked PO/PI
    if (linkedPr) {
      const targetLineQty = validatedLines
        .filter((vl) => !linkedPr.itemId || vl.item.id === linkedPr.itemId)
        .reduce((s, vl) => s + vl.receivedQty, 0);
      const orderedTotal = round2(linkedPr.orderedQty || linkedPr.requestedQty || 0);
      const alreadyReceived = round2(linkedPr.receivedQty || 0);
      if (targetLineQty <= 0) {
        throw new BadRequestException(
          `At least one line item in this Gate Entry must match the linked ${orderType === 'WITH_PO' ? 'PO' : 'PI'} (${linkedPr.poNo || linkedPr.piNo || linkedPr.prNo}).`,
        );
      }
      if (orderedTotal > 0 && alreadyReceived + targetLineQty > orderedTotal + 0.01) {
        const remaining = round2(Math.max(0, orderedTotal - alreadyReceived));
        throw new BadRequestException(
          `Over-receipt blocked: Ordered ${orderedTotal}, Already Received ${alreadyReceived}, Remaining ${remaining}. Cannot receive ${round2(targetLineQty)}.`,
        );
      }
    }

    const entryNo = await this.nextSeqNumber('GE', 'gate');
    const first = validatedLines[0];

    const created = await this.prisma.$transaction(async (tx) => {
      const entry = await tx.rmGateEntry.create({
        data: {
          entryNo,
          itemId: first.item.id,
          supplierId: supplier.id,
          orderType,
          purchaseRequestId: linkedPr?.id || null,
          poRefNo,
          piRefNo,
          receivedQty: first.receivedQty,
          unitPrice: first.unitPrice,
          invoiceNo: body.invoiceNo?.trim() || null,
          orderedBy: body.orderedBy?.trim() || null,
          broughtBy: deliveredBy,
          deliveredBy,
          companyName,
          sentBy: body.sentBy?.trim() || companyName,
          transportMode: rawMode,
          vehicleNumber,
          overallStatus: 'PENDING_VERIFICATION',
          batchNo: first.batchNo || `${entryNo}-L1`,
          mfgDate: first.mfgDate,
          expiryDate: first.expiryDate,
          photoUrlsJson: JSON.stringify(first.photoUrls),
          invoiceUrl: invoiceSaved.url,
          securityStatus: 'COMPLETED',
          securityCompletedAt: new Date(),
          securityById: user.id,
          storeStatus: 'PENDING',
          iqcStatus: 'NOT_READY',
        },
      });

      // Module 10: Auto-update Purchase Request / PO / PI received qty & status
      if (linkedPr) {
        const freshPr = await tx.rmPurchaseRequest.findUnique({ where: { id: linkedPr.id } });
        if (freshPr) {
          const addQty = round2(
            validatedLines
              .filter((vl) => !freshPr.itemId || vl.item.id === freshPr.itemId)
              .reduce((s, vl) => s + vl.receivedQty, 0),
          );
          const orderedTotal = round2(freshPr.orderedQty || freshPr.requestedQty || 0);
          const nextReceived = round2((freshPr.receivedQty || 0) + addQty);
          if (orderedTotal > 0 && nextReceived > orderedTotal + 0.01) {
            throw new BadRequestException(`Concurrent over-receipt blocked against ${freshPr.prNo}.`);
          }
          const isComplete = orderedTotal > 0 && nextReceived >= orderedTotal - 0.01;
          await tx.rmPurchaseRequest.update({
            where: { id: freshPr.id },
            data: {
              orderedQty: orderedTotal,
              receivedQty: nextReceived,
              status: isComplete ? 'COMPLETED' : 'PARTIALLY_RECEIVED',
              ...(isComplete ? { completedAt: new Date() } : {}),
            },
          });
        }
      }

      for (const vl of validatedLines) {
        const line = await tx.rmGateEntryItem.create({
          data: {
            gateEntryId: entry.id,
            lineNo: vl.lineNo,
            itemId: vl.item.id,
            receivedQty: vl.receivedQty,
            unitPrice: vl.unitPrice,
            batchNo: vl.batchNo || `${entryNo}-L${vl.lineNo}`,
            mfgDate: vl.mfgDate,
            expiryDate: vl.expiryDate,
            photoUrlsJson: JSON.stringify(vl.photoUrls),
            routingType: vl.routingType,
            overallStatus: 'PENDING_VERIFICATION',
            storeStatus: 'PENDING',
            purchaseApprovalStatus: 'NOT_REQUIRED',
            iqcStatus: 'NOT_READY',
          },
        });
        await this.logGateAudit(tx, {
          gateEntryId: entry.id,
          gateEntryItemId: line.id,
          action: 'GATE_ENTRY_CREATED',
          fromStatus: 'NEW_GATE_ENTRY',
          toStatus: 'PENDING_VERIFICATION',
          remarks: `Security logged ${vl.receivedQty} ${vl.item.uom} of ${vl.item.itemCode} via ${rawMode}${vehicleNumber ? ` (${vehicleNumber})` : ''}. Auto-route: ${vl.routingType}.`,
          user,
        });
      }

      return tx.rmGateEntry.findUnique({
        where: { id: entry.id },
        include: {
          item: { include: { category: true } },
          supplier: true,
          securityBy: { select: { name: true, email: true } },
          items: { orderBy: { lineNo: 'asc' }, include: { item: { include: { category: true } } } },
          auditLogs: { orderBy: { createdAt: 'desc' } },
        },
      });
    });

    await this.notifyRoles(
      ['SUPER_ADMIN', 'STORE_KEEPER'],
      NotificationType.SYSTEM_ALERT,
      `New Gate Entry: ${entryNo}`,
      `Security logged ${validatedLines.length} material(s) from ${companyName} via ${rawMode}. Pending Store Verification.`,
      'RM_GATE_ENTRY',
      created?.id,
    );

    return this.serializeGateEntry(created);
  }

  async verifyStoreReceiptItem(itemId: string, body: any, user: any) {
    if (!canVerifyStore(user)) {
      throw new ForbiddenException('Only Store Team (STORE_KEEPER / STORE_DISPATCH) or Super Admin can verify receipts.');
    }

    const line = await this.prisma.rmGateEntryItem.findUnique({
      where: { id: itemId },
      include: { gateEntry: { include: { supplier: true } }, item: { include: { category: true } } },
    });
    if (!line) throw new NotFoundException('Gate Entry material line not found.');
    if (line.directStockPosted) {
      throw new BadRequestException('Cannot modify Store Verification after stock has already been posted to Live Inventory.');
    }
    if (!['NOT_READY', 'PENDING'].includes(line.iqcStatus)) {
      throw new BadRequestException('Cannot modify Store Verification after IQC has already processed this material.');
    }
    if (['HOLD', 'REJECTED', 'PASS_UNDER_DEVIATION'].includes(line.purchaseApprovalStatus)) {
      throw new BadRequestException('Purchase Team has already issued a decision for this material.');
    }

    const verifiedQty = round2(num(body.storeVerifiedQty ?? line.receivedQty));
    if (verifiedQty <= 0) throw new BadRequestException('Verified Quantity must be greater than zero.');

    const poInvoiceMatch = body.poInvoiceMatch !== undefined ? Boolean(body.poInvoiceMatch) : true;
    const hasDamage = Boolean(body.hasDamage);
    const hasPoorPackaging = Boolean(body.hasPoorPackaging);
    const manualIssueFlag = Boolean(body.manualIssueFlag);
    const qtyMismatch = Math.abs(verifiedQty - line.receivedQty) > 0.001;

    const qtyMismatchRemark = (body.qtyMismatchRemark ?? body.storeDiscrepancyNote ?? '').trim() || null;
    if (qtyMismatch && !qtyMismatchRemark) {
      throw new BadRequestException('Remark is mandatory when Verified Quantity does not match Received Quantity.');
    }
    if (manualIssueFlag && !qtyMismatchRemark) {
      throw new BadRequestException('Remark is mandatory when raising a manual issue to Purchase Team.');
    }

    const damageRemark = (body.damageRemark || '').trim() || null;
    const damageSaved = hasDamage ? saveBase64Upload(body.damagePhotoFile, 'damage', body.damagePhotoFileName) : null;
    const damagePhotoUrl = hasDamage ? damageSaved?.url || line.damagePhotoUrl || null : null;
    if (hasDamage) {
      if (!damageRemark) throw new BadRequestException('Damage Remark is mandatory when "Any Damage" is Yes.');
      if (!damagePhotoUrl) throw new BadRequestException('Damage Photograph is mandatory when "Any Damage" is Yes.');
    }

    const packagingRemark = (body.packagingRemark || '').trim() || null;
    const packagingSaved = hasPoorPackaging ? saveBase64Upload(body.packagingPhotoFile, 'packaging', body.packagingPhotoFileName) : null;
    const packagingPhotoUrl = hasPoorPackaging ? packagingSaved?.url || line.packagingPhotoUrl || null : null;
    if (hasPoorPackaging) {
      if (!packagingRemark) throw new BadRequestException('Packaging Remark is mandatory when "Poor Packaging" is Yes.');
      if (!packagingPhotoUrl) throw new BadRequestException('Poor Packaging Photograph is mandatory when "Poor Packaging" is Yes.');
    }

    const storeVerifiedByName = String(body.storeVerifiedByName || user?.name || '').trim();
    const storeVerifiedContact = String(body.storeVerifiedContact || '').trim();
    if (!storeVerifiedByName) throw new BadRequestException('Verified By (name) is mandatory.');
    if (!storeVerifiedContact) throw new BadRequestException('Contact Number of the verifying person is mandatory.');

    const routingType = resolveRoutingType(line.item.category?.code, line.item.iqcRequired);
    const hasIssue = qtyMismatch || !poInvoiceMatch || hasDamage || hasPoorPackaging || manualIssueFlag;
    const issueReasons: string[] = [];
    if (qtyMismatch) issueReasons.push(`Qty mismatch (Recv: ${line.receivedQty}, Verified: ${verifiedQty})`);
    if (!poInvoiceMatch) issueReasons.push('Material does not match PO & Invoice');
    if (hasDamage) issueReasons.push(`Damage: ${damageRemark}`);
    if (hasPoorPackaging) issueReasons.push(`Poor Packaging: ${packagingRemark}`);
    if (manualIssueFlag) issueReasons.push(`Other Issue: ${qtyMismatchRemark}`);

    const result = await this.prisma.$transaction(async (tx) => {
      // Atomic claim inside transaction prevents concurrent double-verification / double-posting
      const freshLine = await tx.rmGateEntryItem.findUnique({ where: { id: line.id } });
      if (!freshLine || freshLine.directStockPosted || !['NOT_READY', 'PENDING'].includes(freshLine.iqcStatus) || ['HOLD', 'REJECTED', 'PASS_UNDER_DEVIATION'].includes(freshLine.purchaseApprovalStatus)) {
        throw new ConflictException('This Gate Entry material line has already been processed by another request.');
      }
      if (hasIssue) {
        const updatedLine = await tx.rmGateEntryItem.update({
          where: { id: line.id },
          data: {
            routingType,
            storeStatus: 'ISSUE_FLAGGED',
            storeVerifiedQty: verifiedQty,
            poInvoiceMatch,
            qtyMismatchRemark,
            hasDamage,
            damageRemark,
            damagePhotoUrl,
            hasPoorPackaging,
            packagingRemark,
            packagingPhotoUrl,
            storeVerifiedByName,
            storeVerifiedContact,
            storeVerifiedAt: new Date(),
            storeVerifiedById: user.id,
            purchaseApprovalStatus: 'PENDING',
            overallStatus: 'ON_HOLD',
            iqcStatus: 'NOT_READY',
          },
        });
        await this.logGateAudit(tx, {
          gateEntryId: line.gateEntryId,
          gateEntryItemId: line.id,
          action: 'STORE_VERIFIED_ISSUE',
          fromStatus: line.overallStatus,
          toStatus: 'ON_HOLD',
          remarks: `Sent to Purchase Approval — ${issueReasons.join(' | ')} (Verified by ${storeVerifiedByName}, ${storeVerifiedContact})`,
          user,
        });
        await this.syncGateEntryHeader(tx, line.gateEntryId);
        return { line: updatedLine, routed: 'PURCHASE_APPROVAL' as const };
      }

      if (routingType === 'IQC') {
        const updatedLine = await tx.rmGateEntryItem.update({
          where: { id: line.id },
          data: {
            routingType,
            storeStatus: 'PASSED',
            storeVerifiedQty: verifiedQty,
            poInvoiceMatch: true,
            qtyMismatchRemark,
            hasDamage: false,
            damageRemark: null,
            damagePhotoUrl: null,
            hasPoorPackaging: false,
            packagingRemark: null,
            packagingPhotoUrl: null,
            storeVerifiedByName,
            storeVerifiedContact,
            storeVerifiedAt: new Date(),
            storeVerifiedById: user.id,
            purchaseApprovalStatus: 'NOT_REQUIRED',
            overallStatus: 'PASSED',
            iqcStatus: 'PENDING',
          },
        });
        await this.logGateAudit(tx, {
          gateEntryId: line.gateEntryId,
          gateEntryItemId: line.id,
          action: 'STORE_VERIFIED_PASS',
          fromStatus: line.overallStatus,
          toStatus: 'PASSED',
          remarks: `Verified OK (${verifiedQty} ${line.item.uom}) by ${storeVerifiedByName} (${storeVerifiedContact}). Auto-routed to IQC (${line.item.category?.code} - ${line.item.category?.name}).`,
          user,
        });
        await this.syncGateEntryHeader(tx, line.gateEntryId);
        return { line: updatedLine, routed: 'IQC' as const };
      }

      await this.postDirectStoreStock(
        tx,
        line.gateEntry,
        line,
        line.item,
        verifiedQty,
        user,
        false,
        `Direct Store receipt verified by ${storeVerifiedByName} (${storeVerifiedContact})`,
      );
      const updatedLine = await tx.rmGateEntryItem.update({
        where: { id: line.id },
        data: {
          routingType,
          storeStatus: 'PASSED',
          storeVerifiedQty: verifiedQty,
          poInvoiceMatch: true,
          qtyMismatchRemark,
          hasDamage: false,
          damageRemark: null,
          damagePhotoUrl: null,
          hasPoorPackaging: false,
          packagingRemark: null,
          packagingPhotoUrl: null,
          storeVerifiedByName,
          storeVerifiedContact,
          storeVerifiedAt: new Date(),
          storeVerifiedById: user.id,
          purchaseApprovalStatus: 'NOT_REQUIRED',
          overallStatus: 'PASSED',
          iqcStatus: 'SKIPPED_DIRECT_STORE',
          directStockPosted: true,
          finalApprovedAt: new Date(),
          storeStockPostedAt: new Date(),
        },
      });
      await this.logGateAudit(tx, {
        gateEntryId: line.gateEntryId,
        gateEntryItemId: line.id,
        action: 'DIRECT_STORE_POSTED',
        fromStatus: line.overallStatus,
        toStatus: 'PASSED',
        remarks: `Verified OK (${verifiedQty} ${line.item.uom}) by ${storeVerifiedByName}. Category ${line.item.category?.code} skipped IQC and posted directly to Live Inventory.`,
        user,
      });
      await this.syncGateEntryHeader(tx, line.gateEntryId);
      return { line: updatedLine, routed: 'DIRECT_STORE' as const };
    });

    if (result.routed === 'PURCHASE_APPROVAL') {
      await this.notifyRoles(
        ['SUPER_ADMIN', 'PURCHASE_OFFICER'],
        NotificationType.PURCHASE_ALERT,
        `Purchase Approval Needed: ${line.gateEntry.entryNo}`,
        `${line.item.itemCode} — ${issueReasons.join('; ')}. Action: Hold / Reject / Pass Under Deviation.`,
        'RM_GATE_ENTRY',
        line.gateEntryId,
      );
    } else if (result.routed === 'IQC') {
      await this.notifyRoles(
        ['SUPER_ADMIN', 'IQC_INSPECTOR'],
        NotificationType.IQC_ALERT,
        `IQC Pending: ${line.gateEntry.entryNo}`,
        `${verifiedQty} ${line.item.uom} of ${line.item.itemName} (${line.item.category?.code}) auto-routed to IQC.`,
        'RM_GATE_ENTRY',
        line.gateEntryId,
      );
    }

    return this.getGateEntryDetail(line.gateEntryId);
  }

  async verifyStoreReceipt(id: string, body: any, user: any) {
    if (body.gateEntryItemId) {
      return this.verifyStoreReceiptItem(body.gateEntryItemId, body, user);
    }
    const firstItem = await this.prisma.rmGateEntryItem.findFirst({
      where: { gateEntryId: id },
      orderBy: { lineNo: 'asc' },
    });
    if (!firstItem) throw new NotFoundException('No material lines found on this Gate Entry.');
    return this.verifyStoreReceiptItem(firstItem.id, body, user);
  }

  async submitPurchaseApproval(itemId: string, body: any, user: any) {
    if (!canPurchaseApprove(user)) {
      throw new ForbiddenException('Only Purchase Team (PURCHASE_OFFICER) or Super Admin can approve Hold / Rejection / Deviation.');
    }
    const decision = String(body.decision || '').trim().toUpperCase();
    if (!['HOLD', 'REJECTED', 'PASS_UNDER_DEVIATION'].includes(decision)) {
      throw new BadRequestException('decision must be HOLD, REJECTED, or PASS_UNDER_DEVIATION.');
    }
    const remarks = String(body.remarks || '').trim();
    if (!remarks) {
      throw new BadRequestException('Remark is mandatory for Hold, Rejection Approved, or Pass Under Deviation decisions.');
    }

    const line = await this.prisma.rmGateEntryItem.findUnique({
      where: { id: itemId },
      include: { gateEntry: { include: { supplier: true } }, item: { include: { category: true } } },
    });
    if (!line) throw new NotFoundException('Gate Entry material line not found.');
    if (!['PENDING', 'HOLD'].includes(line.purchaseApprovalStatus)) {
      throw new BadRequestException(`Material is in purchase status "${line.purchaseApprovalStatus}" and cannot be approved again.`);
    }
    if (line.directStockPosted) {
      throw new BadRequestException('Stock has already been posted for this line item.');
    }

    const qty = round2(line.storeVerifiedQty || line.receivedQty);
    const routingType = resolveRoutingType(line.item.category?.code, line.item.iqcRequired);

    const outcome = await this.prisma.$transaction(async (tx) => {
      // Atomic claim inside transaction prevents concurrent double Purchase decisions / double stock posting
      const claimed = await tx.rmGateEntryItem.updateMany({
        where: {
          id: line.id,
          directStockPosted: false,
          purchaseApprovalStatus: { in: ['PENDING', 'HOLD'] },
        },
        data: { updatedAt: new Date() },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('This Gate Entry material line has already been decided or posted by another request.');
      }
      if (decision === 'HOLD') {
        await this.postPurchaseHoldOrRejectBatch(tx, line.gateEntry, line, line.item, qty, 'HOLD', user, remarks);
        await tx.rmGateEntryItem.update({
          where: { id: line.id },
          data: {
            purchaseApprovalStatus: 'HOLD',
            purchaseRemark: remarks,
            purchaseApprovedAt: new Date(),
            purchaseApprovedById: user.id,
            overallStatus: 'ON_HOLD',
            iqcStatus: 'NOT_READY',
          },
        });
        await this.logGateAudit(tx, {
          gateEntryId: line.gateEntryId,
          gateEntryItemId: line.id,
          action: 'PURCHASE_HOLD',
          fromStatus: line.overallStatus,
          toStatus: 'ON_HOLD',
          remarks: `Purchase Team placed on HOLD (${qty} ${line.item.uom} moved to Hold Stock). Remark: ${remarks}`,
          user,
        });
        await this.syncGateEntryHeader(tx, line.gateEntryId);
        return 'HOLD' as const;
      }

      if (decision === 'REJECTED') {
        await this.postPurchaseHoldOrRejectBatch(tx, line.gateEntry, line, line.item, qty, 'REJECTED', user, remarks);
        await tx.rmGateEntryItem.update({
          where: { id: line.id },
          data: {
            purchaseApprovalStatus: 'REJECTED',
            purchaseRemark: remarks,
            purchaseApprovedAt: new Date(),
            purchaseApprovedById: user.id,
            overallStatus: 'REJECTED',
            iqcStatus: 'NOT_READY',
          },
        });
        await this.logGateAudit(tx, {
          gateEntryId: line.gateEntryId,
          gateEntryItemId: line.id,
          action: 'PURCHASE_REJECTED',
          fromStatus: line.overallStatus,
          toStatus: 'REJECTED',
          remarks: `Purchase Team APPROVED REJECTION (${qty} ${line.item.uom} moved to Rejected Stock). Remark: ${remarks}`,
          user,
        });
        await this.syncGateEntryHeader(tx, line.gateEntryId);
        return 'REJECTED' as const;
      }

      if (line.purchaseApprovalStatus === 'HOLD') {
        await this.releasePurchaseHoldForDeviation(tx, line.gateEntry, line, user, remarks);
      }

      if (routingType === 'IQC') {
        await tx.rmGateEntryItem.update({
          where: { id: line.id },
          data: {
            routingType,
            purchaseApprovalStatus: 'PASS_UNDER_DEVIATION',
            purchaseRemark: remarks,
            purchaseApprovedAt: new Date(),
            purchaseApprovedById: user.id,
            overallStatus: 'PASS_UNDER_DEVIATION',
            iqcStatus: 'PENDING',
          },
        });
        await this.logGateAudit(tx, {
          gateEntryId: line.gateEntryId,
          gateEntryItemId: line.id,
          action: 'PURCHASE_PASS_UNDER_DEVIATION',
          fromStatus: line.overallStatus,
          toStatus: 'PASS_UNDER_DEVIATION',
          remarks: `Approved under deviation → routed to IQC (${line.item.category?.code}). Remark: ${remarks}`,
          user,
        });
        await this.syncGateEntryHeader(tx, line.gateEntryId);
        return 'DEVIATION_IQC' as const;
      }

      await this.postDirectStoreStock(tx, line.gateEntry, line, line.item, qty, user, true, remarks);
      await tx.rmGateEntryItem.update({
        where: { id: line.id },
        data: {
          routingType,
          purchaseApprovalStatus: 'PASS_UNDER_DEVIATION',
          purchaseRemark: remarks,
          purchaseApprovedAt: new Date(),
          purchaseApprovedById: user.id,
          overallStatus: 'PASS_UNDER_DEVIATION',
          iqcStatus: 'SKIPPED_DIRECT_STORE',
          directStockPosted: true,
          finalApprovedAt: new Date(),
          storeStockPostedAt: new Date(),
        },
      });
      await this.logGateAudit(tx, {
        gateEntryId: line.gateEntryId,
        gateEntryItemId: line.id,
        action: 'PURCHASE_PASS_UNDER_DEVIATION',
        fromStatus: line.overallStatus,
        toStatus: 'PASS_UNDER_DEVIATION',
        remarks: `Approved under deviation → posted directly to Live Inventory (${line.item.category?.code}, IQC skipped). Remark: ${remarks}`,
        user,
      });
      await this.syncGateEntryHeader(tx, line.gateEntryId);
      return 'DEVIATION_DIRECT' as const;
    });

    if (outcome === 'DEVIATION_IQC') {
      await this.notifyRoles(
        ['SUPER_ADMIN', 'IQC_INSPECTOR'],
        NotificationType.IQC_ALERT,
        `IQC Pending (Deviation): ${line.gateEntry.entryNo}`,
        `${line.item.itemName} passed under deviation by Purchase Team. Ready for mandatory IQC.`,
        'RM_GATE_ENTRY',
        line.gateEntryId,
      );
    }

    return this.getGateEntryDetail(line.gateEntryId);
  }

  async deleteGateEntry(id: string, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can delete Gate Entries.');
    }
    return this.prisma.$transaction(async (tx) => {
      const entry = await tx.rmGateEntry.findUnique({
        where: { id },
        include: {
          items: { select: { id: true, itemId: true, receivedQty: true, directStockPosted: true, purchaseApprovalStatus: true } },
          batches: true,
          _count: { select: { batches: true, iqcLogs: true } },
        },
      });
      if (!entry) throw new NotFoundException('Gate Entry not found');

      const batchIds = entry.batches.map((b) => b.id);
      const lineIds = entry.items.map((i) => i.id);

      // Guard downstream records referencing this Gate Entry's batches or lines
      const [issueCount, returnCount, scrapCount, extCount, iprCount] = await Promise.all([
        batchIds.length ? tx.rmMaterialIssue.count({ where: { batchId: { in: batchIds } } }) : Promise.resolve(0),
        batchIds.length ? tx.rmMaterialReturn.count({ where: { batchId: { in: batchIds } } }) : Promise.resolve(0),
        batchIds.length ? tx.rmScrapRecord.count({ where: { batchId: { in: batchIds } } }) : Promise.resolve(0),
        batchIds.length ? tx.rmExpiryExtensionRequest.count({ where: { batchId: { in: batchIds } } }) : Promise.resolve(0),
        batchIds.length || lineIds.length
          ? tx.rmInProcessRejection.count({
              where: {
                OR: [
                  ...(batchIds.length ? [{ batchId: { in: batchIds } }] : []),
                  ...(lineIds.length ? [{ gateEntryItemId: { in: lineIds } }] : []),
                ],
              },
            })
          : Promise.resolve(0),
      ]);

      const blockers: string[] = [];
      if (issueCount > 0) blockers.push(`${issueCount} Material Issue(s)`);
      if (returnCount > 0) blockers.push(`${returnCount} Material Return(s)`);
      if (scrapCount > 0) blockers.push(`${scrapCount} Scrap Record(s)`);
      if (extCount > 0) blockers.push(`${extCount} Expiry Extension(s)`);
      if (iprCount > 0) blockers.push(`${iprCount} In-Process Rejection(s)`);
      if (blockers.length > 0) {
        throw new BadRequestException(
          `Cannot delete Gate Entry ${entry.entryNo} because its batch is linked to: ${blockers.join(', ')}. Delete those linked records first.`,
        );
      }

      // Safely reverse stock bucket quantities for every batch created by this Gate Entry
      if (entry.batches.length > 0) {
        for (const batch of entry.batches) {
          if ((batch.scrapQty || 0) > 0) {
            throw new BadRequestException(
              `Cannot delete Gate Entry ${entry.entryNo}: batch ${batch.batchNo} has ${batch.scrapQty} qty already moved to Scrap.`,
            );
          }
          const bucket = await tx.rmStockBucket.findUnique({ where: { itemId: batch.itemId } });
          if (bucket) {
            const avail = Number(batch.availableQty || 0);
            const hold = Number(batch.holdQty || 0);
            const rej = Number(batch.rejectedQty || 0);
            const exp = Number(batch.expiredQty || 0);
            if (
              bucket.liveQty + 0.0001 < avail ||
              bucket.holdQty + 0.0001 < hold ||
              bucket.rejectedQty + 0.0001 < rej ||
              bucket.expiredQty + 0.0001 < exp
            ) {
              throw new BadRequestException(
                `Cannot delete Gate Entry ${entry.entryNo}: stock for batch ${batch.batchNo} has already been adjusted or consumed below batch qty. Revert corrections first.`,
              );
            }
            await tx.rmStockBucket.update({
              where: { id: bucket.id },
              data: {
                liveQty: round2(Math.max(0, bucket.liveQty - avail)),
                holdQty: round2(Math.max(0, bucket.holdQty - hold)),
                rejectedQty: round2(Math.max(0, bucket.rejectedQty - rej)),
                expiredQty: round2(Math.max(0, bucket.expiredQty - exp)),
              },
            });
          }
        }

        // Remove linked stock transactions, IQC logs, and batches cleanly
        await tx.rmStockTransaction.deleteMany({
          where: {
            OR: [
              { batchId: { in: batchIds } },
              { sourceRef: entry.entryNo },
            ],
          },
        });
        await tx.rmIqcLog.deleteMany({ where: { gateEntryId: entry.id } });
        await tx.rmBatch.deleteMany({ where: { id: { in: batchIds } } });
      } else if (entry._count.iqcLogs > 0) {
        await tx.rmStockTransaction.deleteMany({ where: { sourceRef: entry.entryNo } });
        await tx.rmIqcLog.deleteMany({ where: { gateEntryId: entry.id } });
      }

      // Revert PO / PI linked Purchase Request receivedQty & status atomically
      if (entry.purchaseRequestId) {
        const pr = await tx.rmPurchaseRequest.findUnique({ where: { id: entry.purchaseRequestId } });
        if (pr) {
          const revertQty = round2(
            entry.items
              .filter((li) => !pr.itemId || li.itemId === pr.itemId)
              .reduce((s, li) => s + Number(li.receivedQty || 0), 0),
          );
          const nextReceived = round2(Math.max(0, Number(pr.receivedQty || 0) - revertQty));
          const fallbackOpenStatus = pr.poNo ? 'PO_GENERATED' : pr.piNo ? 'PI_RECEIVED' : 'UNDER_PROCESS';
          const nextStatus = nextReceived > 0 ? 'PARTIALLY_RECEIVED' : fallbackOpenStatus;
          await tx.rmPurchaseRequest.update({
            where: { id: pr.id },
            data: {
              receivedQty: nextReceived,
              status: nextStatus,
              completedAt: null,
            },
          });
        }
      }

      await tx.rmGateEntry.delete({ where: { id } });
      return {
        success: true,
        message: `Gate Entry ${entry.entryNo} deleted${entry.batches.length ? ' and batch stock reversed' : ''}${entry.purchaseRequestId ? ' + PO/PI qty restored' : ''}.`,
      };
    });
  }

  // ── IQC Inspection (Step 3 — Mandatory for RFMS1 & RFMS3 only) ───────────
  async listIqcQueue(params: { status?: string; date?: string; month?: string; year?: string; itemId?: string; categoryId?: string }) {
    const where: any = { routingType: 'IQC' };
    if (params.status && params.status !== 'ALL') {
      where.iqcStatus = params.status.toUpperCase();
    } else if (!params.status) {
      where.iqcStatus = { in: ['PENDING', 'HOLD', 'APPROVED', 'REJECTED'] };
    }
    if (params.itemId) where.itemId = params.itemId;
    if (params.categoryId) where.item = { categoryId: params.categoryId };
    const dt = buildDateFilter(params);
    if (dt) where.createdAt = dt;

    const lines = await this.prisma.rmGateEntryItem.findMany({
      where,
      orderBy: [{ iqcStatus: 'asc' }, { updatedAt: 'desc' }],
      include: {
        gateEntry: { include: { supplier: true, securityBy: { select: { name: true } } } },
        item: { include: { category: true } },
        storeVerifiedBy: { select: { name: true } },
        purchaseApprovedBy: { select: { name: true } },
        iqcInspectedBy: { select: { name: true } },
        iqcLogs: { orderBy: { createdAt: 'desc' }, include: { inspectedBy: { select: { name: true } } } },
        iqcAuditLogs: { orderBy: { createdAt: 'desc' } },
      },
    });

    return lines.map((li) => ({
      id: li.id,
      gateEntryId: li.gateEntryId,
      gateEntryItemId: li.id,
      entryNo: li.gateEntry.entryNo,
      lineNo: li.lineNo,
      invoiceNo: li.gateEntry.invoiceNo,
      invoiceUrl: li.gateEntry.invoiceUrl,
      supplier: li.gateEntry.supplier,
      securityBy: li.gateEntry.securityBy,
      securityCompletedAt: li.gateEntry.securityCompletedAt,
      itemId: li.itemId,
      item: li.item,
      batchNo: li.batchNo,
      receivedQty: li.receivedQty,
      storeVerifiedQty: li.storeVerifiedQty,
      storeVerifiedAt: li.storeVerifiedAt,
      storeVerifiedBy: li.storeVerifiedBy,
      purchaseApprovedAt: li.purchaseApprovedAt,
      routingType: li.routingType,
      overallStatus: li.overallStatus,
      purchaseApprovalStatus: li.purchaseApprovalStatus,
      purchaseRemark: li.purchaseRemark,
      iqcStatus: li.iqcStatus,
      iqcApprovedQty: li.iqcApprovedQty,
      iqcRejectedQty: li.iqcRejectedQty,
      iqcHoldQty: li.iqcHoldQty,
      iqcRemarks: li.iqcRemarks,
      iqcReportUrl: li.iqcReportUrl,
      mtcReportUrl: li.mtcReportUrl,
      qcPerformedByName: li.qcPerformedByName,
      qcPerformedContact: li.qcPerformedContact,
      isLocked: li.isLocked,
      inProcessRejectedQty: li.inProcessRejectedQty,
      finalApprovedAt: li.finalApprovedAt,
      storeStockPostedAt: li.storeStockPostedAt,
      waitingDuration: li.iqcStatus === 'PENDING' ? calcPendingDuration(li.purchaseApprovedAt || li.storeVerifiedAt || li.createdAt) : null,
      iqcInspectedAt: li.iqcInspectedAt,
      iqcInspectedBy: li.iqcInspectedBy,
      iqcLogs: li.iqcLogs,
      iqcAuditLogs: li.iqcAuditLogs,
      photoUrls: this.safeParseStringArray(li.photoUrlsJson),
      createdAt: li.createdAt,
      updatedAt: li.updatedAt,
    }));
  }

  async submitIqcInspection(gateEntryOrItemId: string, body: any, user: any) {
    if (!canEditIqc(user)) {
      throw new ForbiddenException('Only IQC Person (IQC_INSPECTOR) or Super Admin can submit IQC inspections.');
    }

    let line = await this.prisma.rmGateEntryItem.findUnique({
      where: { id: gateEntryOrItemId },
      include: { gateEntry: true, item: { include: { category: true } } },
    });
    if (!line) {
      line = await this.prisma.rmGateEntryItem.findFirst({
        where: { gateEntryId: gateEntryOrItemId },
        orderBy: { lineNo: 'asc' },
        include: { gateEntry: true, item: { include: { category: true } } },
      });
    }
    if (!line) throw new NotFoundException('Gate Entry / material line not found.');
    if (line.routingType !== 'IQC') {
      throw new BadRequestException('This category is configured for Direct Store routing and does not require IQC.');
    }
    if (line.isLocked) {
      throw new ForbiddenException('This IQC inspection record is locked after submission. Only Admin can edit or delete it.');
    }
    if (line.iqcStatus !== 'PENDING') {
      throw new BadRequestException(`Material is in IQC status "${line.iqcStatus}" and is not awaiting initial IQC.`);
    }

    const qcPerformedByName = String(body.qcPerformedByName || '').trim();
    const qcPerformedContact = String(body.qcPerformedContact || '').trim();
    if (!qcPerformedByName || !qcPerformedContact) {
      throw new BadRequestException('QC Performed By (Name) and Contact Number are mandatory for IQC submission.');
    }

    const totalQty = round2(line.storeVerifiedQty || line.receivedQty);
    const status = String(body.status || '').toUpperCase();
    if (!['APPROVED', 'REJECTED', 'HOLD'].includes(status)) {
      throw new BadRequestException('IQC status must be APPROVED, REJECTED, or HOLD.');
    }

    let approvedQty = 0;
    let rejectedQty = 0;
    let holdQty = 0;
    if (status === 'APPROVED') {
      approvedQty = body.approvedQty !== undefined ? round2(num(body.approvedQty)) : totalQty;
      rejectedQty = body.rejectedQty !== undefined ? round2(num(body.rejectedQty)) : round2(totalQty - approvedQty);
      holdQty = body.holdQty !== undefined ? round2(num(body.holdQty)) : 0;
    } else if (status === 'REJECTED') {
      rejectedQty = totalQty;
    } else {
      holdQty = totalQty;
    }

    if (approvedQty < 0 || rejectedQty < 0 || holdQty < 0) {
      throw new BadRequestException('IQC Approved, Rejected, and Hold quantities cannot be negative.');
    }
    if (Math.abs(approvedQty + rejectedQty + holdQty - totalQty) > 0.01) {
      throw new BadRequestException(`Approved (${approvedQty}) + Rejected (${rejectedQty}) + Hold (${holdQty}) must equal verified quantity (${totalQty}).`);
    }

    const reportSaved = saveBase64Upload(body.reportFile, 'iqc', body.reportFileName);
    const mtcSaved = body.mtcReportFile ? saveBase64Upload(body.mtcReportFile, 'mtc', body.mtcReportFileName) : null;
    const unitCost = (line.unitPrice || 0) > 0 ? line.unitPrice! : line.item.unitPrice || 0;
    const isDeviation = line.purchaseApprovalStatus === 'PASS_UNDER_DEVIATION';

    return this.prisma.$transaction(async (tx) => {
      // Atomic claim inside transaction prevents concurrent double IQC inspection / double stock posting
      const claimed = await tx.rmGateEntryItem.updateMany({
        where: { id: line!.id, iqcStatus: 'PENDING' },
        data: { updatedAt: new Date() },
      });
      if (claimed.count !== 1) {
        throw new ConflictException('This material has already been inspected by another request.');
      }
      const bucket = await this.ensureBucket(tx, line!.itemId, unitCost);
      const batchNo = line!.batchNo || `${line!.gateEntry.entryNo}-L${line!.lineNo}`;
      const daysLeft = calcDaysRemaining(line!.expiryDate);
      const isAlreadyExpired = daysLeft !== null && daysLeft < 0;

      const batch = await tx.rmBatch.create({
        data: {
          itemId: line!.itemId,
          batchNo,
          mfgDate: line!.mfgDate,
          expiryDate: line!.expiryDate,
          shelfLifeDays: line!.item.shelfLifeDays,
          receivedQty: totalQty,
          availableQty: isAlreadyExpired ? 0 : approvedQty,
          expiredQty: isAlreadyExpired ? approvedQty : 0,
          rejectedQty,
          holdQty,
          unitCost,
          status:
            approvedQty > 0
              ? isAlreadyExpired
                ? 'EXPIRED'
                : 'LIVE'
              : holdQty > 0
                ? 'HOLD'
                : 'REJECTED',
          gateEntryId: line!.gateEntryId,
          gateEntryItemId: line!.id,
        },
      });

      let newLive = bucket.liveQty;
      let newExpired = bucket.expiredQty;
      let newAvgCost = bucket.avgUnitCost || line!.item.unitPrice || 0;

      if (approvedQty > 0) {
        if (isAlreadyExpired) {
          newExpired = round2(newExpired + approvedQty);
        } else {
          const oldVal = bucket.liveQty * (bucket.avgUnitCost || line!.item.unitPrice || 0);
          const inVal = approvedQty * unitCost;
          newLive = round2(bucket.liveQty + approvedQty);
          newAvgCost = newLive > 0 ? round2((oldVal + inVal) / newLive) : unitCost;
        }
        await tx.rmStockTransaction.create({
          data: {
            itemId: line!.itemId,
            batchId: batch.id,
            txType: isAlreadyExpired ? 'EXPIRY_MOVE' : 'INWARD_IQC_OK',
            bucket: isAlreadyExpired ? 'EXPIRED' : 'LIVE',
            direction: 'IN',
            qty: approvedQty,
            unitCost,
            totalValue: round2(approvedQty * unitCost),
            balanceAfter: isAlreadyExpired ? newExpired : newLive,
            sourceType: 'IQC',
            sourceRef: line!.gateEntry.entryNo,
            remarks: `${isDeviation ? '[DEVIATION] ' : ''}${body.remarks?.trim() || `IQC Approved (${line!.gateEntry.entryNo})`}`,
            createdById: user.id,
          },
        });
      }

      const newRejected = round2(bucket.rejectedQty + rejectedQty);
      if (rejectedQty > 0) {
        await tx.rmStockTransaction.create({
          data: {
            itemId: line!.itemId,
            batchId: batch.id,
            txType: 'INWARD_IQC_REJECTED',
            bucket: 'REJECTED',
            direction: 'IN',
            qty: rejectedQty,
            unitCost,
            totalValue: round2(rejectedQty * unitCost),
            balanceAfter: newRejected,
            sourceType: 'IQC',
            sourceRef: line!.gateEntry.entryNo,
            remarks: `${isDeviation ? '[DEVIATION] ' : ''}${body.remarks?.trim() || `IQC Rejected (${line!.gateEntry.entryNo})`}`,
            createdById: user.id,
          },
        });
      }

      const newHold = round2(bucket.holdQty + holdQty);
      if (holdQty > 0) {
        await tx.rmStockTransaction.create({
          data: {
            itemId: line!.itemId,
            batchId: batch.id,
            txType: 'INWARD_IQC_HOLD',
            bucket: 'HOLD',
            direction: 'IN',
            qty: holdQty,
            unitCost,
            totalValue: round2(holdQty * unitCost),
            balanceAfter: newHold,
            sourceType: 'IQC',
            sourceRef: line!.gateEntry.entryNo,
            remarks: `${isDeviation ? '[DEVIATION] ' : ''}${body.remarks?.trim() || `IQC Hold (${line!.gateEntry.entryNo})`}`,
            createdById: user.id,
          },
        });
      }

      await tx.rmStockBucket.update({
        where: { id: bucket.id },
        data: { liveQty: newLive, expiredQty: newExpired, rejectedQty: newRejected, holdQty: newHold, avgUnitCost: newAvgCost },
      });

      if (newAvgCost > 0) {
        await tx.rmItem.update({ where: { id: line!.itemId }, data: { unitPrice: newAvgCost } });
      }

      await tx.rmIqcLog.create({
        data: {
          gateEntryId: line!.gateEntryId,
          gateEntryItemId: line!.id,
          itemId: line!.itemId,
          status,
          inspectedQty: totalQty,
          approvedQty,
          rejectedQty,
          holdQty,
          remarks: body.remarks?.trim() || null,
          reportUrl: reportSaved?.url || null,
          inspectedById: user.id,
        },
      });

      const nextOverall =
        status === 'REJECTED'
          ? 'REJECTED'
          : status === 'HOLD'
            ? 'ON_HOLD'
            : isDeviation
              ? 'PASS_UNDER_DEVIATION'
              : 'PASSED';

      const nowTs = new Date();
      const updatedLine = await tx.rmGateEntryItem.update({
        where: { id: line!.id },
        data: {
          overallStatus: nextOverall,
          iqcStatus: status,
          iqcApprovedQty: approvedQty,
          iqcRejectedQty: rejectedQty,
          iqcHoldQty: holdQty,
          iqcRemarks: body.remarks?.trim() || null,
          iqcReportUrl: reportSaved?.url || null,
          mtcReportUrl: mtcSaved?.url || null,
          qcPerformedByName,
          qcPerformedContact,
          isLocked: true,
          iqcInspectedAt: nowTs,
          iqcInspectedById: user.id,
          finalApprovedAt: nowTs,
          storeStockPostedAt: approvedQty > 0 ? nowTs : null,
        },
        include: { item: true },
      });

      await this.logGateAudit(tx, {
        gateEntryId: line!.gateEntryId,
        gateEntryItemId: line!.id,
        action: `IQC_${status}`,
        fromStatus: line!.overallStatus,
        toStatus: nextOverall,
        remarks: `IQC ${status} — OK: ${approvedQty}, Rejected: ${rejectedQty}, Hold: ${holdQty}. ${body.remarks?.trim() || ''}`.trim(),
        user,
      });

      await this.syncGateEntryHeader(tx, line!.gateEntryId);
      return updatedLine;
    });
  }

  async releaseHoldBatch(batchId: string, body: any, user: any) {
    if (!canEditIqc(user)) {
      throw new ForbiddenException('Only IQC Person (IQC_INSPECTOR) or Super Admin can release Hold stock.');
    }
    const decision = String(body.decision || '').toUpperCase(); // LIVE | REJECTED
    if (!['LIVE', 'REJECTED'].includes(decision)) {
      throw new BadRequestException('decision must be LIVE or REJECTED.');
    }
    return this.prisma.$transaction(async (tx) => {
      const batch = await tx.rmBatch.findUnique({
        where: { id: batchId },
        include: { item: true, gateEntryItem: true },
      });
      if (!batch || batch.holdQty <= 0) throw new BadRequestException('No Hold quantity available on this batch.');

      // Prevent IQC/Inventory release from bypassing Purchase Team approval on Purchase-held batches
      if (batch.gateEntryItem && batch.gateEntryItem.purchaseApprovalStatus === 'HOLD') {
        throw new BadRequestException(
          'This batch is on Purchase Team HOLD. Update its decision (Rejection Approved / Pass Under Deviation) from Gate Entry → Update Hold.',
        );
      }

      const requestedQty =
        body.qty !== undefined && body.qty !== null && body.qty !== '' ? round2(num(body.qty)) : batch.holdQty;
      if (requestedQty <= 0) {
        throw new BadRequestException('Release quantity must be greater than zero.');
      }
      const qty = round2(Math.min(requestedQty, batch.holdQty));
      const bucket = await this.ensureBucket(tx, batch.itemId, batch.unitCost);
      const nextHold = round2(Math.max(0, batch.holdQty - qty));

      const daysLeft = calcDaysRemaining(batch.expiryDate);
      const releaseToExpired = decision === 'LIVE' && daysLeft !== null && daysLeft < 0;
      const targetBucket: 'LIVE' | 'EXPIRED' | 'REJECTED' = releaseToExpired ? 'EXPIRED' : (decision as 'LIVE' | 'REJECTED');

      if (releaseToExpired) {
        await tx.rmBatch.update({
          where: { id: batch.id },
          data: { holdQty: nextHold, expiredQty: round2(batch.expiredQty + qty), status: nextHold > 0 ? 'HOLD' : 'EXPIRED' },
        });
        await tx.rmStockBucket.update({
          where: { id: bucket.id },
          data: { holdQty: round2(Math.max(0, bucket.holdQty - qty)), expiredQty: round2(bucket.expiredQty + qty) },
        });
      } else if (decision === 'LIVE') {
        const nextAvail = round2(batch.availableQty + qty);
        await tx.rmBatch.update({
          where: { id: batch.id },
          data: { holdQty: nextHold, availableQty: nextAvail, status: 'LIVE' },
        });
        await tx.rmStockBucket.update({
          where: { id: bucket.id },
          data: { holdQty: round2(Math.max(0, bucket.holdQty - qty)), liveQty: round2(bucket.liveQty + qty) },
        });
      } else {
        await tx.rmBatch.update({
          where: { id: batch.id },
          data: { holdQty: nextHold, rejectedQty: round2(batch.rejectedQty + qty), status: nextHold > 0 ? 'HOLD' : 'REJECTED' },
        });
        await tx.rmStockBucket.update({
          where: { id: bucket.id },
          data: { holdQty: round2(Math.max(0, bucket.holdQty - qty)), rejectedQty: round2(bucket.rejectedQty + qty) },
        });
      }

      await tx.rmStockTransaction.create({
        data: {
          itemId: batch.itemId,
          batchId: batch.id,
          txType: releaseToExpired ? 'EXPIRY_MOVE' : 'HOLD_RELEASE',
          bucket: targetBucket,
          direction: 'IN',
          qty,
          unitCost: batch.unitCost,
          totalValue: round2(qty * batch.unitCost),
          balanceAfter:
            targetBucket === 'LIVE'
              ? round2(bucket.liveQty + qty)
              : targetBucket === 'EXPIRED'
                ? round2(bucket.expiredQty + qty)
                : round2(bucket.rejectedQty + qty),
          sourceType: 'IQC',
          sourceRef: batch.batchNo,
          remarks: releaseToExpired
            ? `[EXPIRED ON HOLD] ${body.remarks?.trim() || 'Hold released directly to EXPIRED bucket.'}`
            : body.remarks?.trim() || `Hold released to ${decision}.`,
          createdById: user.id,
        },
      });

      // Keep IQC rejection logs & Dashboard Rejected Material metric accurate when Hold is released to REJECTED
      if (decision === 'REJECTED' && batch.gateEntryId) {
        await tx.rmIqcLog.create({
          data: {
            gateEntryId: batch.gateEntryId,
            gateEntryItemId: batch.gateEntryItemId || null,
            itemId: batch.itemId,
            status: 'REJECTED',
            inspectedQty: qty,
            approvedQty: 0,
            rejectedQty: qty,
            holdQty: 0,
            remarks: body.remarks?.trim() || `IQC Hold released to REJECTED (${batch.batchNo})`,
            inspectedById: user.id,
          },
        });
      }

      if (batch.gateEntryItem && nextHold <= 0) {
        const isDev = batch.gateEntryItem.purchaseApprovalStatus === 'PASS_UNDER_DEVIATION';
        const nextOverall = decision === 'LIVE' ? (isDev ? 'PASS_UNDER_DEVIATION' : 'PASSED') : 'REJECTED';
        await tx.rmGateEntryItem.update({
          where: { id: batch.gateEntryItem.id },
          data: {
            overallStatus: nextOverall,
            iqcStatus: decision === 'LIVE' ? 'APPROVED' : 'REJECTED',
            iqcApprovedQty: decision === 'LIVE' ? round2(batch.gateEntryItem.iqcApprovedQty + qty) : batch.gateEntryItem.iqcApprovedQty,
            iqcRejectedQty: decision === 'REJECTED' ? round2(batch.gateEntryItem.iqcRejectedQty + qty) : batch.gateEntryItem.iqcRejectedQty,
            iqcHoldQty: 0,
          },
        });
        await this.logGateAudit(tx, {
          gateEntryId: batch.gateEntryItem.gateEntryId,
          gateEntryItemId: batch.gateEntryItem.id,
          action: decision === 'LIVE' ? 'IQC_APPROVED' : 'IQC_REJECTED',
          fromStatus: batch.gateEntryItem.overallStatus,
          toStatus: nextOverall,
          remarks: `IQC Hold released (${qty} ${batch.item.uom}) → ${decision}. ${body.remarks?.trim() || ''}`.trim(),
          user,
        });
        await this.syncGateEntryHeader(tx, batch.gateEntryItem.gateEntryId);
      }

      return { success: true, batchId, decision, qty };
    });
  }

  // ── Inventory & Ledger (4) ───────────────────────────────────────────────
  async getInventoryOverview(
    params: { search?: string; categoryId?: string; subCategory1?: string; subCategory2?: string; bucket?: string },
    userId?: string,
  ) {
    await this.syncExpiredBatches(userId);
    const where: any = { isActive: true };
    if (params.categoryId) where.categoryId = params.categoryId;
    if (params.subCategory1) where.subCategory1 = params.subCategory1;
    if (params.subCategory2) where.subCategory2 = params.subCategory2;
    if (params.search?.trim()) {
      const q = params.search.trim();
      where.OR = [
        { itemCode: { contains: q, mode: 'insensitive' } },
        { itemName: { contains: q, mode: 'insensitive' } },
      ];
    }
    const items = await this.prisma.rmItem.findMany({
      where,
      orderBy: { itemCode: 'asc' },
      include: {
        category: true,
        preferredSupplier: { select: { name: true, supplierCode: true } },
        stockBucket: true,
        batches: {
          where: { OR: [{ availableQty: { gt: 0 } }, { holdQty: { gt: 0 } }, { rejectedQty: { gt: 0 } }, { expiredQty: { gt: 0 } }] },
          orderBy: { expiryDate: 'asc' },
          include: { gateEntryItem: { select: { id: true, purchaseApprovalStatus: true } } },
        },
      },
    });
    const rows = items.map((item) => {
      const b = item.stockBucket;
      const liveQty = b?.liveQty || 0;
      const unitCost = (b?.avgUnitCost || 0) > 0 ? b!.avgUnitCost : item.unitPrice || 0;
      return {
        id: item.id,
        itemCode: item.itemCode,
        itemName: item.itemName,
        category: item.category,
        subCategory1: item.subCategory1,
        subCategory2: item.subCategory2,
        uom: item.uom,
        storageLocation: item.storageLocation,
        minStockLevel: item.minStockLevel,
        avgStockLevel: item.avgStockLevel,
        maxStockLevel: item.maxStockLevel,
        preferredSupplier: item.preferredSupplier,
        liveQty,
        holdQty: b?.holdQty || 0,
        rejectedQty: b?.rejectedQty || 0,
        expiredQty: b?.expiredQty || 0,
        scrapQty: b?.scrapQty || 0,
        avgUnitCost: round2(unitCost),
        stockValue: round2(liveQty * unitCost),
        batches: item.batches.map((bt) => ({ ...bt, daysRemaining: calcDaysRemaining(bt.expiryDate) })),
      };
    });

    if (params.bucket === 'HOLD') return rows.filter((r) => r.holdQty > 0);
    if (params.bucket === 'REJECTED') return rows.filter((r) => r.rejectedQty > 0);
    if (params.bucket === 'EXPIRED') return rows.filter((r) => r.expiredQty > 0);
    if (params.bucket === 'SCRAP') return rows.filter((r) => r.scrapQty > 0);
    return rows;
  }

  async getTransactions(params: { itemId?: string; bucket?: string; txType?: string; date?: string; month?: string; year?: string; dateFrom?: string; dateTo?: string }) {
    const where: any = {};
    if (params.itemId) where.itemId = params.itemId;
    if (params.bucket) where.bucket = params.bucket.toUpperCase();
    if (params.txType) where.txType = params.txType.toUpperCase();
    const dt = buildDateFilter(params);
    if (dt) where.createdAt = dt;

    return this.prisma.rmStockTransaction.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 300,
      include: {
        item: { select: { itemCode: true, itemName: true, uom: true, category: { select: { code: true, name: true } } } },
        batch: { select: { batchNo: true, expiryDate: true } },
        department: { select: { name: true } },
        jobCard: { select: { jobCardNo: true } },
        createdBy: { select: { name: true, email: true } },
      },
    });
  }

  async createStockCorrection(body: any, user: any) {
    if (!canIssueReturn(user)) {
      throw new ForbiddenException('Only Store Team (STORE_KEEPER / STORE_DISPATCH) or Super Admin can record stock corrections.');
    }
    const itemId = assertUuid(body?.itemId, 'Item');

    const bucketName = String(body?.bucket || 'LIVE').trim().toUpperCase();
    const bucketFieldMap: Record<string, string> = {
      LIVE: 'liveQty',
      HOLD: 'holdQty',
      REJECTED: 'rejectedQty',
      EXPIRED: 'expiredQty',
      SCRAP: 'scrapQty',
    };
    const batchFieldMap: Record<string, string> = {
      LIVE: 'availableQty',
      HOLD: 'holdQty',
      REJECTED: 'rejectedQty',
      EXPIRED: 'expiredQty',
      SCRAP: 'scrapQty',
    };
    const bucketField = bucketFieldMap[bucketName];
    if (!bucketField) {
      throw new BadRequestException('Invalid stock bucket. Use LIVE, HOLD, REJECTED, EXPIRED, or SCRAP.');
    }

    const mode = String(body?.mode || 'SET').trim().toUpperCase();
    if (!['SET', 'ADD', 'SUBTRACT'].includes(mode)) {
      throw new BadRequestException('Invalid correction mode. Use SET, ADD, or SUBTRACT.');
    }

    const rawQty = Number(body?.qty);
    if (!Number.isFinite(rawQty) || rawQty < 0 || (mode !== 'SET' && rawQty === 0)) {
      throw new BadRequestException(
        mode === 'SET'
          ? 'Actual physical quantity must be 0 or greater.'
          : 'Adjustment quantity must be greater than 0.',
      );
    }

    const reason = String(body?.reason || '').trim();
    if (!reason || reason.length < 3) {
      throw new BadRequestException('Correction reason is mandatory (explain why stock increased or decreased).');
    }

    const batchId = body?.batchId ? assertUuid(String(body.batchId).trim(), 'Batch') : null;

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.rmItem.findUnique({ where: { id: itemId } });
      if (!item) throw new NotFoundException('Material item not found.');

      const bucket = await this.ensureBucket(tx, itemId, item.unitPrice || 0);
      const oldBucketQty = round2(Number((bucket as any)[bucketField] || 0));

      let selectedBatch: any = null;
      let oldBatchQty = 0;
      if (batchId) {
        selectedBatch = await tx.rmBatch.findUnique({ where: { id: batchId } });
        if (!selectedBatch || selectedBatch.itemId !== itemId) {
          throw new BadRequestException('Selected batch does not belong to this material.');
        }
        oldBatchQty = round2(Number((selectedBatch as any)[batchFieldMap[bucketName]] || 0));
      }

      const referenceOld = selectedBatch ? oldBatchQty : oldBucketQty;
      let newRefQty = referenceOld;
      if (mode === 'SET') newRefQty = round2(rawQty);
      if (mode === 'ADD') newRefQty = round2(referenceOld + rawQty);
      if (mode === 'SUBTRACT') newRefQty = round2(referenceOld - rawQty);

      if (newRefQty < 0) {
        throw new BadRequestException(
          `Cannot reduce stock below 0 (current ${bucketName} qty: ${referenceOld} ${item.uom}).`,
        );
      }

      const delta = round2(newRefQty - referenceOld);
      if (delta === 0) {
        throw new BadRequestException('New quantity matches current stock — no correction needed.');
      }

      const newBucketQty = round2(oldBucketQty + delta);
      if (newBucketQty < 0) {
        throw new BadRequestException(
          `Bucket ${bucketName} balance cannot go below 0 (current bucket qty: ${oldBucketQty} ${item.uom}).`,
        );
      }

      const direction = delta > 0 ? 'IN' : 'OUT';
      const absDelta = round2(Math.abs(delta));
      const unitCost = (bucket.avgUnitCost || 0) > 0 ? bucket.avgUnitCost : item.unitPrice || 0;

      await tx.rmStockBucket.update({
        where: { itemId },
        data: { [bucketField]: newBucketQty },
      });

      if (selectedBatch) {
        const bField = batchFieldMap[bucketName];
        const statusUpdate: Record<string, any> = {};
        if (bucketName === 'LIVE') {
          const daysLeft = calcDaysRemaining(selectedBatch.expiryDate);
          const isExp = daysLeft !== null && daysLeft < 0;
          if (newRefQty <= 0 && selectedBatch.status === 'LIVE') {
            statusUpdate.status = 'DEPLETED';
          } else if (newRefQty > 0 && !isExp && selectedBatch.status === 'DEPLETED') {
            statusUpdate.status = 'LIVE';
          }
        }
        await tx.rmBatch.update({
          where: { id: selectedBatch.id },
          data: { [bField]: newRefQty, ...statusUpdate },
        });
      }

      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
      const corrRef = `CORR-${stamp}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      const sign = delta > 0 ? '+' : '';
      const batchNote = selectedBatch ? ` | Batch: ${selectedBatch.batchNo}` : '';

      const txRecord = await tx.rmStockTransaction.create({
        data: {
          itemId,
          batchId: selectedBatch?.id || null,
          txType: 'STOCK_CORRECTION',
          bucket: bucketName,
          direction,
          qty: absDelta,
          unitCost,
          totalValue: round2(absDelta * unitCost),
          balanceAfter: newBucketQty,
          sourceType: 'STOCK_CORRECTION',
          sourceRef: corrRef,
          remarks: `[${bucketName}: ${oldBucketQty} → ${newBucketQty} (${sign}${delta} ${item.uom})${batchNote}] ${reason}`,
          createdById: user.id,
        },
        include: {
          item: { select: { itemCode: true, itemName: true, uom: true } },
          batch: { select: { batchNo: true } },
          createdBy: { select: { name: true, email: true } },
        },
      });

      if (bucketName === 'LIVE' && delta < 0) {
        await this.checkAndTriggerMinStockPr(tx, itemId, user.id, newBucketQty);
      }

      return {
        message: `Stock corrected successfully (${oldBucketQty} → ${newBucketQty} ${item.uom}).`,
        oldQty: oldBucketQty,
        newQty: newBucketQty,
        delta,
        transaction: txRecord,
      };
    });
  }

  // ── Material Issue & Return (5) with HARD EXPIRY BLOCK (6) ───────────────
  async listIssues(params: {
    itemId?: string;
    categoryId?: string;
    subCategory1?: string;
    subCategory2?: string;
    departmentId?: string;
    jobCardId?: string;
    issueNo?: string;
    date?: string;
    dateFrom?: string;
    dateTo?: string;
    timeFrom?: string;
    timeTo?: string;
    month?: string;
    take?: number;
  }) {
    const where: any = {};
    if (params.itemId) where.itemId = params.itemId;
    if (params.departmentId) where.departmentId = params.departmentId;
    if (params.jobCardId) where.jobCardId = params.jobCardId;
    if (params.issueNo?.trim()) where.issueNo = { contains: params.issueNo.trim(), mode: 'insensitive' };
    if (params.categoryId || params.subCategory1 || params.subCategory2) {
      where.item = {
        ...(params.categoryId ? { categoryId: params.categoryId } : {}),
        ...(params.subCategory1 ? { subCategory1: params.subCategory1 } : {}),
        ...(params.subCategory2 ? { subCategory2: params.subCategory2 } : {}),
      };
    }
    const dt = buildDateFilter(params);
    if (dt) where.issuedAt = dt;

    const rows = await this.prisma.rmMaterialIssue.findMany({
      where,
      orderBy: { issuedAt: 'desc' },
      ...(params.take !== 0 ? { take: params.take ?? 200 } : {}),
      include: {
        item: { select: { id: true, itemCode: true, itemName: true, uom: true, subCategory1: true, subCategory2: true, category: { select: { code: true, name: true } } } },
        batch: { select: { batchNo: true, expiryDate: true } },
        department: { select: { name: true } },
        jobCard: { select: { jobCardNo: true, prodPnlAreaSqm: true, custPnlAreaSqm: true } },
        issuedBy: { select: { name: true } },
      },
    });

    if (params.timeFrom || params.timeTo) {
      const toMin = (hhmm?: string) => {
        if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
        const [h, m] = hhmm.split(':').map(Number);
        return h * 60 + m;
      };
      const f = toMin(params.timeFrom);
      const t = toMin(params.timeTo);
      return rows.filter((r) => {
        const d = new Date(r.issuedAt);
        // Convert to IST minutes for factory time-wise filter
        const istMin = ((d.getUTCHours() * 60 + d.getUTCMinutes()) + 330) % 1440;
        if (f !== null && istMin < f) return false;
        if (t !== null && istMin > t) return false;
        return true;
      });
    }
    return rows;
  }

  async createIssue(body: any, user: any) {
    if (!canIssueReturn(user)) {
      throw new ForbiddenException('Only Store Team (STORE_KEEPER / STORE_DISPATCH) or Super Admin can issue materials.');
    }
    await this.syncExpiredBatches(user.id);

    const qty = round2(num(body.issuedQty));
    if (qty <= 0) throw new BadRequestException('Issue quantity must be greater than zero.');

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.rmItem.findUnique({ where: { id: body.itemId } });
      if (!item) throw new NotFoundException('Item not found');

      const bucket = await this.ensureBucket(tx, item.id, item.unitPrice);
      if (bucket.liveQty < qty) {
        throw new BadRequestException(
          `Insufficient Live Stock for "${item.itemName}". Available: ${bucket.liveQty} ${item.uom}, Requested: ${qty} ${item.uom}. (Hold/Rejected/Expired stock cannot be issued.)`,
        );
      }

      let selectedBatch: any = null;
      const batchDeductions: Array<{ batch: any; deductQty: number }> = [];
      if (body.batchId) {
        selectedBatch = await tx.rmBatch.findUnique({ where: { id: body.batchId } });
        if (!selectedBatch || selectedBatch.itemId !== item.id) {
          throw new NotFoundException('Selected batch not found for this item.');
        }
        const days = calcDaysRemaining(selectedBatch.expiryDate);
        if (days !== null && days < 0) {
          throw new BadRequestException(
            `BLOCKED: Batch "${selectedBatch.batchNo}" expired on ${selectedBatch.expiryDate?.toISOString().slice(0, 10)}. Expired material issue is not allowed.`,
          );
        }
        if (selectedBatch.status !== 'LIVE' || selectedBatch.availableQty < qty) {
          throw new BadRequestException(`Batch "${selectedBatch.batchNo}" does not have sufficient Live stock (${selectedBatch.availableQty} ${item.uom}).`);
        }
        batchDeductions.push({ batch: selectedBatch, deductQty: qty });
      } else {
        // Multi-batch FEFO (First Expired, First Out) deduction across non-expired LIVE batches
        const liveBatches = await tx.rmBatch.findMany({
          where: { itemId: item.id, status: 'LIVE', availableQty: { gt: 0 } },
          orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }],
        });
        const nonExpiredBatches = liveBatches.filter((b) => {
          const d = calcDaysRemaining(b.expiryDate);
          return d === null || d >= 0;
        });
        let remaining = qty;
        for (const b of nonExpiredBatches) {
          if (remaining <= 0) break;
          const takeQty = round2(Math.min(remaining, b.availableQty));
          if (takeQty > 0) {
            batchDeductions.push({ batch: b, deductQty: takeQty });
            remaining = round2(remaining - takeQty);
          }
        }
        selectedBatch = batchDeductions[0]?.batch || null;
      }

      // Compute standardQty from Production JobCard SQM if linked
      let standardQty: number | null = null;
      if (body.jobCardId && item.standardConsumptionPerSqm && item.standardConsumptionPerSqm > 0) {
        const jc = await tx.jobCard.findUnique({ where: { id: body.jobCardId }, select: { prodPnlAreaSqm: true, custPnlAreaSqm: true } });
        const areaSqm = jc?.prodPnlAreaSqm || jc?.custPnlAreaSqm || 0;
        if (areaSqm > 0) {
          standardQty = round2(areaSqm * item.standardConsumptionPerSqm);
        }
      }

      const unitCost = (bucket.avgUnitCost || 0) > 0 ? bucket.avgUnitCost : item.unitPrice || 0;
      const issueNo = await this.nextSeqNumber('ISS', 'issue', tx);

      const issue = await tx.rmMaterialIssue.create({
        data: {
          issueNo,
          itemId: item.id,
          batchId: selectedBatch?.id || null,
          departmentId: body.departmentId || null,
          employeeName: (body.materialGivenTo ?? body.employeeName)?.trim() || null,
          materialGivenTo: (body.materialGivenTo ?? body.employeeName)?.trim() || null,
          processHodName: body.processHodName?.trim() || null,
          jobCardId: body.jobCardId || null,
          issuedQty: qty,
          returnedQty: 0,
          unitCost,
          standardQty,
          issuedById: user.id,
          remarks: body.remarks?.trim() || null,
        },
        include: { item: true, department: true, jobCard: { select: { jobCardNo: true } } },
      });

      for (const { batch, deductQty } of batchDeductions) {
        const rem = round2(Math.max(0, batch.availableQty - deductQty));
        await tx.rmBatch.update({
          where: { id: batch.id },
          data: { availableQty: rem, status: rem <= 0 ? 'DEPLETED' : 'LIVE' },
        });
      }

      const newLive = round2(Math.max(0, bucket.liveQty - qty));
      await tx.rmStockBucket.update({
        where: { id: bucket.id },
        data: { liveQty: newLive },
      });

      await tx.rmStockTransaction.create({
        data: {
          itemId: item.id,
          batchId: selectedBatch?.id || null,
          txType: 'ISSUE',
          bucket: 'LIVE',
          direction: 'OUT',
          qty,
          unitCost,
          totalValue: round2(qty * unitCost),
          balanceAfter: newLive,
          sourceType: 'ISSUE',
          sourceRef: issueNo,
          departmentId: body.departmentId || null,
          jobCardId: body.jobCardId || null,
          remarks: body.remarks?.trim() || `Issued to ${body.employeeName || 'Department'}`,
          createdById: user.id,
        },
      });

      await this.checkAndTriggerMinStockPr(tx, item.id, user.id, newLive);
      return issue;
    });
  }

  async listReturns(params: { itemId?: string; departmentId?: string; date?: string; month?: string }) {
    const where: any = {};
    if (params.itemId) where.itemId = params.itemId;
    if (params.departmentId) where.departmentId = params.departmentId;
    const dt = buildDateFilter(params);
    if (dt) where.returnedAt = dt;

    return this.prisma.rmMaterialReturn.findMany({
      where,
      orderBy: { returnedAt: 'desc' },
      take: 200,
      include: {
        item: { select: { itemCode: true, itemName: true, uom: true } },
        issue: { select: { issueNo: true, issuedQty: true, returnedQty: true } },
        department: { select: { name: true } },
        receivedBy: { select: { name: true } },
      },
    });
  }

  async createReturn(body: any, user: any) {
    if (!canIssueReturn(user)) {
      throw new ForbiddenException('Only Store Team (STORE_KEEPER / STORE_DISPATCH) or Super Admin can record returns.');
    }
    const returnQty = round2(num(body.returnQty));
    if (returnQty <= 0) throw new BadRequestException('Return quantity must be greater than zero.');

    return this.prisma.$transaction(async (tx) => {
      let issue: any = null;
      if (body.issueId) {
        issue = await tx.rmMaterialIssue.findUnique({ where: { id: body.issueId } });
        if (!issue) throw new NotFoundException('Referenced Material Issue not found.');
        const remainingReturnable = round2(issue.issuedQty - issue.returnedQty);
        if (returnQty > remainingReturnable) {
          throw new BadRequestException(`Return qty (${returnQty}) exceeds unreturned balance (${remainingReturnable}).`);
        }
      }

      const itemId = issue?.itemId || body.itemId;
      const item = await tx.rmItem.findUnique({ where: { id: itemId } });
      if (!item) throw new NotFoundException('Item not found');

      const returnNo = await this.nextSeqNumber('RET', 'return', tx);

      const ret = await tx.rmMaterialReturn.create({
        data: {
          returnNo,
          issueId: issue?.id || null,
          itemId: item.id,
          batchId: issue?.batchId || body.batchId || null,
          departmentId: issue?.departmentId || body.departmentId || null,
          returnedByName: body.returnedByName?.trim() || null,
          returnQty,
          reason: body.reason?.trim() || null,
          receivedById: user.id,
        },
        include: { item: true, department: true },
      });

      if (issue) {
        await tx.rmMaterialIssue.update({
          where: { id: issue.id },
          data: { returnedQty: round2(issue.returnedQty + returnQty) },
        });
      }

      let returnedToExpired = false;
      if (ret.batchId) {
        const batch = await tx.rmBatch.findUnique({ where: { id: ret.batchId } });
        if (batch) {
          const daysLeft = calcDaysRemaining(batch.expiryDate);
          if (daysLeft !== null && daysLeft < 0) {
            returnedToExpired = true;
            await tx.rmBatch.update({
              where: { id: batch.id },
              data: { expiredQty: round2(batch.expiredQty + returnQty), status: 'EXPIRED' },
            });
          } else {
            await tx.rmBatch.update({
              where: { id: batch.id },
              data: {
                availableQty: round2(batch.availableQty + returnQty),
                status: batch.holdQty > 0 ? 'HOLD' : 'LIVE',
              },
            });
          }
        }
      }

      const bucket = await this.ensureBucket(tx, item.id, item.unitPrice);
      const unitCost = (bucket.avgUnitCost || 0) > 0 ? bucket.avgUnitCost : item.unitPrice || 0;
      const newLive = returnedToExpired ? bucket.liveQty : round2(bucket.liveQty + returnQty);
      const newExpired = returnedToExpired ? round2(bucket.expiredQty + returnQty) : bucket.expiredQty;
      await tx.rmStockBucket.update({
        where: { id: bucket.id },
        data: { liveQty: newLive, expiredQty: newExpired },
      });

      await tx.rmStockTransaction.create({
        data: {
          itemId: item.id,
          batchId: ret.batchId,
          txType: returnedToExpired ? 'EXPIRY_MOVE' : 'RETURN',
          bucket: returnedToExpired ? 'EXPIRED' : 'LIVE',
          direction: 'IN',
          qty: returnQty,
          unitCost,
          totalValue: round2(returnQty * unitCost),
          balanceAfter: returnedToExpired ? newExpired : newLive,
          sourceType: 'RETURN',
          sourceRef: returnNo,
          departmentId: ret.departmentId,
          remarks: returnedToExpired
            ? `[EXPIRED BATCH RETURN] ${body.reason?.trim() || `Returned expired material (${returnNo})`}`
            : body.reason?.trim() || `Unused material returned (${returnNo})`,
          createdById: user.id,
        },
      });

      return ret;
    });
  }

  // ── Shelf Life Monitoring (6) ────────────────────────────────────────────
  async getShelfLifeOverview(params: { categoryId?: string }, userId?: string) {
    await this.syncExpiredBatches(userId);
    const batches = await this.prisma.rmBatch.findMany({
      where: {
        expiryDate: { not: null },
        ...(params.categoryId ? { item: { categoryId: params.categoryId } } : {}),
      },
      orderBy: { expiryDate: 'asc' },
      include: {
        item: { include: { category: true } },
        gateEntry: { select: { entryNo: true, supplier: { select: { name: true } } } },
      },
    });

    const nearExpiry: any[] = [];
    const expired: any[] = [];
    const healthy: any[] = [];

    for (const b of batches) {
      const daysRemaining = calcDaysRemaining(b.expiryDate);
      const row = {
        ...b,
        daysRemaining,
        totalShelfLifeDays:
          b.shelfLifeDays ||
          (b.mfgDate && b.expiryDate
            ? Math.max(0, Math.round((new Date(b.expiryDate).getTime() - new Date(b.mfgDate).getTime()) / (1000 * 60 * 60 * 24)))
            : b.item.shelfLifeDays),
      };
      if (daysRemaining !== null && daysRemaining < 0) {
        expired.push(row);
      } else if (daysRemaining !== null && daysRemaining <= (b.item.nearExpiryDays || 30) && b.availableQty > 0) {
        nearExpiry.push(row);
      } else if (b.availableQty > 0) {
        healthy.push(row);
      }
    }

    return { nearExpiry, expired, healthy };
  }

  // ── Scrap Material Management (7) ────────────────────────────────────────
  async listScraps(params: { status?: string; departmentId?: string; month?: string }) {
    const where: any = {};
    if (params.status && params.status !== 'ALL') where.status = params.status.toUpperCase();
    if (params.departmentId) where.departmentId = params.departmentId;
    const dt = buildDateFilter(params);
    if (dt) where.createdAt = dt;

    return this.prisma.rmScrapRecord.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        item: { select: { itemCode: true, itemName: true, uom: true, category: { select: { code: true, name: true } } } },
        batch: { select: { batchNo: true } },
        department: { select: { name: true } },
        requestedBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
      },
    });
  }

  async createScrap(body: any, user: any) {
    if (!canIssueReturn(user)) {
      throw new ForbiddenException('Only Store Team or Super Admin can create scrap entries.');
    }
    const qty = round2(num(body.qty));
    const sourceBucket = String(body.sourceBucket || 'LIVE').toUpperCase();
    if (!['LIVE', 'REJECTED', 'HOLD', 'EXPIRED'].includes(sourceBucket)) {
      throw new BadRequestException('sourceBucket must be LIVE, REJECTED, HOLD, or EXPIRED.');
    }
    if (qty <= 0 || !body.reason?.trim()) {
      throw new BadRequestException('Valid quantity and scrap reason are required.');
    }

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.rmItem.findUnique({ where: { id: body.itemId } });
      if (!item) throw new NotFoundException('Item not found');
      const bucket = await this.ensureBucket(tx, item.id, item.unitPrice);

      const fieldMap: Record<string, 'liveQty' | 'rejectedQty' | 'holdQty' | 'expiredQty'> = {
        LIVE: 'liveQty',
        REJECTED: 'rejectedQty',
        HOLD: 'holdQty',
        EXPIRED: 'expiredQty',
      };
      const field = fieldMap[sourceBucket];
      if ((bucket[field] || 0) < qty) {
        throw new BadRequestException(`Insufficient ${sourceBucket} stock (${bucket[field] || 0} ${item.uom}) to scrap ${qty}.`);
      }

      if (body.batchId) {
        const batch = await tx.rmBatch.findUnique({ where: { id: body.batchId }, include: { gateEntryItem: true } });
        if (!batch || batch.itemId !== item.id) {
          throw new NotFoundException('Selected batch not found for this item.');
        }
        if (sourceBucket === 'HOLD' && batch.gateEntryItem?.purchaseApprovalStatus === 'HOLD') {
          throw new BadRequestException('Cannot scrap a Purchase-held batch before Purchase Team approval.');
        }
        const batchFieldMap: Record<string, 'availableQty' | 'rejectedQty' | 'holdQty' | 'expiredQty'> = {
          LIVE: 'availableQty',
          REJECTED: 'rejectedQty',
          HOLD: 'holdQty',
          EXPIRED: 'expiredQty',
        };
        const bField = batchFieldMap[sourceBucket];
        if ((batch[bField] || 0) < qty) {
          throw new BadRequestException(`Insufficient batch ${sourceBucket} stock (${batch[bField] || 0} ${item.uom}) to scrap ${qty}.`);
        }
        const nextBatchField = round2(Math.max(0, (batch[bField] || 0) - qty));
        await tx.rmBatch.update({
          where: { id: batch.id },
          data: {
            [bField]: nextBatchField,
            scrapQty: round2((batch.scrapQty || 0) + qty),
            ...(bField === 'availableQty' && nextBatchField <= 0 ? { status: 'SCRAP' } : {}),
          },
        });
      }

      const scrapNo = await this.nextSeqNumber('SCR', 'scrap', tx);
      const scrap = await tx.rmScrapRecord.create({
        data: {
          scrapNo,
          itemId: item.id,
          batchId: body.batchId || null,
          sourceBucket,
          scrapCategory: body.scrapCategory?.trim() || 'General Scrap',
          qty,
          reason: body.reason.trim(),
          departmentId: body.departmentId || null,
          status: 'PENDING_APPROVAL',
          requestedById: user.id,
        },
        include: { item: true, department: true },
      });

      const nextSource = round2(Math.max(0, (bucket[field] || 0) - qty));
      const nextScrap = round2(bucket.scrapQty + qty);
      await tx.rmStockBucket.update({
        where: { id: bucket.id },
        data: { [field]: nextSource, scrapQty: nextScrap },
      });

      await tx.rmStockTransaction.create({
        data: {
          itemId: item.id,
          batchId: body.batchId || null,
          txType: 'SCRAP_OUT',
          bucket: sourceBucket,
          direction: 'OUT',
          qty,
          unitCost: bucket.avgUnitCost || item.unitPrice || 0,
          totalValue: round2(qty * (bucket.avgUnitCost || item.unitPrice || 0)),
          balanceAfter: nextSource,
          sourceType: 'SCRAP',
          sourceRef: scrapNo,
          departmentId: body.departmentId || null,
          remarks: body.reason.trim(),
          createdById: user.id,
        },
      });

      if (sourceBucket === 'LIVE') {
        await this.checkAndTriggerMinStockPr(tx, item.id, user.id, nextSource);
      }

      return scrap;
    });
  }

  async updateScrapStatus(id: string, body: any, user: any) {
    if (!canApproveScrapOrPr(user)) {
      throw new ForbiddenException('Only Super Admin, Production Planner, or Purchase Officer can approve/dispose/reject scrap entries.');
    }
    const status = String(body.status || '').toUpperCase();
    if (!['APPROVED', 'DISPOSED', 'REJECTED'].includes(status)) {
      throw new BadRequestException('status must be APPROVED, DISPOSED, or REJECTED.');
    }

    return this.prisma.$transaction(async (tx) => {
      const scrap = await tx.rmScrapRecord.findUnique({ where: { id }, include: { item: true } });
      if (!scrap) throw new NotFoundException('Scrap record not found');

      const allowedScrapTransitions: Record<string, string[]> = {
        PENDING_APPROVAL: ['APPROVED', 'REJECTED'],
        APPROVED: ['DISPOSED'],
        DISPOSED: [],
        REJECTED: [],
      };
      if (!(allowedScrapTransitions[scrap.status] || []).includes(status)) {
        throw new BadRequestException(`Invalid scrap status transition from "${scrap.status}" to "${status}".`);
      }

      if (status === 'REJECTED' && scrap.status === 'PENDING_APPROVAL' && scrap.itemId) {
        // Restore qty back to source bucket and write audit ledger entry
        const bucket = await this.ensureBucket(tx, scrap.itemId);
        const fieldMap: Record<string, 'liveQty' | 'rejectedQty' | 'holdQty' | 'expiredQty'> = {
          LIVE: 'liveQty',
          REJECTED: 'rejectedQty',
          HOLD: 'holdQty',
          EXPIRED: 'expiredQty',
        };
        const field = fieldMap[scrap.sourceBucket] || 'liveQty';
        const batchForRestore = scrap.batchId ? await tx.rmBatch.findUnique({ where: { id: scrap.batchId } }) : null;
        const restoreToExpired =
          field === 'liveQty' &&
          batchForRestore !== null &&
          calcDaysRemaining(batchForRestore.expiryDate) !== null &&
          calcDaysRemaining(batchForRestore.expiryDate)! < 0;
        const targetField = restoreToExpired ? 'expiredQty' : field;
        const restoredBalance = round2((bucket[targetField] || 0) + scrap.qty);
        const unitCost = (bucket.avgUnitCost || 0) > 0 ? bucket.avgUnitCost : scrap.item?.unitPrice || 0;
        await tx.rmStockBucket.update({
          where: { id: bucket.id },
          data: {
            [targetField]: restoredBalance,
            scrapQty: round2(Math.max(0, bucket.scrapQty - scrap.qty)),
          },
        });
        if (batchForRestore) {
          const batchFieldMap: Record<string, 'availableQty' | 'rejectedQty' | 'holdQty' | 'expiredQty'> = {
            LIVE: 'availableQty',
            REJECTED: 'rejectedQty',
            HOLD: 'holdQty',
            EXPIRED: 'expiredQty',
          };
          const bField = restoreToExpired ? 'expiredQty' : batchFieldMap[scrap.sourceBucket] || 'availableQty';
          await tx.rmBatch.update({
            where: { id: batchForRestore.id },
            data: {
              [bField]: round2((batchForRestore[bField] || 0) + scrap.qty),
              scrapQty: round2(Math.max(0, (batchForRestore.scrapQty || 0) - scrap.qty)),
              ...(restoreToExpired ? { status: 'EXPIRED' } : bField === 'availableQty' ? { status: 'LIVE' } : {}),
            },
          });
        }
        await tx.rmStockTransaction.create({
          data: {
            itemId: scrap.itemId,
            batchId: scrap.batchId || null,
            txType: 'SCRAP_REJECT_RESTORE',
            bucket: restoreToExpired ? 'EXPIRED' : scrap.sourceBucket,
            direction: 'IN',
            qty: scrap.qty,
            unitCost,
            totalValue: round2(scrap.qty * unitCost),
            balanceAfter: restoredBalance,
            sourceType: 'SCRAP',
            sourceRef: scrap.scrapNo,
            departmentId: scrap.departmentId || null,
            remarks: body.remarks?.trim() || `Scrap rejected — qty restored to ${scrap.sourceBucket}.`,
            createdById: user.id,
          },
        });
      }

      return tx.rmScrapRecord.update({
        where: { id },
        data: {
          status,
          disposalMethod: body.disposalMethod?.trim() || undefined,
          disposalRef: body.disposalRef?.trim() || undefined,
          disposedAt: status === 'DISPOSED' ? new Date() : undefined,
          approvedById: user.id,
          approvedAt: new Date(),
        },
        include: { item: true, department: true, approvedBy: { select: { name: true } } },
      });
    });
  }

  // ── Purchase Requests (E / Module 11) ────────────────────────────────────
  private decoratePr(pr: any) {
    const isClosed = ['COMPLETED', 'REJECTED', 'CANCELLED', 'RECEIVED'].includes(pr.status);
    const ageing = calcPendingDuration(pr.createdAt, isClosed ? pr.completedAt || pr.approvedAt || pr.updatedAt : null);
    const isOverdue =
      !isClosed &&
      pr.priority !== 'ANYTIME' &&
      Boolean(pr.targetDateTime) &&
      new Date(pr.targetDateTime).getTime() < Date.now();
    return {
      ...pr,
      pendingDuration: ageing,
      isOverdue,
      remainingQty: round2(Math.max(0, (pr.orderedQty || pr.requestedQty || 0) - (pr.receivedQty || 0))),
    };
  }

  async getPurchaseRequestDashboard() {
    const rows = await this.prisma.rmPurchaseRequest.findMany({
      include: { department: { select: { name: true } } },
    });
    const decorated = rows.map((r) => this.decoratePr(r));
    const pendingStatuses = new Set(['PENDING', 'ASSIGNED_TO_PURCHASER', 'PENDING_APPROVAL', 'APPROVED']);
    const underProcessStatuses = new Set(['UNDER_PROCESS', 'PO_GENERATED', 'PI_RECEIVED', 'PARTIALLY_RECEIVED', 'PO_PLACED']);
    const completedStatuses = new Set(['COMPLETED', 'RECEIVED']);
    const rejectedStatuses = new Set(['REJECTED', 'CANCELLED']);

    const byPriority: Record<string, number> = {};
    const byPurchaser: Record<string, { total: number; pending: number; completed: number; overdue: number }> = {};
    const byDepartment: Record<string, { total: number; pending: number; completed: number }> = {};

    for (const r of decorated) {
      byPriority[r.priority || 'NORMAL'] = (byPriority[r.priority || 'NORMAL'] || 0) + 1;
      const pName = r.purchaserName || 'Unassigned';
      if (!byPurchaser[pName]) byPurchaser[pName] = { total: 0, pending: 0, completed: 0, overdue: 0 };
      byPurchaser[pName].total += 1;
      if (completedStatuses.has(r.status)) byPurchaser[pName].completed += 1;
      else if (!rejectedStatuses.has(r.status)) byPurchaser[pName].pending += 1;
      if (r.isOverdue) byPurchaser[pName].overdue += 1;

      const dName = r.departmentName || r.department?.name || 'General';
      if (!byDepartment[dName]) byDepartment[dName] = { total: 0, pending: 0, completed: 0 };
      byDepartment[dName].total += 1;
      if (completedStatuses.has(r.status)) byDepartment[dName].completed += 1;
      else if (!rejectedStatuses.has(r.status)) byDepartment[dName].pending += 1;
    }

    return {
      total: decorated.length,
      pending: decorated.filter((r) => pendingStatuses.has(r.status)).length,
      underProcess: decorated.filter((r) => underProcessStatuses.has(r.status)).length,
      completed: decorated.filter((r) => completedStatuses.has(r.status)).length,
      rejectedOrCancelled: decorated.filter((r) => rejectedStatuses.has(r.status)).length,
      overdue: decorated.filter((r) => r.isOverdue).length,
      byPriority,
      byPurchaser,
      byDepartment,
    };
  }

  async listPurchaseRequests(params: {
    status?: string;
    departmentId?: string;
    departmentName?: string;
    itemId?: string;
    purchaserName?: string;
    requestedByName?: string;
    priority?: string;
    purchaseType?: string;
    dateFrom?: string;
    dateTo?: string;
    targetDate?: string;
    search?: string;
    sortBy?: string;
  }) {
    const where: any = {};
    if (params.status && params.status !== 'ALL') {
      if (params.status === 'PENDING') {
        where.status = {
          in: [
            'PENDING',
            'ASSIGNED_TO_PURCHASER',
            'UNDER_PROCESS',
            'PO_GENERATED',
            'PI_RECEIVED',
            'PARTIALLY_RECEIVED',
            'PENDING_APPROVAL',
            'APPROVED',
            'PO_PLACED',
          ],
        };
      } else {
        where.status = params.status.toUpperCase();
      }
    }
    if (params.departmentId) where.departmentId = params.departmentId;
    if (params.departmentName) where.departmentName = params.departmentName;
    if (params.itemId) where.itemId = params.itemId;
    if (params.purchaserName) where.purchaserName = params.purchaserName;
    if (params.priority) where.priority = params.priority.toUpperCase();
    if (params.purchaseType) where.purchaseType = params.purchaseType.toUpperCase();
    if (params.requestedByName?.trim()) {
      where.requestedByName = { contains: params.requestedByName.trim(), mode: 'insensitive' };
    }
    const dt = buildDateFilter({ dateFrom: params.dateFrom, dateTo: params.dateTo });
    if (dt) where.createdAt = dt;
    if (params.targetDate) {
      const td = buildDateFilter({ date: params.targetDate });
      if (td) where.targetDateTime = td;
    }
    if (params.search?.trim()) {
      const q = params.search.trim();
      where.OR = [
        { prNo: { contains: q, mode: 'insensitive' } },
        { poNo: { contains: q, mode: 'insensitive' } },
        { piNo: { contains: q, mode: 'insensitive' } },
        { newMaterialName: { contains: q, mode: 'insensitive' } },
        { item: { itemCode: { contains: q, mode: 'insensitive' } } },
        { item: { itemName: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const rows = await this.prisma.rmPurchaseRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        item: { include: { category: true, stockBucket: true } },
        department: { select: { name: true } },
        supplier: { select: { supplierCode: true, name: true, approvalStatus: true } },
        requestedBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
      },
    });
    const decorated = rows.map((r) => this.decoratePr(r));
    if (String(params.sortBy || '').toUpperCase() === 'PRIORITY') {
      const rank: Record<string, number> = {
        TOP_MOST_URGENT: 0,
        VERY_URGENT: 1,
        URGENT: 2,
        NORMAL: 3,
        ANYTIME: 4,
      };
      decorated.sort((a, b) => {
        const ra = rank[a.priority || 'NORMAL'] ?? 3;
        const rb = rank[b.priority || 'NORMAL'] ?? 3;
        if (ra !== rb) return ra - rb;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
    }
    return decorated;
  }

  async createPurchaseRequest(body: any, user: any) {
    if (!canManageMasters(user) && !canPurchaseApprove(user)) {
      throw new ForbiddenException('Insufficient permissions to raise Purchase Requests.');
    }
    const purchaseType = String(body.purchaseType || 'EXISTING').trim().toUpperCase();
    if (!['EXISTING', 'NEW'].includes(purchaseType)) {
      throw new BadRequestException('purchaseType must be EXISTING or NEW.');
    }

    const requestedQty = round2(num(body.requestedQty));
    if (requestedQty <= 0) throw new BadRequestException('Requested quantity must be greater than zero.');

    const priority = String(body.priority || 'NORMAL').trim().toUpperCase();
    if (!RM_PR_PRIORITIES.includes(priority as any)) {
      throw new BadRequestException(`Invalid priority "${priority}". Allowed: ${RM_PR_PRIORITIES.join(', ')}`);
    }

    let item: any = null;
    let newMaterialName: string | null = null;
    let newMaterialSpecs: string | null = null;
    let newMaterialReason: string | null = null;
    let unitPrice = 0;

    if (purchaseType === 'EXISTING') {
      item = await this.prisma.rmItem.findUnique({ where: { id: body.itemId } });
      if (!item) throw new NotFoundException('Item not found');
      unitPrice = item.unitPrice || 0;
    } else {
      newMaterialName = String(body.newMaterialName || '').trim();
      newMaterialSpecs = String(body.newMaterialSpecs || '').trim();
      newMaterialReason = String(body.newMaterialReason || '').trim();
      if (!newMaterialName) throw new BadRequestException('Proposed Material Name is required for New Material Purchase.');
      if (!newMaterialReason) {
        throw new BadRequestException('"Why is This Material Required?" is mandatory for New Material Purchase.');
      }
      unitPrice = Math.max(0, num(body.estimatedUnitPrice));
    }

    // Module 9G: Block selecting BSUP (Blocked) suppliers on new PRs
    const supplierId = body.supplierId || item?.preferredSupplierId || null;
    if (supplierId) {
      const sup = await this.prisma.rmSupplier.findUnique({ where: { id: supplierId } });
      if (sup && sup.approvalStatus === 'BSUP') {
        throw new BadRequestException(`Supplier "${sup.name}" (${sup.supplierCode}) is BLOCKED and cannot be selected for new Purchase Requests.`);
      }
    }

    let departmentName = body.departmentName?.trim() || null;
    if (!departmentName && body.departmentId) {
      const dept = await this.prisma.department.findUnique({ where: { id: body.departmentId }, select: { name: true } });
      departmentName = dept?.name || null;
    }

    const purchaserName = body.purchaserName?.trim() || null;
    const requestedByName = String(body.requestedByName || user?.name || '').trim() || null;
    const requestedForName = body.requestedForName?.trim() || null;
    const targetDateTime = body.targetDateTime ? new Date(body.targetDateTime) : null;
    if (targetDateTime && isNaN(targetDateTime.getTime())) {
      throw new BadRequestException('Invalid Target Date/Time.');
    }

    const prNo = await this.nextSeqNumber('PR', 'pr');
    const pr = await this.prisma.rmPurchaseRequest.create({
      data: {
        prNo,
        itemId: item?.id || null,
        purchaseType,
        newMaterialName,
        newMaterialSpecs,
        newMaterialReason,
        departmentId: body.departmentId || null,
        departmentName,
        requestedByName,
        requestedForName,
        purchaserName,
        targetDateTime,
        priority,
        requestedQty,
        orderedQty: 0,
        receivedQty: 0,
        source: 'MANUAL',
        status: purchaserName ? 'ASSIGNED_TO_PURCHASER' : 'PENDING',
        assignedAt: purchaserName ? new Date() : null,
        supplierId,
        estimatedCost: round2(requestedQty * unitPrice),
        remarks: body.remarks?.trim() || null,
        requestedById: user.id,
      },
      include: { item: true, supplier: true, department: true },
    });

    await this.notifyRoles(
      ['SUPER_ADMIN', 'PRODUCTION_PLANNER', 'PURCHASE_OFFICER'],
      NotificationType.PURCHASE_ALERT,
      `Purchase Request Raised: ${pr.prNo} [${priority}]`,
      `${requestedQty} ${item?.uom || 'NOS'} of ${item?.itemName || newMaterialName} requested${purchaserName ? ` (Assigned: ${purchaserName})` : ''}.`,
      'RM_PURCHASE_REQUEST',
      pr.id,
    );
    return this.decoratePr(pr);
  }

  async updatePurchaseRequestStatus(id: string, body: any, user: any) {
    if (!canApproveScrapOrPr(user) && !canManageMasters(user) && !canPurchaseApprove(user)) {
      throw new ForbiddenException('Insufficient permissions to update Purchase Request.');
    }
    const status = String(body.status || '').toUpperCase();
    const validStatuses = new Set<string>([...RM_PR_STATUSES, 'PENDING_APPROVAL', 'APPROVED', 'PO_PLACED', 'RECEIVED']);
    if (!validStatuses.has(status)) {
      throw new BadRequestException(`Invalid Purchase Request status "${status}".`);
    }
    if ((status === 'REJECTED' || status === 'CANCELLED') && !canApproveScrapOrPr(user)) {
      throw new ForbiddenException('Only Super Admin, Production Planner, or Purchase Officer can reject/cancel Purchase Requests.');
    }

    const existingPr = await this.prisma.rmPurchaseRequest.findUnique({ where: { id } });
    if (!existingPr) throw new NotFoundException('Purchase Request not found');
    if (['COMPLETED', 'RECEIVED', 'REJECTED', 'CANCELLED'].includes(existingPr.status)) {
      throw new BadRequestException(`Purchase Request is already closed in "${existingPr.status}" status.`);
    }

    if (body.supplierId) {
      const sup = await this.prisma.rmSupplier.findUnique({ where: { id: body.supplierId } });
      if (sup && sup.approvalStatus === 'BSUP') {
        throw new BadRequestException(`Supplier "${sup.name}" (${sup.supplierCode}) is BLOCKED and cannot be assigned.`);
      }
    }

    const nextPurchaser = body.purchaserName !== undefined ? body.purchaserName?.trim() || null : existingPr.purchaserName;
    const isCompleted = status === 'COMPLETED' || status === 'RECEIVED';
    const nextOrderedQty =
      body.orderedQty !== undefined && body.orderedQty !== '' && body.orderedQty !== null
        ? Math.max(0, round2(num(body.orderedQty)))
        : status === 'PO_GENERATED' || status === 'PI_RECEIVED' || status === 'PO_PLACED'
          ? existingPr.orderedQty || existingPr.requestedQty
          : undefined;

    const updated = await this.prisma.rmPurchaseRequest.update({
      where: { id },
      data: {
        status,
        poNo: body.poNo !== undefined ? body.poNo?.trim() || null : undefined,
        piNo: body.piNo !== undefined ? body.piNo?.trim() || null : undefined,
        orderedQty: nextOrderedQty,
        supplierId: body.supplierId !== undefined ? body.supplierId || null : undefined,
        purchaserName: body.purchaserName !== undefined ? nextPurchaser : undefined,
        assignedAt: nextPurchaser && !existingPr.assignedAt ? new Date() : undefined,
        estimatedCost: body.estimatedCost !== undefined ? Math.max(0, num(body.estimatedCost)) : undefined,
        remarks: body.remarks !== undefined ? body.remarks?.trim() || null : undefined,
        approvedById: user.id,
        approvedAt: new Date(),
        ...(isCompleted ? { completedAt: new Date() } : {}),
      },
      include: { item: true, supplier: true, department: true, approvedBy: { select: { name: true } } },
    });
    return this.decoratePr(updated);
  }

  // ── Consumption Monitoring (D) ───────────────────────────────────────────
  async getConsumptionReport(params: { date?: string; month?: string; year?: string; departmentId?: string; jobCardId?: string; itemId?: string }) {
    const where: any = {};
    if (params.departmentId) where.departmentId = params.departmentId;
    if (params.jobCardId) where.jobCardId = params.jobCardId;
    if (params.itemId) where.itemId = params.itemId;
    const dt = buildDateFilter(params);
    if (dt) where.issuedAt = dt;

    const issues = await this.prisma.rmMaterialIssue.findMany({
      where,
      orderBy: { issuedAt: 'desc' },
      include: {
        item: { select: { itemCode: true, itemName: true, uom: true, standardConsumptionPerSqm: true, category: { select: { code: true, name: true } } } },
        department: { select: { id: true, name: true } },
        jobCard: { select: { id: true, jobCardNo: true, category: true, prodPnlAreaSqm: true, custPnlAreaSqm: true } },
      },
    });

    const rows = issues.map((iss) => {
      const actualQty = round2(Math.max(0, iss.issuedQty - iss.returnedQty));
      const sqm = iss.jobCard?.prodPnlAreaSqm || iss.jobCard?.custPnlAreaSqm || 0;
      const stdQty = iss.standardQty !== null ? iss.standardQty : sqm > 0 && iss.item.standardConsumptionPerSqm ? round2(sqm * iss.item.standardConsumptionPerSqm) : null;
      const variance = stdQty !== null ? round2(actualQty - stdQty) : null;
      const wastagePct = stdQty && stdQty > 0 ? round2(((actualQty - stdQty) / stdQty) * 100) : null;
      return {
        id: iss.id,
        issueNo: iss.issueNo,
        date: iss.issuedAt,
        itemCode: iss.item.itemCode,
        itemName: iss.item.itemName,
        categoryName: iss.item.category.name,
        uom: iss.item.uom,
        departmentName: iss.department?.name || 'Unassigned',
        jobCardNo: iss.jobCard?.jobCardNo || 'General',
        jobCategory: iss.jobCard?.category || null,
        productionSqm: round2(sqm),
        issuedQty: iss.issuedQty,
        returnedQty: iss.returnedQty,
        actualConsumptionQty: actualQty,
        standardQty: stdQty,
        varianceQty: variance,
        wastagePct,
        consumptionPerSqm: sqm > 0 ? round2(actualQty / sqm) : null,
        value: round2(actualQty * iss.unitCost),
      };
    });

    const deptTotals = new Map<string, { department: string; actualQty: number; value: number; issues: number }>();
    for (const r of rows) {
      const cur = deptTotals.get(r.departmentName) || { department: r.departmentName, actualQty: 0, value: 0, issues: 0 };
      cur.actualQty = round2(cur.actualQty + r.actualConsumptionQty);
      cur.value = round2(cur.value + r.value);
      cur.issues += 1;
      deptTotals.set(r.departmentName, cur);
    }

    return {
      rows,
      departmentSummary: Array.from(deptTotals.values()),
      totals: {
        totalIssuedQty: round2(rows.reduce((s, r) => s + r.issuedQty, 0)),
        totalReturnedQty: round2(rows.reduce((s, r) => s + r.returnedQty, 0)),
        totalActualQty: round2(rows.reduce((s, r) => s + r.actualConsumptionQty, 0)),
        totalValue: round2(rows.reduce((s, r) => s + r.value, 0)),
      },
    };
  }

  // ── Unified 12 Reports Engine (F) ────────────────────────────────────────
  async getReport(reportType: string, params: Record<string, string | undefined>, userId?: string) {
    switch (reportType) {
      case 'daily-inward':
      case 'monthly-inward': {
        const gates = await this.listGateEntries({
          date: params.date,
          month: params.month,
          year: params.year,
          itemId: params.itemId,
          categoryId: params.categoryId,
        });
        const rows = gates.flatMap((en: any) =>
          (en.items || []).length > 0
            ? en.items
                .filter(
                  (li: any) =>
                    (!params.itemId || li.itemId === params.itemId) &&
                    (!params.categoryId || li.item?.categoryId === params.categoryId),
                )
                .map((li: any) => ({
                  id: li.id,
                  entryNo: en.entryNo,
                  createdAt: en.createdAt,
                  item: li.item,
                  supplier: en.supplier,
                  deliveredBy: en.deliveredBy || en.broughtBy,
                  transportMode: en.transportMode,
                  vehicleNumber: en.vehicleNumber,
                  receivedQty: li.receivedQty,
                  storeVerifiedQty: li.storeVerifiedQty,
                  routingType: li.routingType,
                  storeStatus: li.storeStatus,
                  purchaseApprovalStatus: li.purchaseApprovalStatus,
                  overallStatus: li.overallStatus,
                  iqcStatus: li.iqcStatus,
                }))
            : [en],
        );
        return { reportType, rows };
      }
      case 'current-inventory':
      case 'stock-valuation':
        return { reportType, rows: await this.getInventoryOverview({ categoryId: params.categoryId, search: params.search, bucket: params.bucket }, userId) };
      case 'material-issue':
        return { reportType, rows: await this.listIssues({ itemId: params.itemId, departmentId: params.departmentId, date: params.date, month: params.month, take: 0 }) };
      case 'material-return':
        return { reportType, rows: await this.listReturns({ itemId: params.itemId, departmentId: params.departmentId, date: params.date, month: params.month }) };
      case 'iqc-status':
        return {
          reportType,
          rows: await this.listIqcQueue({
            status: params.status || 'ALL',
            date: params.date,
            month: params.month,
            year: params.year,
            itemId: params.itemId,
            categoryId: params.categoryId,
          }),
        };
      case 'expiry': {
        const sl = await this.getShelfLifeOverview({ categoryId: params.categoryId }, userId);
        return { reportType, rows: [...sl.expired, ...sl.nearExpiry, ...sl.healthy], summary: { expiredCount: sl.expired.length, nearExpiryCount: sl.nearExpiry.length, healthyCount: sl.healthy.length } };
      }
      case 'scrap':
        return { reportType, rows: await this.listScraps({ status: params.status || 'ALL', departmentId: params.departmentId, month: params.month }) };
      case 'consumption': {
        const c = await this.getConsumptionReport(params);
        return { reportType, rows: c.rows, summary: c.totals, departmentSummary: c.departmentSummary };
      }
      case 'purchase-pending':
        return { reportType, rows: await this.listPurchaseRequests({ status: params.status || 'PENDING', departmentId: params.departmentId, itemId: params.itemId }) };
      case 'item-ledger':
        return { reportType, rows: await this.getTransactions(params) };
      default:
        throw new BadRequestException(`Unknown RM Store report type "${reportType}".`);
    }
  }
}

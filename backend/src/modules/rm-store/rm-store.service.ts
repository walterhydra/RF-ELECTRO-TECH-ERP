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
  buildDateFilter,
  calcDaysRemaining,
  canApproveScrapOrPr,
  canDeleteGateEntry,
  canEditGateEntry,
  canEditIqc,
  canIssueReturn,
  canManageMasters,
  canVerifyStore,
  formatDocNumber,
  num,
  round2,
  saveBase64Upload,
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
        status: { in: ['PENDING_APPROVAL', 'APPROVED', 'PO_PLACED'] },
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
        requestedQty,
        source: 'AUTO_MIN_STOCK',
        status: 'PENDING_APPROVAL',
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
      this.prisma.rmSupplier.findMany({ where: { isActive: true }, orderBy: { name: 'asc' }, select: { id: true, supplierCode: true, name: true, gstNo: true } }),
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

    const [categories, items, pendingIqcCount, pendingPrCount, batches, rejectedLogsAll, rejectedLogsMonth] = await Promise.all([
      this.prisma.rmCategory.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.rmItem.findMany({
        where: itemWhere,
        include: { category: true, stockBucket: true, preferredSupplier: { select: { id: true, name: true } } },
        orderBy: { itemCode: 'asc' },
      }),
      this.prisma.rmGateEntry.count({
        where: { iqcStatus: 'PENDING', ...(filters.categoryId ? { item: { categoryId: filters.categoryId } } : {}) },
      }),
      this.prisma.rmPurchaseRequest.count({
        where: {
          status: { in: ['PENDING_APPROVAL', 'APPROVED', 'PO_PLACED'] },
          ...(filters.categoryId ? { item: { categoryId: filters.categoryId } } : {}),
        },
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
    ]);

    let totalQty = 0;
    let totalLiveValue = 0;
    let outOfStockCount = 0;
    let belowMinCount = 0;
    let belowAvgCount = 0;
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
      if (isOut) outOfStockCount += 1;
      if (isBelowMin) belowMinCount += 1;
      if (isBelowAvg) belowAvgCount += 1;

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

    return {
      updatedAt: new Date().toISOString(),
      metrics: {
        allItemsCount: items.length,
        totalQty: round2(totalQty),
        totalStockValue: round2(totalLiveValue),
        outOfStockCount,
        belowMinCount,
        belowAvgCount,
        pendingIqcCount,
        pendingPurchaseCount: pendingPrCount,
        nearExpiryCount,
        nearExpiryQty: round2(nearExpiryQty),
        expiredCurrentMonthCount,
        expiredCurrentMonthQty: round2(expiredCurrentMonthQty),
        expiredAllCount,
        expiredAllQty: round2(expiredAllQty),
        rejectedCurrentMonthCount: rejectedLogsMonth._count || 0,
        rejectedCurrentMonthQty: round2(rejectedLogsMonth._sum?.rejectedQty || 0),
        rejectedAllCount: rejectedLogsAll._count || 0,
        rejectedAllQty: round2(rejectedLogsAll._sum?.rejectedQty || 0),
        holdBucketQty: round2(totalHoldBucketQty),
        rejectedBucketQty: round2(totalRejectedBucketQty),
        expiredBucketQty: round2(totalExpiredBucketQty),
        scrapBucketQty: round2(totalScrapBucketQty),
      },
      categorySummary: Array.from(categoryMap.values()),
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
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { preferredItems: true, gateEntries: true, purchaseRequests: true } },
      },
    });
  }

  async getSupplierDetail(id: string) {
    const supplier = await this.prisma.rmSupplier.findUnique({
      where: { id },
      include: {
        preferredItems: { include: { category: true, stockBucket: true } },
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
    if (!canManageMasters(user)) {
      throw new ForbiddenException('Only Store Keeper, Planner, or Super Admin can update suppliers.');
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

    return this.prisma.rmSupplier.update({
      where: { id },
      data: {
        supplierCode: body.supplierCode ? String(body.supplierCode).trim().toUpperCase() : undefined,
        name: body.name ? String(body.name).trim() : undefined,
        contactPerson: body.contactPerson !== undefined ? body.contactPerson?.trim() || null : undefined,
        phone: body.phone !== undefined ? body.phone?.trim() || null : undefined,
        email: body.email !== undefined ? body.email?.trim() || null : undefined,
        gstNo: body.gstNo !== undefined ? body.gstNo?.trim().toUpperCase() || null : undefined,
        address: body.address !== undefined ? body.address?.trim() || null : undefined,
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : undefined,
      },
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

    return this.prisma.$transaction(async (tx) => {
      const item = await tx.rmItem.create({
        data: {
          itemCode,
          itemName,
          categoryId,
          subCategory1: subCat1,
          subCategory2: subCat2,
          uom,
          minStockLevel: Math.max(0, num(body.minStockLevel)),
          avgStockLevel: Math.max(0, num(body.avgStockLevel)),
          maxStockLevel: Math.max(0, num(body.maxStockLevel)),
          shelfLifeDays: body.shelfLifeDays ? Math.max(1, Math.round(num(body.shelfLifeDays))) : null,
          nearExpiryDays: body.nearExpiryDays ? Math.max(1, Math.round(num(body.nearExpiryDays))) : 30,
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
    if (!canManageMasters(user)) {
      throw new ForbiddenException('Only Store Keeper, Planner, or Super Admin can update items.');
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
            iqcLogs: true,
            batches: true,
            transactions: true,
            issues: true,
            returns: true,
            scrapRecords: true,
            purchaseRequests: true,
            documents: true,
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
    if (!canManageMasters(user)) {
      throw new ForbiddenException('Only Store Keeper, Planner, or Super Admin can bulk upload items.');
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
    if (!canManageMasters(user) && !canEditIqc(user)) {
      throw new ForbiddenException('Insufficient permissions to upload SOP/TDS/MSDS documents.');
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

  // ── Store Receipt / Gate Entry (Step 1 & 2) ──────────────────────────────
  async listGateEntries(params: { date?: string; month?: string; year?: string; itemId?: string; storeStatus?: string; iqcStatus?: string }) {
    const where: any = {};
    const dt = buildDateFilter(params);
    if (dt) where.createdAt = dt;
    if (params.itemId) where.itemId = params.itemId;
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
      },
    });

    return rows.map((r) => ({
      ...r,
      photoUrls: r.photoUrlsJson ? JSON.parse(r.photoUrlsJson) : [],
    }));
  }

  async createGateEntry(body: any, user: any) {
    if (!canEditGateEntry(user)) {
      throw new ForbiddenException('Only Security ID (SECURITY_GUARD) or Super Admin can create Gate Entries.');
    }
    const item = await this.prisma.rmItem.findUnique({ where: { id: body.itemId } });
    if (!item) throw new NotFoundException('Item not found');
    const supplier = await this.prisma.rmSupplier.findUnique({ where: { id: body.supplierId } });
    if (!supplier) throw new NotFoundException('Supplier not found');

    const receivedQty = round2(num(body.receivedQty));
    if (receivedQty <= 0) throw new BadRequestException('Received Quantity must be greater than zero.');

    const photoUrls: string[] = [];
    if (Array.isArray(body.photos)) {
      for (const p of body.photos.slice(0, 2)) {
        const saved = saveBase64Upload(typeof p === 'string' ? p : p?.data, 'gate', typeof p === 'object' ? p?.fileName : undefined);
        if (saved) photoUrls.push(saved.url);
      }
    }
    const invoiceSaved = saveBase64Upload(body.invoiceFile, 'invoices', body.invoiceFileName);

    let mfgDate: Date | null = body.mfgDate ? new Date(body.mfgDate) : null;
    let expiryDate: Date | null = body.expiryDate ? new Date(body.expiryDate) : null;
    if (mfgDate && !expiryDate && item.shelfLifeDays) {
      expiryDate = new Date(mfgDate.getTime() + item.shelfLifeDays * 24 * 60 * 60 * 1000);
    }
    if (mfgDate && isNaN(mfgDate.getTime())) mfgDate = null;
    if (expiryDate && isNaN(expiryDate.getTime())) expiryDate = null;

    const entryNo = await this.nextSeqNumber('GE', 'gate');

    const entry = await this.prisma.rmGateEntry.create({
      data: {
        entryNo,
        itemId: item.id,
        supplierId: supplier.id,
        receivedQty,
        unitPrice: body.unitPrice !== undefined && body.unitPrice !== '' ? Math.max(0, num(body.unitPrice)) : item.unitPrice,
        invoiceNo: body.invoiceNo?.trim() || null,
        orderedBy: body.orderedBy?.trim() || null,
        broughtBy: body.broughtBy?.trim() || null,
        sentBy: body.sentBy?.trim() || null,
        batchNo: body.batchNo?.trim() || `${entryNo}-B1`,
        mfgDate,
        expiryDate,
        photoUrlsJson: JSON.stringify(photoUrls),
        invoiceUrl: invoiceSaved?.url || null,
        securityStatus: 'COMPLETED',
        securityCompletedAt: new Date(),
        securityById: user.id,
        storeStatus: 'PENDING',
        iqcStatus: 'NOT_READY',
      },
      include: { item: true, supplier: true, securityBy: { select: { name: true, email: true } } },
    });

    await this.notifyRoles(
      ['SUPER_ADMIN', 'STORE_KEEPER'],
      NotificationType.SYSTEM_ALERT,
      `New Gate Entry: ${entry.entryNo}`,
      `Security logged ${receivedQty} ${item.uom} of ${item.itemName} from ${supplier.name}. Pending Store Verification.`,
      'RM_GATE_ENTRY',
      entry.id,
    );

    return { ...entry, photoUrls };
  }

  async verifyStoreReceipt(id: string, body: any, user: any) {
    if (!canVerifyStore(user)) {
      throw new ForbiddenException('Only Store Team (STORE_KEEPER / STORE_DISPATCH) or Super Admin can verify receipts.');
    }
    const entry = await this.prisma.rmGateEntry.findUnique({ where: { id }, include: { item: true } });
    if (!entry) throw new NotFoundException('Gate Entry not found');
    if (entry.iqcStatus !== 'NOT_READY' && entry.iqcStatus !== 'PENDING') {
      throw new BadRequestException('Cannot modify Store Verification after IQC has already processed this entry.');
    }

    const verifiedQty = round2(num(body.storeVerifiedQty ?? entry.receivedQty));
    if (verifiedQty <= 0) throw new BadRequestException('Verified quantity must be greater than zero.');
    const status = String(body.storeStatus || (verifiedQty === entry.receivedQty ? 'OK' : 'MISMATCH')).toUpperCase();
    if (!['OK', 'MISMATCH'].includes(status)) {
      throw new BadRequestException('storeStatus must be OK or MISMATCH.');
    }

    const updated = await this.prisma.rmGateEntry.update({
      where: { id },
      data: {
        storeStatus: status,
        storeVerifiedQty: verifiedQty,
        storeDiscrepancyNote: body.storeDiscrepancyNote?.trim() || null,
        storeVerifiedAt: new Date(),
        storeVerifiedById: user.id,
        // Automatically moves to IQC Pending page once Store Verification completes OK
        iqcStatus: status === 'OK' ? 'PENDING' : 'NOT_READY',
      },
      include: { item: true, supplier: true, storeVerifiedBy: { select: { name: true, email: true } } },
    });

    if (status === 'OK') {
      await this.notifyRoles(
        ['SUPER_ADMIN', 'IQC_INSPECTOR'],
        NotificationType.IQC_ALERT,
        `IQC Pending: ${entry.entryNo}`,
        `${verifiedQty} ${entry.item.uom} of ${entry.item.itemName} verified by Store. Ready for IQC Inspection.`,
        'RM_GATE_ENTRY',
        entry.id,
      );
    }

    return updated;
  }

  async deleteGateEntry(id: string, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can delete Gate Entries.');
    }
    const entry = await this.prisma.rmGateEntry.findUnique({ where: { id }, include: { _count: { select: { batches: true, iqcLogs: true } } } });
    if (!entry) throw new NotFoundException('Gate Entry not found');
    if (entry._count.batches > 0 || entry._count.iqcLogs > 0) {
      throw new BadRequestException('Cannot delete a Gate Entry after IQC stock has already been posted.');
    }
    await this.prisma.rmGateEntry.delete({ where: { id } });
    return { success: true, message: `Gate Entry ${entry.entryNo} deleted.` };
  }

  // ── IQC Inspection (Step 3) ──────────────────────────────────────────────
  async listIqcQueue(params: { status?: string; date?: string; month?: string; itemId?: string }) {
    const where: any = {};
    if (params.status && params.status !== 'ALL') {
      where.iqcStatus = params.status.toUpperCase();
    } else if (!params.status) {
      where.iqcStatus = { in: ['PENDING', 'HOLD', 'APPROVED', 'REJECTED'] };
    }
    if (params.itemId) where.itemId = params.itemId;
    const dt = buildDateFilter(params);
    if (dt) where.createdAt = dt;

    const entries = await this.prisma.rmGateEntry.findMany({
      where,
      orderBy: [{ iqcStatus: 'asc' }, { updatedAt: 'desc' }],
      include: {
        item: { include: { category: true } },
        supplier: true,
        securityBy: { select: { name: true } },
        storeVerifiedBy: { select: { name: true } },
        iqcInspectedBy: { select: { name: true } },
        iqcLogs: { orderBy: { createdAt: 'desc' }, include: { inspectedBy: { select: { name: true } } } },
      },
    });
    return entries.map((e) => ({ ...e, photoUrls: e.photoUrlsJson ? JSON.parse(e.photoUrlsJson) : [] }));
  }

  async submitIqcInspection(gateEntryId: string, body: any, user: any) {
    if (!canEditIqc(user)) {
      throw new ForbiddenException('Only IQC Person (IQC_INSPECTOR) or Super Admin can submit IQC inspections.');
    }
    const entry = await this.prisma.rmGateEntry.findUnique({ where: { id: gateEntryId }, include: { item: true } });
    if (!entry) throw new NotFoundException('Gate Entry not found');
    if (entry.iqcStatus !== 'PENDING') {
      throw new BadRequestException(`Gate Entry is in status "${entry.iqcStatus}" and is not awaiting initial IQC.`);
    }

    const totalQty = round2(entry.storeVerifiedQty || entry.receivedQty);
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
    const unitCost = (entry.unitPrice || 0) > 0 ? entry.unitPrice! : entry.item.unitPrice || 0;

    return this.prisma.$transaction(async (tx) => {
      const bucket = await this.ensureBucket(tx, entry.itemId, unitCost);
      const batchNo = entry.batchNo || `${entry.entryNo}-B1`;
      const daysLeft = calcDaysRemaining(entry.expiryDate);
      const isAlreadyExpired = daysLeft !== null && daysLeft < 0;

      const batch = await tx.rmBatch.create({
        data: {
          itemId: entry.itemId,
          batchNo,
          mfgDate: entry.mfgDate,
          expiryDate: entry.expiryDate,
          shelfLifeDays: entry.item.shelfLifeDays,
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
          gateEntryId: entry.id,
        },
      });

      let newLive = bucket.liveQty;
      let newExpired = bucket.expiredQty;
      let newAvgCost = bucket.avgUnitCost || entry.item.unitPrice || 0;

      if (approvedQty > 0) {
        if (isAlreadyExpired) {
          newExpired = round2(newExpired + approvedQty);
        } else {
          // Weighted average unit cost update
          const oldVal = bucket.liveQty * (bucket.avgUnitCost || entry.item.unitPrice || 0);
          const inVal = approvedQty * unitCost;
          newLive = round2(bucket.liveQty + approvedQty);
          newAvgCost = newLive > 0 ? round2((oldVal + inVal) / newLive) : unitCost;
        }
        await tx.rmStockTransaction.create({
          data: {
            itemId: entry.itemId,
            batchId: batch.id,
            txType: isAlreadyExpired ? 'EXPIRY_MOVE' : 'INWARD_IQC_OK',
            bucket: isAlreadyExpired ? 'EXPIRED' : 'LIVE',
            direction: 'IN',
            qty: approvedQty,
            unitCost,
            totalValue: round2(approvedQty * unitCost),
            balanceAfter: isAlreadyExpired ? newExpired : newLive,
            sourceType: 'IQC',
            sourceRef: entry.entryNo,
            remarks: body.remarks?.trim() || `IQC Approved (${entry.entryNo})`,
            createdById: user.id,
          },
        });
      }

      const newRejected = round2(bucket.rejectedQty + rejectedQty);
      if (rejectedQty > 0) {
        await tx.rmStockTransaction.create({
          data: {
            itemId: entry.itemId,
            batchId: batch.id,
            txType: 'INWARD_IQC_REJECTED',
            bucket: 'REJECTED',
            direction: 'IN',
            qty: rejectedQty,
            unitCost,
            totalValue: round2(rejectedQty * unitCost),
            balanceAfter: newRejected,
            sourceType: 'IQC',
            sourceRef: entry.entryNo,
            remarks: body.remarks?.trim() || `IQC Rejected (${entry.entryNo})`,
            createdById: user.id,
          },
        });
      }

      const newHold = round2(bucket.holdQty + holdQty);
      if (holdQty > 0) {
        await tx.rmStockTransaction.create({
          data: {
            itemId: entry.itemId,
            batchId: batch.id,
            txType: 'INWARD_IQC_HOLD',
            bucket: 'HOLD',
            direction: 'IN',
            qty: holdQty,
            unitCost,
            totalValue: round2(holdQty * unitCost),
            balanceAfter: newHold,
            sourceType: 'IQC',
            sourceRef: entry.entryNo,
            remarks: body.remarks?.trim() || `IQC Hold (${entry.entryNo})`,
            createdById: user.id,
          },
        });
      }

      await tx.rmStockBucket.update({
        where: { id: bucket.id },
        data: {
          liveQty: newLive,
          expiredQty: newExpired,
          rejectedQty: newRejected,
          holdQty: newHold,
          avgUnitCost: newAvgCost,
        },
      });

      if (newAvgCost > 0) {
        await tx.rmItem.update({
          where: { id: entry.itemId },
          data: { unitPrice: newAvgCost },
        });
      }

      await tx.rmIqcLog.create({
        data: {
          gateEntryId: entry.id,
          itemId: entry.itemId,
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

      const updatedEntry = await tx.rmGateEntry.update({
        where: { id: entry.id },
        data: {
          iqcStatus: status,
          iqcApprovedQty: approvedQty,
          iqcRejectedQty: rejectedQty,
          iqcHoldQty: holdQty,
          iqcRemarks: body.remarks?.trim() || null,
          iqcReportUrl: reportSaved?.url || null,
          iqcInspectedAt: new Date(),
          iqcInspectedById: user.id,
        },
        include: { item: true, supplier: true },
      });

      return updatedEntry;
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
      const batch = await tx.rmBatch.findUnique({ where: { id: batchId }, include: { item: true } });
      if (!batch || batch.holdQty <= 0) throw new BadRequestException('No Hold quantity available on this batch.');

      const requestedQty =
        body.qty !== undefined && body.qty !== null && body.qty !== '' ? round2(num(body.qty)) : batch.holdQty;
      if (requestedQty <= 0) {
        throw new BadRequestException('Release quantity must be greater than zero.');
      }
      const qty = round2(Math.min(requestedQty, batch.holdQty));
      const bucket = await this.ensureBucket(tx, batch.itemId, batch.unitCost);
      const nextHold = round2(Math.max(0, batch.holdQty - qty));

      if (decision === 'LIVE') {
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
          txType: 'HOLD_RELEASE',
          bucket: decision,
          direction: 'IN',
          qty,
          unitCost: batch.unitCost,
          totalValue: round2(qty * batch.unitCost),
          balanceAfter: decision === 'LIVE' ? round2(bucket.liveQty + qty) : round2(bucket.rejectedQty + qty),
          sourceType: 'IQC',
          sourceRef: batch.batchNo,
          remarks: body.remarks?.trim() || `Hold released to ${decision}.`,
          createdById: user.id,
        },
      });
      return { success: true, batchId, decision, qty };
    });
  }

  // ── Inventory & Ledger (4) ───────────────────────────────────────────────
  async getInventoryOverview(params: { search?: string; categoryId?: string; bucket?: string }, userId?: string) {
    await this.syncExpiredBatches(userId);
    const where: any = { isActive: true };
    if (params.categoryId) where.categoryId = params.categoryId;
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
        batches: { where: { OR: [{ availableQty: { gt: 0 } }, { holdQty: { gt: 0 } }, { rejectedQty: { gt: 0 } }, { expiredQty: { gt: 0 } }] }, orderBy: { expiryDate: 'asc' } },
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

  // ── Material Issue & Return (5) with HARD EXPIRY BLOCK (6) ───────────────
  async listIssues(params: { itemId?: string; departmentId?: string; jobCardId?: string; date?: string; month?: string; take?: number }) {
    const where: any = {};
    if (params.itemId) where.itemId = params.itemId;
    if (params.departmentId) where.departmentId = params.departmentId;
    if (params.jobCardId) where.jobCardId = params.jobCardId;
    const dt = buildDateFilter(params);
    if (dt) where.issuedAt = dt;

    return this.prisma.rmMaterialIssue.findMany({
      where,
      orderBy: { issuedAt: 'desc' },
      ...(params.take !== 0 ? { take: params.take ?? 200 } : {}),
      include: {
        item: { select: { id: true, itemCode: true, itemName: true, uom: true, category: { select: { code: true, name: true } } } },
        batch: { select: { batchNo: true, expiryDate: true } },
        department: { select: { name: true } },
        jobCard: { select: { jobCardNo: true, prodPnlAreaSqm: true, custPnlAreaSqm: true } },
        issuedBy: { select: { name: true } },
      },
    });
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
          employeeName: body.employeeName?.trim() || null,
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

      if (ret.batchId) {
        const batch = await tx.rmBatch.findUnique({ where: { id: ret.batchId } });
        if (batch) {
          await tx.rmBatch.update({
            where: { id: batch.id },
            data: { availableQty: round2(batch.availableQty + returnQty), status: 'LIVE' },
          });
        }
      }

      const bucket = await this.ensureBucket(tx, item.id, item.unitPrice);
      const newLive = round2(bucket.liveQty + returnQty);
      const unitCost = (bucket.avgUnitCost || 0) > 0 ? bucket.avgUnitCost : item.unitPrice || 0;
      await tx.rmStockBucket.update({
        where: { id: bucket.id },
        data: { liveQty: newLive },
      });

      await tx.rmStockTransaction.create({
        data: {
          itemId: item.id,
          batchId: ret.batchId,
          txType: 'RETURN',
          bucket: 'LIVE',
          direction: 'IN',
          qty: returnQty,
          unitCost,
          totalValue: round2(returnQty * unitCost),
          balanceAfter: newLive,
          sourceType: 'RETURN',
          sourceRef: returnNo,
          departmentId: ret.departmentId,
          remarks: body.reason?.trim() || `Unused material returned (${returnNo})`,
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

      return scrap;
    });
  }

  async updateScrapStatus(id: string, body: any, user: any) {
    if (!canApproveScrapOrPr(user)) {
      throw new ForbiddenException('Only Super Admin or Production Planner can approve/dispose/reject scrap entries.');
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

      if (status === 'REJECTED' && scrap.status === 'PENDING_APPROVAL') {
        // Restore qty back to source bucket and write audit ledger entry
        const bucket = await this.ensureBucket(tx, scrap.itemId);
        const fieldMap: Record<string, 'liveQty' | 'rejectedQty' | 'holdQty' | 'expiredQty'> = {
          LIVE: 'liveQty',
          REJECTED: 'rejectedQty',
          HOLD: 'holdQty',
          EXPIRED: 'expiredQty',
        };
        const field = fieldMap[scrap.sourceBucket] || 'liveQty';
        const restoredBalance = round2((bucket[field] || 0) + scrap.qty);
        const unitCost = (bucket.avgUnitCost || 0) > 0 ? bucket.avgUnitCost : scrap.item?.unitPrice || 0;
        await tx.rmStockBucket.update({
          where: { id: bucket.id },
          data: {
            [field]: restoredBalance,
            scrapQty: round2(Math.max(0, bucket.scrapQty - scrap.qty)),
          },
        });
        await tx.rmStockTransaction.create({
          data: {
            itemId: scrap.itemId,
            batchId: scrap.batchId || null,
            txType: 'SCRAP_REJECT_RESTORE',
            bucket: scrap.sourceBucket,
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

  // ── Purchase Requests (E) ────────────────────────────────────────────────
  async listPurchaseRequests(params: { status?: string; departmentId?: string; itemId?: string }) {
    const where: any = {};
    if (params.status && params.status !== 'ALL') {
      if (params.status === 'PENDING') {
        where.status = { in: ['PENDING_APPROVAL', 'APPROVED', 'PO_PLACED'] };
      } else {
        where.status = params.status.toUpperCase();
      }
    }
    if (params.departmentId) where.departmentId = params.departmentId;
    if (params.itemId) where.itemId = params.itemId;

    return this.prisma.rmPurchaseRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        item: { include: { category: true, stockBucket: true } },
        department: { select: { name: true } },
        supplier: { select: { supplierCode: true, name: true } },
        requestedBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
      },
    });
  }

  async createPurchaseRequest(body: any, user: any) {
    if (!canManageMasters(user)) {
      throw new ForbiddenException('Insufficient permissions to raise Purchase Requests.');
    }
    const item = await this.prisma.rmItem.findUnique({ where: { id: body.itemId } });
    if (!item) throw new NotFoundException('Item not found');
    const requestedQty = round2(num(body.requestedQty));
    if (requestedQty <= 0) throw new BadRequestException('Requested quantity must be greater than zero.');

    const prNo = await this.nextSeqNumber('PR', 'pr');
    const pr = await this.prisma.rmPurchaseRequest.create({
      data: {
        prNo,
        itemId: item.id,
        departmentId: body.departmentId || null,
        requestedQty,
        source: 'MANUAL',
        status: 'PENDING_APPROVAL',
        supplierId: body.supplierId || item.preferredSupplierId || null,
        estimatedCost: round2(requestedQty * (item.unitPrice || 0)),
        remarks: body.remarks?.trim() || null,
        requestedById: user.id,
      },
      include: { item: true, supplier: true, department: true },
    });

    await this.notifyRoles(
      ['SUPER_ADMIN', 'PRODUCTION_PLANNER'],
      NotificationType.PURCHASE_ALERT,
      `Purchase Request Raised: ${pr.prNo}`,
      `${requestedQty} ${item.uom} of ${item.itemName} requested.`,
      'RM_PURCHASE_REQUEST',
      pr.id,
    );
    return pr;
  }

  async updatePurchaseRequestStatus(id: string, body: any, user: any) {
    if (!canApproveScrapOrPr(user) && !canManageMasters(user)) {
      throw new ForbiddenException('Insufficient permissions to update Purchase Request.');
    }
    const status = String(body.status || '').toUpperCase();
    if (!['APPROVED', 'PO_PLACED', 'RECEIVED', 'REJECTED'].includes(status)) {
      throw new BadRequestException('Invalid Purchase Request status.');
    }
    if ((status === 'APPROVED' || status === 'REJECTED') && !canApproveScrapOrPr(user)) {
      throw new ForbiddenException('Only Super Admin or Production Planner can approve/reject Purchase Requests.');
    }

    const existingPr = await this.prisma.rmPurchaseRequest.findUnique({ where: { id } });
    if (!existingPr) throw new NotFoundException('Purchase Request not found');

    const allowedPrTransitions: Record<string, string[]> = {
      PENDING_APPROVAL: ['APPROVED', 'REJECTED'],
      APPROVED: ['PO_PLACED', 'REJECTED'],
      PO_PLACED: ['RECEIVED'],
      RECEIVED: [],
      REJECTED: [],
    };
    if (!(allowedPrTransitions[existingPr.status] || []).includes(status)) {
      throw new BadRequestException(`Invalid Purchase Request transition from "${existingPr.status}" to "${status}".`);
    }

    return this.prisma.rmPurchaseRequest.update({
      where: { id },
      data: {
        status,
        poNo: body.poNo?.trim() || undefined,
        supplierId: body.supplierId || undefined,
        estimatedCost: body.estimatedCost !== undefined ? Math.max(0, num(body.estimatedCost)) : undefined,
        remarks: body.remarks !== undefined ? body.remarks?.trim() || null : undefined,
        approvedById: user.id,
        approvedAt: new Date(),
      },
      include: { item: true, supplier: true, department: true, approvedBy: { select: { name: true } } },
    });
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
      case 'monthly-inward':
        return { reportType, rows: await this.listGateEntries({ date: params.date, month: params.month, year: params.year, itemId: params.itemId }) };
      case 'current-inventory':
      case 'stock-valuation':
        return { reportType, rows: await this.getInventoryOverview({ categoryId: params.categoryId, search: params.search, bucket: params.bucket }, userId) };
      case 'material-issue':
        return { reportType, rows: await this.listIssues({ itemId: params.itemId, departmentId: params.departmentId, date: params.date, month: params.month, take: 0 }) };
      case 'material-return':
        return { reportType, rows: await this.listReturns({ itemId: params.itemId, departmentId: params.departmentId, date: params.date, month: params.month }) };
      case 'iqc-status':
        return { reportType, rows: await this.listIqcQueue({ status: params.status || 'ALL', date: params.date, month: params.month, itemId: params.itemId }) };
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

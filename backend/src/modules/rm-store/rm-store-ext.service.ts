import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailAlertService } from '../notifications/email-alert.service';
import {
  buildDateFilter,
  calcDaysRemaining,
  canApproveScrapOrPr,
  canDeleteGateEntry,
  canEditIqc,
  canIssueReturn,
  canManageMasters,
  canPurchaseApprove,
  formatDocNumber,
  formatSupplierCode,
  num,
  RM_PREDEFINED_SCRAP_MATERIALS,
  RM_SUPPLIER_RESPONSE_STATUSES,
  round2,
  saveBase64Upload,
} from './rm-store.helpers';

@Injectable()
export class RmStoreExtService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RmStoreExtService.name);
  private monthlyTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly emailAlert: EmailAlertService,
  ) {}

  onModuleInit() {
    // Lightweight scheduler: checks hourly whether today is the 3rd day of the month
    // and idempotently generates the previous month's Supplier Performance Report.
    const check = async () => {
      try {
        const now = new Date();
        if (now.getDate() === 3) {
          const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
          const ym = `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}`;
          const existing = await this.prisma.rmSupplierPerformanceReport.count({ where: { reportMonth: ym } });
          if (existing === 0) {
            this.logger.log(`Auto-generating monthly Supplier Performance Report for ${ym}...`);
            await this.generateMonthlySupplierReport(ym);
          }
        }
      } catch (err: any) {
        this.logger.warn(`Monthly supplier report check failed: ${err?.message || err}`);
      }
    };
    this.monthlyTimer = setInterval(check, 60 * 60 * 1000);
    setTimeout(check, 15000);
  }

  onModuleDestroy() {
    if (this.monthlyTimer) {
      clearInterval(this.monthlyTimer);
      this.monthlyTimer = null;
    }
  }

  private async nextSeq(prefix: string, kind: 'ext' | 'ipr' | 'scrap' | 'pr', tx: any = this.prisma): Promise<string> {
    const year = new Date().getFullYear();
    const codePrefix = `${prefix}-${year}-`;
    let codes: string[] = [];
    if (kind === 'ext') {
      codes = (await tx.rmExpiryExtensionRequest.findMany({ where: { requestNo: { startsWith: codePrefix } }, select: { requestNo: true } })).map((r: any) => r.requestNo);
    } else if (kind === 'ipr') {
      codes = (await tx.rmInProcessRejection.findMany({ where: { rejectionNo: { startsWith: codePrefix } }, select: { rejectionNo: true } })).map((r: any) => r.rejectionNo);
    } else if (kind === 'scrap') {
      codes = (await tx.rmScrapRecord.findMany({ where: { scrapNo: { startsWith: codePrefix } }, select: { scrapNo: true } })).map((r: any) => r.scrapNo);
    } else {
      codes = (await tx.rmPurchaseRequest.findMany({ where: { prNo: { startsWith: codePrefix } }, select: { prNo: true } })).map((r: any) => r.prNo);
    }
    let maxSeq = 0;
    for (const c of codes) {
      const suf = String(c || '').slice(codePrefix.length);
      if (/^\d+$/.test(suf)) {
        const n = Number(suf);
        if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
      }
    }
    return formatDocNumber(prefix, maxSeq + 1, new Date(year, 0, 1));
  }

  private safeJsonArray(raw?: string | null): string[] {
    if (!raw) return [];
    try {
      const p = JSON.parse(raw);
      return Array.isArray(p) ? p : [];
    } catch {
      return [];
    }
  }

  // ── Module 2B: Admin-Only Edit/Delete on Submitted IQC Records + Audit ───
  async adminEditIqcRecord(gateEntryItemId: string, body: any, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can edit submitted IQC inspection records.');
    }
    const reason = String(body.reason || '').trim();
    if (!reason) {
      throw new BadRequestException('Modification reason is mandatory for Admin IQC edits.');
    }

    return this.prisma.$transaction(async (tx) => {
      const line = await tx.rmGateEntryItem.findUnique({ where: { id: gateEntryItemId }, include: { item: true } });
      if (!line) throw new NotFoundException('IQC record not found.');
      if (!line.isLocked && line.iqcStatus === 'PENDING') {
        throw new BadRequestException('Use normal IQC inspection submission for pending records.');
      }

      const mtcSaved = body.mtcReportFile ? saveBase64Upload(body.mtcReportFile, 'mtc', body.mtcReportFileName) : null;
      const repSaved = body.reportFile ? saveBase64Upload(body.reportFile, 'iqc', body.reportFileName) : null;
      const before = {
        qcPerformedByName: line.qcPerformedByName,
        qcPerformedContact: line.qcPerformedContact,
        iqcRemarks: line.iqcRemarks,
        iqcReportUrl: line.iqcReportUrl,
        mtcReportUrl: line.mtcReportUrl,
      };
      const nextData = {
        qcPerformedByName: body.qcPerformedByName !== undefined ? String(body.qcPerformedByName).trim() || null : line.qcPerformedByName,
        qcPerformedContact: body.qcPerformedContact !== undefined ? String(body.qcPerformedContact).trim() || null : line.qcPerformedContact,
        iqcRemarks: body.iqcRemarks !== undefined ? String(body.iqcRemarks).trim() || null : line.iqcRemarks,
        iqcReportUrl: repSaved?.url || line.iqcReportUrl,
        mtcReportUrl: mtcSaved?.url || line.mtcReportUrl,
      };

      const updated = await tx.rmGateEntryItem.update({
        where: { id: line.id },
        data: nextData,
        include: { item: true, gateEntry: true },
      });

      await tx.rmIqcAuditLog.create({
        data: {
          gateEntryItemId: line.id,
          action: 'ADMIN_EDIT',
          changesJson: JSON.stringify({ before, after: nextData }),
          reason,
          actorUserId: user.id,
          actorName: user?.name || 'Admin',
        },
      });
      await tx.rmGateEntryAuditLog.create({
        data: {
          gateEntryId: line.gateEntryId,
          gateEntryItemId: line.id,
          action: 'IQC_ADMIN_EDIT',
          fromStatus: line.overallStatus,
          toStatus: line.overallStatus,
          remarks: `Admin modified submitted IQC record. Reason: ${reason}`,
          actorUserId: user.id,
          actorName: user?.name || 'Admin',
          actorRole: 'SUPER_ADMIN',
        },
      });
      return updated;
    });
  }

  async adminDeleteIqcRecord(gateEntryItemId: string, body: any, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can delete submitted IQC records.');
    }
    const reason = String(body?.reason || '').trim();
    if (!reason) {
      throw new BadRequestException('Deletion reason is mandatory for Admin IQC delete.');
    }

    return this.prisma.$transaction(async (tx) => {
      const line = await tx.rmGateEntryItem.findUnique({
        where: { id: gateEntryItemId },
        include: { batches: true, iqcLogs: true, item: true },
      });
      if (!line) throw new NotFoundException('IQC record not found.');

      // Block deletion cleanly if linked In-Process Rejection, Expiry Extension, or Scrap exists
      const batchIds = line.batches.map((b) => b.id);
      const [iprCount, extCount, scrapCount] = await Promise.all([
        tx.rmInProcessRejection.count({
          where: {
            OR: [
              { gateEntryItemId: line.id },
              ...(batchIds.length ? [{ batchId: { in: batchIds } }] : []),
            ],
          },
        }),
        batchIds.length
          ? tx.rmExpiryExtensionRequest.count({ where: { batchId: { in: batchIds } } })
          : Promise.resolve(0),
        batchIds.length
          ? tx.rmScrapRecord.count({ where: { batchId: { in: batchIds } } })
          : Promise.resolve(0),
      ]);
      if (iprCount > 0) {
        throw new BadRequestException(
          `Cannot delete IQC record because ${iprCount} In-Process Rejection record(s) are linked to this lot.`,
        );
      }
      if (extCount > 0) {
        throw new BadRequestException(
          `Cannot delete IQC record because ${extCount} Expiry Extension request(s) are linked to this batch.`,
        );
      }
      if (scrapCount > 0 || line.batches.some((b) => (b.scrapQty || 0) > 0)) {
        throw new BadRequestException(
          'Cannot delete IQC record because material from this batch has already been moved to Scrap.',
        );
      }

      // Revert stock posted by this IQC record cleanly (only if batch qty hasn't been issued)
      for (const b of line.batches) {
        const usedQty = b.receivedQty - (b.availableQty + b.holdQty + b.rejectedQty + b.expiredQty + b.scrapQty);
        if (usedQty > 0.01) {
          throw new BadRequestException(
            `Cannot delete IQC record because batch "${b.batchNo}" already has ${round2(usedQty)} ${line.item.uom} issued/consumed.`,
          );
        }
        const bucket = await tx.rmStockBucket.findUnique({ where: { itemId: b.itemId } });
        if (bucket) {
          await tx.rmStockBucket.update({
            where: { id: bucket.id },
            data: {
              liveQty: round2(Math.max(0, bucket.liveQty - b.availableQty)),
              holdQty: round2(Math.max(0, bucket.holdQty - b.holdQty)),
              rejectedQty: round2(Math.max(0, bucket.rejectedQty - b.rejectedQty)),
              expiredQty: round2(Math.max(0, bucket.expiredQty - b.expiredQty)),
            },
          });
        }
        await tx.rmStockTransaction.deleteMany({ where: { batchId: b.id } });
        await tx.rmBatch.delete({ where: { id: b.id } });
      }
      await tx.rmIqcLog.deleteMany({ where: { gateEntryItemId: line.id } });

      await tx.rmIqcAuditLog.create({
        data: {
          gateEntryItemId: line.id,
          action: 'ADMIN_DELETE',
          changesJson: JSON.stringify({
            previousStatus: line.iqcStatus,
            approvedQty: line.iqcApprovedQty,
            rejectedQty: line.iqcRejectedQty,
            holdQty: line.iqcHoldQty,
          }),
          reason,
          actorUserId: user.id,
          actorName: user?.name || 'Admin',
        },
      });

      const updated = await tx.rmGateEntryItem.update({
        where: { id: line.id },
        data: {
          iqcStatus: 'PENDING',
          iqcApprovedQty: 0,
          iqcRejectedQty: 0,
          iqcHoldQty: 0,
          iqcRemarks: null,
          iqcReportUrl: null,
          mtcReportUrl: null,
          qcPerformedByName: null,
          qcPerformedContact: null,
          iqcInspectedAt: null,
          iqcInspectedById: null,
          finalApprovedAt: null,
          storeStockPostedAt: null,
          isLocked: false,
          overallStatus: line.purchaseApprovalStatus === 'PASS_UNDER_DEVIATION' ? 'PASS_UNDER_DEVIATION' : 'PASSED',
        },
      });

      await tx.rmGateEntryAuditLog.create({
        data: {
          gateEntryId: line.gateEntryId,
          gateEntryItemId: line.id,
          action: 'IQC_ADMIN_DELETE',
          fromStatus: line.iqcStatus,
          toStatus: 'PENDING',
          remarks: `Admin reset submitted IQC record & reverted stock. Reason: ${reason}`,
          actorUserId: user.id,
          actorName: user?.name || 'Admin',
          actorRole: 'SUPER_ADMIN',
        },
      });
      return updated;
    });
  }

  async getIqcAuditLogs(gateEntryItemId?: string) {
    return this.prisma.rmIqcAuditLog.findMany({
      where: gateEntryItemId ? { gateEntryItemId } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        gateEntryItem: {
          select: {
            batchNo: true,
            item: { select: { itemCode: true, itemName: true } },
            gateEntry: { select: { entryNo: true } },
          },
        },
      },
    });
  }

  // ── Module 5: Expiry Date Extension Validation Workflow ──────────────────
  async listExpiryExtensions(status?: string) {
    return this.prisma.rmExpiryExtensionRequest.findMany({
      where: status && status !== 'ALL' ? { status: status.toUpperCase() } : {},
      orderBy: { createdAt: 'desc' },
      include: {
        item: { select: { id: true, itemCode: true, itemName: true, uom: true } },
        batch: { select: { id: true, batchNo: true, expiryDate: true, availableQty: true, expiredQty: true, status: true } },
        approvedByUser: { select: { name: true, email: true } },
      },
    });
  }

  async createExpiryExtension(body: any, user: any) {
    if (!canManageMasters(user) && !canEditIqc(user)) {
      throw new ForbiddenException('Insufficient permissions to submit Expiry Extension request.');
    }
    const requestedDays = Math.round(num(body.requestedDays));
    if (requestedDays <= 0) throw new BadRequestException('Extension period (days) must be greater than zero.');
    const requiredFields = ['reason', 'justification', 'requestedByName', 'validationPerformedBy', 'impactAssessment', 'cftMembers'];
    for (const f of requiredFields) {
      if (!String(body[f] || '').trim()) {
        throw new BadRequestException(`${f} is mandatory in the Expiry Extension Validation Form.`);
      }
    }

    const batch = await this.prisma.rmBatch.findUnique({ where: { id: body.batchId }, include: { item: true } });
    if (!batch) throw new NotFoundException('Batch not found.');
    if (!batch.expiryDate) throw new BadRequestException('Selected batch does not have an expiry date to extend.');
    if (batch.status === 'SCRAP' || (batch.availableQty <= 0 && batch.expiredQty <= 0)) {
      throw new BadRequestException('Cannot request expiry extension for an empty, depleted, or scrapped batch.');
    }

    const requestNo = await this.nextSeq('EXT', 'ext');
    return this.prisma.rmExpiryExtensionRequest.create({
      data: {
        requestNo,
        batchId: batch.id,
        itemId: batch.itemId,
        originalExpiryDate: batch.expiryDate,
        requestedDays,
        reason: String(body.reason).trim(),
        justification: String(body.justification).trim(),
        requestedByName: String(body.requestedByName).trim(),
        validationPerformedBy: String(body.validationPerformedBy).trim(),
        approvedByName: body.approvedByName?.trim() || null,
        impactAssessment: String(body.impactAssessment).trim(),
        cftMembers: String(body.cftMembers).trim(),
        status: 'PENDING',
      },
      include: { item: true, batch: true },
    });
  }

  async decideExpiryExtension(id: string, body: any, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) has authority to approve or reject Expiry Date Extensions.');
    }
    const decision = String(body.decision || '').toUpperCase();
    if (!['APPROVED', 'REJECTED'].includes(decision)) {
      throw new BadRequestException('decision must be APPROVED or REJECTED.');
    }

    return this.prisma.$transaction(async (tx) => {
      const req = await tx.rmExpiryExtensionRequest.findUnique({ where: { id }, include: { batch: true, item: true } });
      if (!req) throw new NotFoundException('Expiry Extension request not found.');
      if (req.status !== 'PENDING') {
        throw new BadRequestException(`Extension request is already "${req.status}".`);
      }

      if (decision === 'REJECTED') {
        return tx.rmExpiryExtensionRequest.update({
          where: { id },
          data: {
            status: 'REJECTED',
            adminDecisionRemark: body.adminDecisionRemark?.trim() || null,
            approvedByUserId: user.id,
            approvedByName: user?.name || 'Admin',
            approvedAt: new Date(),
          },
          include: { item: true, batch: true },
        });
      }

      // Apply approved extension strictly after Admin approval
      const revised = new Date(req.originalExpiryDate.getTime() + req.requestedDays * 24 * 60 * 60 * 1000);
      const daysLeft = calcDaysRemaining(revised);
      const restoreToLive = req.batch.status === 'EXPIRED' && req.batch.expiredQty > 0 && daysLeft !== null && daysLeft >= 0;

      if (restoreToLive) {
        const moveQty = round2(req.batch.expiredQty);
        const bucket = await tx.rmStockBucket.findUnique({ where: { itemId: req.itemId } });
        await tx.rmBatch.update({
          where: { id: req.batchId },
          data: {
            expiryDate: revised,
            expiredQty: 0,
            availableQty: round2(req.batch.availableQty + moveQty),
            status: 'LIVE',
          },
        });
        if (bucket) {
          await tx.rmStockBucket.update({
            where: { id: bucket.id },
            data: {
              expiredQty: round2(Math.max(0, bucket.expiredQty - moveQty)),
              liveQty: round2(bucket.liveQty + moveQty),
            },
          });
        }
        await tx.rmStockTransaction.create({
          data: {
            itemId: req.itemId,
            batchId: req.batchId,
            txType: 'EXPIRY_EXTENSION_RESTORE',
            bucket: 'LIVE',
            direction: 'IN',
            qty: moveQty,
            unitCost: req.batch.unitCost,
            totalValue: round2(moveQty * req.batch.unitCost),
            balanceAfter: bucket ? round2(bucket.liveQty + moveQty) : moveQty,
            sourceType: 'EXPIRY_EXTENSION',
            sourceRef: req.requestNo,
            remarks: `Expiry extended by ${req.requestedDays}d → ${revised.toISOString().slice(0, 10)}. Justification: ${req.justification}`,
            createdById: user.id,
          },
        });
      } else {
        await tx.rmBatch.update({
          where: { id: req.batchId },
          data: { expiryDate: revised },
        });
      }

      return tx.rmExpiryExtensionRequest.update({
        where: { id },
        data: {
          status: 'APPROVED',
          revisedExpiryDate: revised,
          adminDecisionRemark: body.adminDecisionRemark?.trim() || null,
          approvedByUserId: user.id,
          approvedByName: user?.name || 'Admin',
          approvedAt: new Date(),
        },
        include: { item: true, batch: true },
      });
    });
  }

  // ── Module 6: Predefined 15 Scrap Materials + Expired Store Materials ────
  async getEligibleExpiredBatchesForScrap() {
    const now = new Date();
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    return this.prisma.rmBatch.findMany({
      where: {
        OR: [
          { expiredQty: { gt: 0 } },
          { expiryDate: { lt: todayUtc }, availableQty: { gt: 0 } },
        ],
      },
      orderBy: { expiryDate: 'asc' },
      include: {
        item: { select: { id: true, itemCode: true, itemName: true, uom: true, category: { select: { code: true, name: true } } } },
      },
    });
  }

  async listExtendedScraps(params: {
    date?: string;
    dateFrom?: string;
    dateTo?: string;
    month?: string;
    status?: string;
    scrapMaterialName?: string;
    scrapProcess?: string;
    purchasingBusinessName?: string;
    scrapNo?: string;
  }) {
    const where: any = {};
    const dt = buildDateFilter(params);
    if (dt) where.createdAt = dt;
    if (params.status && params.status !== 'ALL') where.status = params.status.toUpperCase();
    if (params.scrapMaterialName) where.scrapMaterialName = { contains: params.scrapMaterialName.trim(), mode: 'insensitive' };
    if (params.scrapProcess) where.scrapProcess = { contains: params.scrapProcess.trim(), mode: 'insensitive' };
    if (params.purchasingBusinessName) where.purchasingBusinessName = { contains: params.purchasingBusinessName.trim(), mode: 'insensitive' };
    if (params.scrapNo) where.scrapNo = { contains: params.scrapNo.trim(), mode: 'insensitive' };

    const rows = await this.prisma.rmScrapRecord.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        item: { select: { itemCode: true, itemName: true, uom: true, category: { select: { code: true, name: true } } } },
        batch: { select: { batchNo: true, expiryDate: true } },
        department: { select: { name: true } },
        requestedBy: { select: { name: true } },
        approvedBy: { select: { name: true } },
      },
    });
    return rows.map((r) => ({ ...r, photoUrls: this.safeJsonArray(r.photoUrlsJson) }));
  }

  async createExtendedScrap(body: any, user: any) {
    if (!canIssueReturn(user)) {
      throw new ForbiddenException('Only Store Team or Super Admin can create scrap entries.');
    }
    const mode = String(body.entryMode || (body.batchId ? 'EXPIRED' : 'PREDEFINED')).toUpperCase();
    const qty = round2(num(body.qty));
    if (qty <= 0) throw new BadRequestException('Scrap Quantity must be greater than zero.');
    const pricePerUnit = Math.max(0, num(body.pricePerUnit));
    const photosRaw: any[] = Array.isArray(body.photos) ? body.photos : [];
    const photoUrls: string[] = [];
    for (const p of photosRaw.slice(0, 6)) {
      const saved = saveBase64Upload(typeof p === 'string' ? p : p?.data, 'scrap', typeof p === 'object' ? p?.fileName : undefined);
      if (saved) photoUrls.push(saved.url);
    }
    if (photoUrls.length < 2) {
      throw new BadRequestException('Minimum two (2) scrap photographs must be uploaded.');
    }

    const scrapProcess = String(body.scrapProcess || '').trim();
    const scrapGivenTo = String(body.scrapGivenTo || '').trim();
    const purchasingBusinessName = String(body.purchasingBusinessName || '').trim();
    const contactNumber = String(body.contactNumber || '').trim();
    const scrapGivenBy = String(body.scrapGivenBy || user?.name || '').trim();
    if (!scrapProcess || !scrapGivenTo || !purchasingBusinessName || !contactNumber || !scrapGivenBy) {
      throw new BadRequestException('Scrap Process, Scrap Given To, Purchasing Business Name, Contact Number, and Scrap Given By are mandatory.');
    }

    return this.prisma.$transaction(async (tx) => {
      const scrapNo = await this.nextSeq('SCR', 'scrap', tx);

      if (mode === 'PREDEFINED') {
        const scrapMaterialName = String(body.scrapMaterialName || '').trim();
        if (!RM_PREDEFINED_SCRAP_MATERIALS.includes(scrapMaterialName as any)) {
          throw new BadRequestException('Please select a valid material from the predefined scrap material list.');
        }
        const unit = String(body.unit || 'KG').trim();
        const rec = await tx.rmScrapRecord.create({
          data: {
            scrapNo,
            itemId: null,
            batchId: null,
            isPredefinedScrap: true,
            scrapMaterialName,
            scrapProcess,
            sourceBucket: 'PREDEFINED',
            scrapCategory: 'Predefined Scrap',
            qty,
            unit,
            pricePerUnit,
            totalValue: round2(qty * pricePerUnit),
            scrapGivenTo,
            purchasingBusinessName,
            contactNumber,
            scrapGivenBy,
            photoUrlsJson: JSON.stringify(photoUrls),
            reason: String(body.remarks || scrapMaterialName).trim(),
            remarks: body.remarks?.trim() || null,
            status: 'PENDING_APPROVAL',
            requestedById: user.id,
          },
        });
        return { ...rec, photoUrls };
      }

      // EXPIRED store material batch
      const batch = await tx.rmBatch.findUnique({ where: { id: body.batchId }, include: { item: true } });
      if (!batch) throw new NotFoundException('Expired batch not found.');
      const availExp = round2(batch.expiredQty > 0 ? batch.expiredQty : (calcDaysRemaining(batch.expiryDate) ?? 0) < 0 ? batch.availableQty : 0);
      if (availExp < qty) {
        throw new BadRequestException(`Insufficient expired quantity on batch ${batch.batchNo}. Eligible: ${availExp} ${batch.item.uom}.`);
      }

      const bucket = await tx.rmStockBucket.findUnique({ where: { itemId: batch.itemId } });
      const deductFromExp = Math.min(qty, batch.expiredQty);
      const deductFromAvail = round2(qty - deductFromExp);
      await tx.rmBatch.update({
        where: { id: batch.id },
        data: {
          expiredQty: round2(Math.max(0, batch.expiredQty - deductFromExp)),
          availableQty: round2(Math.max(0, batch.availableQty - deductFromAvail)),
          scrapQty: round2(batch.scrapQty + qty),
          status: batch.expiredQty - deductFromExp <= 0 && batch.availableQty - deductFromAvail <= 0 ? 'SCRAP' : batch.status,
        },
      });
      if (bucket) {
        await tx.rmStockBucket.update({
          where: { id: bucket.id },
          data: {
            expiredQty: round2(Math.max(0, bucket.expiredQty - deductFromExp)),
            liveQty: round2(Math.max(0, bucket.liveQty - deductFromAvail)),
            scrapQty: round2(bucket.scrapQty + qty),
          },
        });
      }

      const rec = await tx.rmScrapRecord.create({
        data: {
          scrapNo,
          itemId: batch.itemId,
          batchId: batch.id,
          isPredefinedScrap: false,
          scrapMaterialName: `${batch.item.itemCode} — ${batch.item.itemName} (Expired)`,
          scrapProcess,
          sourceBucket: 'EXPIRED',
          scrapCategory: 'Expired Store Material',
          qty,
          unit: String(body.unit || batch.item.uom).trim(),
          pricePerUnit,
          totalValue: round2(qty * pricePerUnit),
          scrapGivenTo,
          purchasingBusinessName,
          contactNumber,
          scrapGivenBy,
          photoUrlsJson: JSON.stringify(photoUrls),
          reason: String(body.remarks || `Expired batch ${batch.batchNo}`).trim(),
          remarks: body.remarks?.trim() || null,
          status: 'PENDING_APPROVAL',
          requestedById: user.id,
        },
        include: { item: true, batch: true },
      });

      await tx.rmStockTransaction.create({
        data: {
          itemId: batch.itemId,
          batchId: batch.id,
          txType: 'SCRAP_OUT',
          bucket: 'EXPIRED',
          direction: 'OUT',
          qty,
          unitCost: pricePerUnit || batch.unitCost,
          totalValue: round2(qty * (pricePerUnit || batch.unitCost)),
          balanceAfter: bucket ? round2(Math.max(0, bucket.expiredQty - deductFromExp)) : 0,
          sourceType: 'SCRAP',
          sourceRef: scrapNo,
          remarks: `Expired material scrapped (${batch.batchNo})`,
          createdById: user.id,
        },
      });
      return { ...rec, photoUrls };
    });
  }

  // ── Module 8: In-Process Rejection + Supplier Email + CAPA Portal ────────
  async listInProcessRejections(params: { itemId?: string; supplierId?: string; status?: string }) {
    const where: any = {};
    if (params.itemId) where.itemId = params.itemId;
    if (params.supplierId) where.supplierId = params.supplierId;
    if (params.status && params.status !== 'ALL') where.supplierResponseStatus = params.status.toUpperCase();

    return this.prisma.rmInProcessRejection.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        item: { select: { id: true, itemCode: true, itemName: true, uom: true } },
        supplier: { select: { id: true, supplierCode: true, name: true, email: true, phone: true } },
        batch: { select: { id: true, batchNo: true, receivedQty: true } },
        gateEntryItem: { select: { id: true, batchNo: true, receivedQty: true, gateEntry: { select: { entryNo: true } } } },
      },
    });
  }

  async createInProcessRejection(body: any, user: any, origin?: string) {
    if (!canEditIqc(user) && !canManageMasters(user)) {
      throw new ForbiddenException('Only IQC, Store, or Super Admin can record In-Process Rejections.');
    }
    const rejectedQty = round2(num(body.rejectedQty));
    if (rejectedQty <= 0) throw new BadRequestException('Total Rejected Quantity must be greater than zero.');
    const rejectionDetails = String(body.rejectionDetails || '').trim();
    const poorQualityDetails = String(body.poorQualityDetails || '').trim();
    const updatedByName = String(body.updatedByName || user?.name || '').trim();
    const detectedAtProcess = String(body.detectedAtProcess || '').trim();
    if (!rejectionDetails || !poorQualityDetails || !updatedByName || !detectedAtProcess) {
      throw new BadRequestException('Rejection Details, Poor Quality Details, Updated By, and Detected at Process are mandatory.');
    }

    const batch = body.batchId
      ? await this.prisma.rmBatch.findUnique({ where: { id: body.batchId }, include: { item: true, gateEntry: { include: { supplier: true } }, gateEntryItem: true } })
      : null;
    const itemId = batch?.itemId || body.itemId;
    const item = batch?.item || (await this.prisma.rmItem.findUnique({ where: { id: itemId } }));
    if (!item) throw new NotFoundException('Material item not found.');

    const supplierId = batch?.gateEntry?.supplierId || body.supplierId || item.preferredSupplierId || null;
    const supplier = supplierId ? await this.prisma.rmSupplier.findUnique({ where: { id: supplierId } }) : null;
    const lotBatchNo = String(batch?.batchNo || body.lotBatchNo || '').trim();
    if (!lotBatchNo) throw new BadRequestException('Lot / Batch reference is required.');

    const totalReceivedQty = round2(batch?.receivedQty || num(body.totalReceivedQty));
    if (totalReceivedQty <= 0) throw new BadRequestException('Original lot received quantity must be greater than zero.');

    const created = await this.prisma.$transaction(async (tx) => {
      const prev = await tx.rmInProcessRejection.aggregate({
        where: { itemId: item.id, lotBatchNo },
        _sum: { rejectedQty: true },
      });
      const cumulativeRejectedQty = round2((prev._sum.rejectedQty || 0) + rejectedQty);
      const rejectionPct = round2((cumulativeRejectedQty / totalReceivedQty) * 100);
      const rejectionNo = await this.nextSeq('IPR', 'ipr', tx);
      const token = crypto.randomBytes(20).toString('hex');

      const rec = await tx.rmInProcessRejection.create({
        data: {
          rejectionNo,
          gateEntryItemId: batch?.gateEntryItemId || body.gateEntryItemId || null,
          batchId: batch?.id || null,
          itemId: item.id,
          supplierId: supplier?.id || null,
          lotBatchNo,
          totalReceivedQty,
          rejectedQty,
          cumulativeRejectedQty,
          rejectionPct,
          rejectionDetails,
          poorQualityDetails,
          updatedByName,
          detectedAtProcess,
          supplierResponseToken: token,
          supplierResponseStatus: 'RESPONSE_PENDING',
          emailRecipient: supplier?.email || null,
          createdById: user.id,
        },
        include: { item: true, supplier: true },
      });

      const targetGeItemId = batch?.gateEntryItemId || body.gateEntryItemId || null;
      if (targetGeItemId) {
        const geAgg = await tx.rmInProcessRejection.aggregate({
          where: { gateEntryItemId: targetGeItemId },
          _sum: { rejectedQty: true },
        });
        await tx.rmGateEntryItem.update({
          where: { id: targetGeItemId },
          data: { inProcessRejectedQty: round2(geAgg._sum.rejectedQty || cumulativeRejectedQty) },
        });
      }
      return rec;
    });

    const baseUrl =
      origin && /^https?:\/\/[^/\s]+$/i.test(origin.trim())
        ? origin.trim().replace(/\/+$/, '')
        : 'https://rfgenix.com';
    const responseLink = `${baseUrl}/supplier-response/${created.supplierResponseToken}`;

    // Send automatic email notification to supplier (graceful if SMTP unconfigured)
    let emailResult: any = { sent: false, reason: 'No supplier email registered' };
    if (supplier?.email) {
      const html = `
        <div style="font-family:Inter,Arial,sans-serif;max-width:640px;margin:auto;border:1px solid #e2e8f0;border-radius:10px;padding:24px;color:#0f172a">
          <h2 style="margin:0 0 8px;color:#b91c1c">R.F. Electrotech — In-Process Rejection Notice (${created.rejectionNo})</h2>
          <p style="font-size:13px;color:#475569">Dear ${supplier.name}, a quality issue was recorded against your supplied material lot.</p>
          <table style="width:100%;font-size:13px;border-collapse:collapse;margin:16px 0">
            <tr><td style="padding:6px;border:1px solid #e2e8f0"><strong>Material</strong></td><td style="padding:6px;border:1px solid #e2e8f0">${item.itemCode} — ${item.itemName}</td></tr>
            <tr><td style="padding:6px;border:1px solid #e2e8f0"><strong>Lot / Batch No</strong></td><td style="padding:6px;border:1px solid #e2e8f0">${lotBatchNo}</td></tr>
            <tr><td style="padding:6px;border:1px solid #e2e8f0"><strong>Received / Rejected</strong></td><td style="padding:6px;border:1px solid #e2e8f0">${totalReceivedQty} / ${created.cumulativeRejectedQty} ${item.uom} (<strong>${created.rejectionPct}%</strong>)</td></tr>
            <tr><td style="padding:6px;border:1px solid #e2e8f0"><strong>Detected Process</strong></td><td style="padding:6px;border:1px solid #e2e8f0">${detectedAtProcess}</td></tr>
            <tr><td style="padding:6px;border:1px solid #e2e8f0"><strong>Rejection Details</strong></td><td style="padding:6px;border:1px solid #e2e8f0">${rejectionDetails}</td></tr>
            <tr><td style="padding:6px;border:1px solid #e2e8f0"><strong>Poor Quality Details</strong></td><td style="padding:6px;border:1px solid #e2e8f0">${poorQualityDetails}</td></tr>
          </table>
          <p style="margin:20px 0">
            <a href="${responseLink}" style="display:inline-block;background:#0f172a;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">Submit Corrective &amp; Preventive Action (CAPA)</a>
          </p>
          <p style="font-size:11px;color:#64748b">Direct link: ${responseLink}</p>
        </div>
      `;
      const res = await this.emailAlert.sendMailSafe({
        to: [supplier.email],
        subject: `In-Process Rejection Alert: ${created.rejectionNo} — ${item.itemCode} (${created.rejectionPct}%)`,
        html,
        text: `In-Process Rejection ${created.rejectionNo}\nMaterial: ${item.itemCode} - ${item.itemName}\nLot: ${lotBatchNo}\nRejected: ${created.cumulativeRejectedQty}/${totalReceivedQty} (${created.rejectionPct}%)\nProcess: ${detectedAtProcess}\nDetails: ${rejectionDetails}\nQuality: ${poorQualityDetails}\nSubmit CAPA response: ${responseLink}`,
      });
      emailResult = res;
      if (res.sent) {
        await this.prisma.rmInProcessRejection.update({ where: { id: created.id }, data: { emailSentAt: new Date() } });
      }
    }

    return { ...created, responseLink, emailResult };
  }

  async updateRejectionReviewStatus(id: string, body: any, user: any) {
    if (!canEditIqc(user) && !canApproveScrapOrPr(user)) {
      throw new ForbiddenException('Insufficient permissions to review supplier CAPA response.');
    }
    const status = String(body.supplierResponseStatus || '').toUpperCase();
    if (!RM_SUPPLIER_RESPONSE_STATUSES.includes(status as any)) {
      throw new BadRequestException(`Invalid status. Allowed: ${RM_SUPPLIER_RESPONSE_STATUSES.join(', ')}`);
    }
    return this.prisma.rmInProcessRejection.update({
      where: { id },
      data: { supplierResponseStatus: status, reviewRemarks: body.reviewRemarks?.trim() || null },
      include: { item: true, supplier: true },
    });
  }

  async getPublicSupplierResponse(token: string) {
    const rec = await this.prisma.rmInProcessRejection.findUnique({
      where: { supplierResponseToken: token },
      include: {
        item: { select: { itemCode: true, itemName: true, uom: true } },
        supplier: { select: { supplierCode: true, name: true, email: true, phone: true } },
      },
    });
    if (!rec) throw new NotFoundException('Invalid or expired Supplier Response link.');
    return rec;
  }

  async submitPublicSupplierResponse(token: string, body: any) {
    const rec = await this.prisma.rmInProcessRejection.findUnique({ where: { supplierResponseToken: token } });
    if (!rec) throw new NotFoundException('Invalid or expired Supplier Response link.');
    if (rec.supplierResponseStatus === 'ACCEPTED') {
      throw new BadRequestException('This CAPA response has already been accepted and locked by the Quality Team.');
    }
    const explanation = String(body.supplierExplanation || '').trim();
    const corrective = String(body.supplierCorrectiveAction || '').trim();
    const preventive = String(body.supplierPreventiveAction || '').trim();
    if (!explanation || !corrective || !preventive) {
      throw new BadRequestException('Explanation, Corrective Action, and Preventive Action are all mandatory.');
    }
    return this.prisma.rmInProcessRejection.update({
      where: { id: rec.id },
      data: {
        supplierExplanation: explanation,
        supplierCorrectiveAction: corrective,
        supplierPreventiveAction: preventive,
        supplierResponseStatus: 'RESPONSE_RECEIVED',
        supplierRespondedAt: new Date(),
      },
      include: {
        item: { select: { itemCode: true, itemName: true, uom: true } },
        supplier: { select: { supplierCode: true, name: true } },
      },
    });
  }

  // ── Module 9: Supplier Registration, RSUP/ASUP/BSUP, Certs & Scoring ─────
  private async nextSupplierSerial(): Promise<number> {
    const max = await this.prisma.rmSupplier.aggregate({ _max: { serialNo: true } });
    const count = await this.prisma.rmSupplier.count();
    return Math.max(max._max.serialNo || 0, count) + 1;
  }

  async registerSupplier(body: any, user: any) {
    if (!canManageMasters(user) && !canPurchaseApprove(user)) {
      throw new ForbiddenException('Insufficient permissions to register a supplier.');
    }
    const name = String(body.name || '').trim();
    if (!name) throw new BadRequestException('Supplier Name is required.');

    const year = new Date().getFullYear();
    const serialNo = await this.nextSupplierSerial();
    const supplierCode = formatSupplierCode('RSUP', year, serialNo);

    const saveCert = (data: any, fname?: string) => (data ? saveBase64Upload(data, 'certs', fname)?.url || null : null);
    const parseDate = (v: any, label: string) => {
      if (!v) return null;
      const d = new Date(v);
      if (isNaN(d.getTime())) throw new BadRequestException(`Invalid ${label} expiry date.`);
      return d;
    };
    const itemIds: string[] = Array.isArray(body.suppliedItemIds) ? body.suppliedItemIds.filter(Boolean) : [];

    return this.prisma.$transaction(async (tx) => {
      const sup = await tx.rmSupplier.create({
        data: {
          supplierCode,
          serialNo,
          registrationYear: year,
          approvalStatus: 'RSUP',
          name,
          contactPerson: body.contactPerson?.trim() || null,
          phone: body.phone?.trim() || null,
          email: body.email?.trim() || null,
          gstNo: body.gstNo?.trim().toUpperCase() || null,
          msmeNo: body.msmeNo?.trim().toUpperCase() || null,
          address: body.address?.trim() || null,
          gstCertUrl: saveCert(body.gstCertFile, body.gstCertFileName),
          msmeCertUrl: saveCert(body.msmeCertFile, body.msmeCertFileName),
          isoCertUrl: saveCert(body.isoCertFile, body.isoCertFileName),
          isoExpiryDate: parseDate(body.isoExpiryDate, 'ISO'),
          emsCertUrl: saveCert(body.emsCertFile, body.emsCertFileName),
          emsExpiryDate: parseDate(body.emsExpiryDate, 'EMS'),
          iatfCertUrl: saveCert(body.iatfCertFile, body.iatfCertFileName),
          iatfExpiryDate: parseDate(body.iatfExpiryDate, 'IATF'),
          rohsCertUrl: saveCert(body.rohsCertFile, body.rohsCertFileName),
          rohsExpiryDate: parseDate(body.rohsExpiryDate, 'RoHS'),
          reachCertUrl: saveCert(body.reachCertFile, body.reachCertFileName),
          reachExpiryDate: parseDate(body.reachExpiryDate, 'REACH'),
          isActive: true,
        },
      });
      if (itemIds.length > 0) {
        await tx.rmSupplierItem.createMany({
          data: Array.from(new Set(itemIds)).map((itemId) => ({ supplierId: sup.id, itemId })),
          skipDuplicates: true,
        });
      }
      return sup;
    });
  }

  async approveSupplier(id: string, body: any, user: any) {
    if (!canDeleteGateEntry(user) && !canPurchaseApprove(user)) {
      throw new ForbiddenException('Only Admin or Purchase Officer can approve suppliers.');
    }
    const sup = await this.prisma.rmSupplier.findUnique({ where: { id } });
    if (!sup) throw new NotFoundException('Supplier not found.');
    if (sup.approvalStatus !== 'RSUP') {
      throw new BadRequestException(`Supplier is already in "${sup.approvalStatus}" status.`);
    }
    const reportSaved = body.approvedSupplierReportFile
      ? saveBase64Upload(body.approvedSupplierReportFile, 'supplier-reports', body.approvedSupplierReportFileName)
      : null;
    const reportUrl = reportSaved?.url || sup.approvedSupplierReportUrl;
    if (!reportUrl) {
      throw new BadRequestException('Approved Supplier Report attachment is required before approval.');
    }
    const approvalYear = new Date().getFullYear();
    const serial = sup.serialNo || (await this.nextSupplierSerial());
    const nextCode = formatSupplierCode('ASUP', approvalYear, serial);

    return this.prisma.rmSupplier.update({
      where: { id },
      data: {
        supplierCode: nextCode,
        serialNo: serial,
        approvalYear,
        approvalStatus: 'ASUP',
        approvedSupplierReportUrl: reportUrl,
        approvedAt: new Date(),
        approvedById: user.id,
        isActive: true,
      },
    });
  }

  async blockSupplier(id: string, body: any, user: any) {
    if (!canDeleteGateEntry(user) && !canPurchaseApprove(user)) {
      throw new ForbiddenException('Only Admin or Purchase Officer can block suppliers.');
    }
    const reason = String(body.reason || '').trim();
    if (!reason) throw new BadRequestException('Block reason is mandatory.');
    const sup = await this.prisma.rmSupplier.findUnique({ where: { id } });
    if (!sup) throw new NotFoundException('Supplier not found.');
    const yr = sup.approvalYear || sup.registrationYear || new Date().getFullYear();
    const serial = sup.serialNo || (await this.nextSupplierSerial());
    const nextCode = formatSupplierCode('BSUP', yr, serial);

    return this.prisma.rmSupplier.update({
      where: { id },
      data: {
        supplierCode: nextCode,
        serialNo: serial,
        approvalStatus: 'BSUP',
        blockReason: reason,
        blockedAt: new Date(),
        blockedById: user.id,
        isActive: false,
      },
    });
  }

  async unblockSupplier(id: string, body: any, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can unblock a blocked supplier.');
    }
    const sup = await this.prisma.rmSupplier.findUnique({ where: { id } });
    if (!sup) throw new NotFoundException('Supplier not found.');
    if (sup.approvalStatus !== 'BSUP') throw new BadRequestException('Supplier is not blocked.');
    const yr = sup.approvalYear || sup.registrationYear || new Date().getFullYear();
    const serial = sup.serialNo || (await this.nextSupplierSerial());
    const nextCode = formatSupplierCode('ASUP', yr, serial);

    return this.prisma.rmSupplier.update({
      where: { id },
      data: {
        supplierCode: nextCode,
        serialNo: serial,
        approvalStatus: 'ASUP',
        unblockRemark: String(body.remark || '').trim() || 'Unblocked by Admin',
        isActive: true,
      },
    });
  }

  async getScoreConfigs() {
    return this.prisma.rmSupplierScoreConfig.findMany({ orderBy: { paramKey: 'asc' } });
  }

  async updateScoreConfigs(body: any, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin can update Supplier Performance scoring weightages.');
    }
    const items: Array<{ paramKey: string; weightPct: number }> = Array.isArray(body.weights) ? body.weights : [];
    const total = items.reduce((s, w) => s + Math.max(0, num(w.weightPct)), 0);
    if (Math.abs(total - 100) > 0.01) {
      throw new BadRequestException(`Total scoring weightage must equal 100% (currently ${round2(total)}%).`);
    }
    for (const w of items) {
      await this.prisma.rmSupplierScoreConfig.update({
        where: { paramKey: w.paramKey },
        data: { weightPct: Math.max(0, num(w.weightPct)) },
      });
    }
    return this.getScoreConfigs();
  }

  async generateMonthlySupplierReport(reportMonth?: string, user?: any) {
    if (user && !canManageMasters(user) && !canPurchaseApprove(user)) {
      throw new ForbiddenException('Insufficient permissions to manually generate Supplier Performance Reports.');
    }
    const now = new Date();
    const targetMonth =
      reportMonth && /^\d{4}-\d{2}$/.test(reportMonth)
        ? reportMonth
        : (() => {
            const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
            return `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, '0')}`;
          })();
    const [y, m] = targetMonth.split('-').map(Number);
    const start = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0));
    const end = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999));

    const [suppliers, weights] = await Promise.all([
      this.prisma.rmSupplier.findMany({ where: { approvalStatus: { in: ['ASUP', 'BSUP'] } } }),
      this.prisma.rmSupplierScoreConfig.findMany(),
    ]);
    const wMap = new Map(weights.map((w) => [w.paramKey, w.weightPct]));
    const w = (k: string) => wMap.get(k) ?? 0;

    const generated: any[] = [];
    for (const sup of suppliers) {
      const [gates, iprs, prs] = await Promise.all([
        this.prisma.rmGateEntry.findMany({
          where: { supplierId: sup.id, createdAt: { gte: start, lte: end } },
          include: { items: true },
        }),
        this.prisma.rmInProcessRejection.findMany({
          where: { supplierId: sup.id, createdAt: { gte: start, lte: end } },
        }),
        this.prisma.rmPurchaseRequest.findMany({
          where: { supplierId: sup.id, createdAt: { gte: start, lte: end } },
        }),
      ]);

      const lines = gates.flatMap((g) => g.items);
      const lotsReceived = lines.length;
      const lotsAccepted = lines.filter((l) => l.overallStatus === 'PASSED' || l.overallStatus === 'PASS_UNDER_DEVIATION').length;
      const lotAcceptanceRate = lotsReceived > 0 ? round2((lotsAccepted / lotsReceived) * 100) : 100;

      const qtyReceived = round2(lines.reduce((s, l) => s + (l.storeVerifiedQty ?? l.receivedQty ?? 0), 0));
      const qtyRejected = round2(lines.reduce((s, l) => s + (l.iqcRejectedQty || 0) + (l.inProcessRejectedQty || 0), 0));
      const rejectionPct = qtyReceived > 0 ? round2((qtyRejected / qtyReceived) * 100) : 0;

      const hasIsoValid = Boolean(sup.isoCertUrl && (!sup.isoExpiryDate || sup.isoExpiryDate >= end));
      const hasIatfValid = Boolean(sup.iatfCertUrl && (!sup.iatfExpiryDate || sup.iatfExpiryDate >= end));
      const certScorePct = hasIsoValid && hasIatfValid ? 100 : hasIsoValid || hasIatfValid ? 50 : 0;

      const fieldFailuresCount = iprs.length;
      const fieldFailureScorePct = Math.max(0, 100 - fieldFailuresCount * 20);

      const qtyOrdered = round2(prs.reduce((s, r) => s + (r.orderedQty || r.requestedQty || 0), 0));
      const shortQty = round2(Math.max(0, qtyOrdered - qtyReceived));
      const shortSupplyPct = qtyOrdered > 0 ? round2((shortQty / qtyOrdered) * 100) : 0;

      const issuesRaised = iprs.length;
      const responsesReceived = iprs.filter((i) => i.supplierRespondedAt !== null).length;
      const responsesPending = issuesRaised - responsesReceived;
      const responseTimes = iprs
        .filter((i) => i.supplierRespondedAt)
        .map((i) => (i.supplierRespondedAt!.getTime() - i.createdAt.getTime()) / (1000 * 60 * 60));
      const avgResponseHours = responseTimes.length > 0 ? round2(responseTimes.reduce((a, b) => a + b, 0) / responseTimes.length) : null;
      const responseRatePct = issuesRaised > 0 ? round2((responsesReceived / issuesRaised) * 100) : 100;

      const iqcLines = lines.filter((l) => l.routingType === 'IQC');
      const deliveriesApplicable = iqcLines.length;
      const mtcSubmitted = iqcLines.filter((l) => Boolean(l.mtcReportUrl)).length;
      const mtcMissing = deliveriesApplicable - mtcSubmitted;
      const mtcCompliancePct = deliveriesApplicable > 0 ? round2((mtcSubmitted / deliveriesApplicable) * 100) : 100;

      const scores = {
        lot_acceptance_rate: round2((lotAcceptanceRate / 100) * w('lot_acceptance_rate')),
        rejection_pct: round2((Math.max(0, 100 - rejectionPct) / 100) * w('rejection_pct')),
        iso_iatf_cert: round2((certScorePct / 100) * w('iso_iatf_cert')),
        field_failure: round2((fieldFailureScorePct / 100) * w('field_failure')),
        short_quantity: round2((Math.max(0, 100 - shortSupplyPct) / 100) * w('short_quantity')),
        response_rate: round2((responseRatePct / 100) * w('response_rate')),
        mtc_submission: round2((mtcCompliancePct / 100) * w('mtc_submission')),
      };
      const totalScore = round2(Object.values(scores).reduce((a, b) => a + b, 0));

      const rec = await this.prisma.rmSupplierPerformanceReport.upsert({
        where: { supplierId_reportMonth: { supplierId: sup.id, reportMonth: targetMonth } },
        update: {
          lotsReceived, lotsAccepted, lotAcceptanceRate, qtyReceived, qtyRejected, rejectionPct,
          hasIsoValid, hasIatfValid, certScorePct, fieldFailuresCount, qtyOrdered, shortQty, shortSupplyPct,
          issuesRaised, responsesReceived, responsesPending, avgResponseHours, responseRatePct,
          deliveriesApplicable, mtcSubmitted, mtcMissing, mtcCompliancePct,
          parameterScoresJson: JSON.stringify(scores), totalScore, generatedAt: new Date(),
        },
        create: {
          supplierId: sup.id, reportMonth: targetMonth,
          lotsReceived, lotsAccepted, lotAcceptanceRate, qtyReceived, qtyRejected, rejectionPct,
          hasIsoValid, hasIatfValid, certScorePct, fieldFailuresCount, qtyOrdered, shortQty, shortSupplyPct,
          issuesRaised, responsesReceived, responsesPending, avgResponseHours, responseRatePct,
          deliveriesApplicable, mtcSubmitted, mtcMissing, mtcCompliancePct,
          parameterScoresJson: JSON.stringify(scores), totalScore,
        },
        include: { supplier: { select: { supplierCode: true, name: true, approvalStatus: true } } },
      });
      generated.push(rec);
    }
    return { reportMonth: targetMonth, count: generated.length, reports: generated };
  }

  async listSupplierPerformanceReports(reportMonth?: string, supplierId?: string) {
    return this.prisma.rmSupplierPerformanceReport.findMany({
      where: {
        ...(reportMonth ? { reportMonth } : {}),
        ...(supplierId ? { supplierId } : {}),
      },
      orderBy: [{ reportMonth: 'desc' }, { totalScore: 'desc' }],
      include: {
        supplier: {
          select: {
            supplierCode: true,
            name: true,
            approvalStatus: true,
            contactPerson: true,
            phone: true,
            email: true,
            gstNo: true,
            msmeNo: true,
            address: true,
          },
        },
      },
    });
  }

  // ── Module 10 & 11: Enhanced Purchase Requests, PO/PI Lookup & Dashboard ─
  async getOpenPoPiList(type?: string) {
    const where: any = {
      status: { in: ['PO_GENERATED', 'PI_RECEIVED', 'PARTIALLY_RECEIVED', 'PO_PLACED', 'APPROVED'] },
    };
    if (type === 'PO') where.poNo = { not: null };
    if (type === 'PI') where.piNo = { not: null };
    return this.prisma.rmPurchaseRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        item: { include: { category: true } },
        supplier: { select: { id: true, supplierCode: true, name: true, approvalStatus: true } },
      },
    });
  }

  // ── Admin-Only Delete Handlers (SUPER_ADMIN Strictly) ────────────────────
  async deleteSupplier(id: string, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can delete suppliers.');
    }
    return this.prisma.$transaction(async (tx) => {
      const sup = await tx.rmSupplier.findUnique({
        where: { id },
        include: {
          _count: {
            select: {
              gateEntries: true,
              purchaseRequests: true,
              preferredItems: true,
              inProcessRejections: true,
            },
          },
        },
      });
      if (!sup) throw new NotFoundException('Supplier not found.');

      const blockers: string[] = [];
      if (sup._count.gateEntries > 0) blockers.push(`${sup._count.gateEntries} Gate Entry(s)`);
      if (sup._count.purchaseRequests > 0) blockers.push(`${sup._count.purchaseRequests} Purchase Request(s)`);
      if (sup._count.preferredItems > 0) blockers.push(`${sup._count.preferredItems} Preferred Item(s)`);
      if (sup._count.inProcessRejections > 0) blockers.push(`${sup._count.inProcessRejections} In-Process Rejection(s)`);
      if (blockers.length > 0) {
        throw new BadRequestException(
          `Cannot delete supplier ${sup.supplierCode} (${sup.name}) because it is linked to: ${blockers.join(', ')}. Use "Block" instead to preserve history.`,
        );
      }

      await tx.rmSupplier.delete({ where: { id } });
      return { success: true, message: `Supplier ${sup.supplierCode} (${sup.name}) deleted.` };
    });
  }

  async deleteDocument(id: string, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can delete SOP/TDS/MSDS documents.');
    }
    return this.prisma.$transaction(async (tx) => {
      const doc = await tx.rmItemDocument.findUnique({ where: { id } });
      if (!doc) throw new NotFoundException('Document not found.');

      await tx.rmItemDocument.delete({ where: { id } });

      // Promote next most recent version of same (itemId, docType) if we removed the latest approved
      if (doc.isLatestApproved) {
        const nextDoc = await tx.rmItemDocument.findFirst({
          where: { itemId: doc.itemId, docType: doc.docType },
          orderBy: { createdAt: 'desc' },
        });
        if (nextDoc) {
          await tx.rmItemDocument.update({
            where: { id: nextDoc.id },
            data: { isLatestApproved: true },
          });
        }
      }

      return { success: true, message: `Document "${doc.title}" (${doc.version}) deleted.` };
    });
  }

  async deletePurchaseRequest(id: string, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can delete Purchase Requests.');
    }
    return this.prisma.$transaction(async (tx) => {
      const pr = await tx.rmPurchaseRequest.findUnique({
        where: { id },
        include: { _count: { select: { gateEntries: true } } },
      });
      if (!pr) throw new NotFoundException('Purchase Request not found.');
      if (pr._count.gateEntries > 0) {
        throw new BadRequestException(
          `Cannot delete Purchase Request ${pr.prNo} because ${pr._count.gateEntries} Gate Entry(s) are linked to it. Delete the linked Gate Entry first or mark this PR Cancelled.`,
        );
      }

      await tx.rmPurchaseRequest.delete({ where: { id } });
      return { success: true, message: `Purchase Request ${pr.prNo} deleted.` };
    });
  }

  async deleteScrap(id: string, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can delete Scrap records.');
    }
    return this.prisma.$transaction(async (tx) => {
      const scrap = await tx.rmScrapRecord.findUnique({ where: { id }, include: { item: true } });
      if (!scrap) throw new NotFoundException('Scrap record not found.');

      const needsStockRestore =
        Boolean(scrap.itemId) &&
        !scrap.isPredefinedScrap &&
        scrap.sourceBucket !== 'PREDEFINED' &&
        scrap.status !== 'REJECTED' &&
        Number(scrap.qty || 0) > 0;

      if (needsStockRestore && scrap.itemId) {
        const bucket = await tx.rmStockBucket.findUnique({ where: { itemId: scrap.itemId } });
        const fieldMap: Record<string, 'liveQty' | 'rejectedQty' | 'holdQty' | 'expiredQty'> = {
          LIVE: 'liveQty',
          REJECTED: 'rejectedQty',
          HOLD: 'holdQty',
          EXPIRED: 'expiredQty',
        };
        const field = fieldMap[scrap.sourceBucket] || 'expiredQty';
        const batch = scrap.batchId ? await tx.rmBatch.findUnique({ where: { id: scrap.batchId } }) : null;
        const restoreToExpired =
          field === 'liveQty' &&
          batch !== null &&
          calcDaysRemaining(batch.expiryDate) !== null &&
          calcDaysRemaining(batch.expiryDate)! < 0;
        const targetField = restoreToExpired ? 'expiredQty' : field;
        const qty = round2(scrap.qty);

        if (bucket) {
          const nextTarget = round2((bucket[targetField] || 0) + qty);
          await tx.rmStockBucket.update({
            where: { id: bucket.id },
            data: {
              [targetField]: nextTarget,
              scrapQty: round2(Math.max(0, (bucket.scrapQty || 0) - qty)),
            },
          });
          await tx.rmStockTransaction.create({
            data: {
              itemId: scrap.itemId,
              batchId: scrap.batchId || null,
              txType: 'ADMIN_DELETE_SCRAP_REVERT',
              bucket: restoreToExpired ? 'EXPIRED' : scrap.sourceBucket,
              direction: 'IN',
              qty,
              unitCost: (bucket.avgUnitCost || 0) > 0 ? bucket.avgUnitCost : scrap.item?.unitPrice || 0,
              totalValue: round2(qty * ((bucket.avgUnitCost || 0) > 0 ? bucket.avgUnitCost : scrap.item?.unitPrice || 0)),
              balanceAfter: nextTarget,
              sourceType: 'SCRAP',
              sourceRef: scrap.scrapNo,
              departmentId: scrap.departmentId || null,
              remarks: `Admin deleted scrap ${scrap.scrapNo} — qty restored to ${restoreToExpired ? 'EXPIRED' : scrap.sourceBucket}.`,
              createdById: user.id,
            },
          });
        }
        if (batch) {
          const bFieldMap: Record<string, 'availableQty' | 'rejectedQty' | 'holdQty' | 'expiredQty'> = {
            LIVE: 'availableQty',
            REJECTED: 'rejectedQty',
            HOLD: 'holdQty',
            EXPIRED: 'expiredQty',
          };
          const bField = restoreToExpired ? 'expiredQty' : bFieldMap[scrap.sourceBucket] || 'expiredQty';
          await tx.rmBatch.update({
            where: { id: batch.id },
            data: {
              [bField]: round2((batch[bField] || 0) + qty),
              scrapQty: round2(Math.max(0, (batch.scrapQty || 0) - qty)),
              ...(restoreToExpired ? { status: 'EXPIRED' } : bField === 'availableQty' ? { status: 'LIVE' } : {}),
            },
          });
        }
      }

      await tx.rmScrapRecord.delete({ where: { id } });
      return {
        success: true,
        message: `Scrap entry ${scrap.scrapNo} deleted${needsStockRestore ? ' and stock restored' : ''}.`,
      };
    });
  }

  async deleteExpiryExtension(id: string, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can delete Expiry Extension requests.');
    }
    return this.prisma.$transaction(async (tx) => {
      const req = await tx.rmExpiryExtensionRequest.findUnique({ where: { id }, include: { batch: true } });
      if (!req) throw new NotFoundException('Expiry Extension request not found.');

      if (req.status === 'APPROVED') {
        // Revert batch expiry date and any live restoration if originally expired
        const restoreTx = await tx.rmStockTransaction.findFirst({
          where: {
            batchId: req.batchId,
            sourceRef: req.requestNo,
            txType: 'EXPIRY_EXTENSION_RESTORE',
          },
          orderBy: { createdAt: 'desc' },
        });
        if (restoreTx && restoreTx.qty > 0) {
          if (req.batch.availableQty + 0.0001 < restoreTx.qty) {
            throw new BadRequestException(
              `Cannot delete approved extension ${req.requestNo}: restored stock (${restoreTx.qty}) from batch ${req.batch.batchNo} has already been consumed/moved.`,
            );
          }
          const bucket = await tx.rmStockBucket.findUnique({ where: { itemId: req.itemId } });
          if (bucket && bucket.liveQty + 0.0001 < restoreTx.qty) {
            throw new BadRequestException(
              `Cannot delete approved extension ${req.requestNo}: insufficient LIVE stock to revert ${restoreTx.qty}.`,
            );
          }
          await tx.rmBatch.update({
            where: { id: req.batchId },
            data: {
              expiryDate: req.originalExpiryDate,
              availableQty: round2(Math.max(0, req.batch.availableQty - restoreTx.qty)),
              expiredQty: round2((req.batch.expiredQty || 0) + restoreTx.qty),
              status: 'EXPIRED',
            },
          });
          if (bucket) {
            await tx.rmStockBucket.update({
              where: { id: bucket.id },
              data: {
                liveQty: round2(Math.max(0, bucket.liveQty - restoreTx.qty)),
                expiredQty: round2((bucket.expiredQty || 0) + restoreTx.qty),
              },
            });
          }
          await tx.rmStockTransaction.delete({ where: { id: restoreTx.id } });
        } else {
          const origDaysLeft = calcDaysRemaining(req.originalExpiryDate);
          await tx.rmBatch.update({
            where: { id: req.batchId },
            data: {
              expiryDate: req.originalExpiryDate,
              ...(origDaysLeft !== null && origDaysLeft < 0 && req.batch.availableQty > 0 ? { status: 'EXPIRED' } : {}),
            },
          });
        }
      }

      await tx.rmExpiryExtensionRequest.delete({ where: { id } });
      return {
        success: true,
        message: `Expiry Extension ${req.requestNo} deleted${req.status === 'APPROVED' ? ' and original expiry date restored' : ''}.`,
      };
    });
  }

  async deleteIssue(id: string, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can delete Material Issues.');
    }
    return this.prisma.$transaction(async (tx) => {
      const issue = await tx.rmMaterialIssue.findUnique({
        where: { id },
        include: {
          item: true,
          _count: { select: { returns: true } },
        },
      });
      if (!issue) throw new NotFoundException('Material Issue not found.');
      if (issue._count.returns > 0 || (issue.returnedQty || 0) > 0) {
        throw new BadRequestException(
          `Cannot delete Issue ${issue.issueNo} because it has linked Return entry(s). Delete the linked Return entry first.`,
        );
      }

      const qty = round2(issue.issuedQty);
      const bucket = await tx.rmStockBucket.findUnique({ where: { itemId: issue.itemId } });
      const nextLive = bucket ? round2(bucket.liveQty + qty) : qty;
      if (bucket) {
        await tx.rmStockBucket.update({
          where: { id: bucket.id },
          data: { liveQty: nextLive },
        });
      }
      if (issue.batchId) {
        const batch = await tx.rmBatch.findUnique({ where: { id: issue.batchId } });
        if (batch) {
          const isExpired = calcDaysRemaining(batch.expiryDate) !== null && calcDaysRemaining(batch.expiryDate)! < 0;
          await tx.rmBatch.update({
            where: { id: batch.id },
            data: {
              availableQty: round2((batch.availableQty || 0) + qty),
              ...(batch.status === 'DEPLETED' && !isExpired ? { status: 'LIVE' } : {}),
            },
          });
        }
      }
      await tx.rmStockTransaction.create({
        data: {
          itemId: issue.itemId,
          batchId: issue.batchId || null,
          txType: 'ADMIN_DELETE_ISSUE_REVERT',
          bucket: 'LIVE',
          direction: 'IN',
          qty,
          unitCost: issue.unitCost || issue.item?.unitPrice || 0,
          totalValue: round2(qty * (issue.unitCost || issue.item?.unitPrice || 0)),
          balanceAfter: nextLive,
          sourceType: 'ISSUE',
          sourceRef: issue.issueNo,
          departmentId: issue.departmentId || null,
          jobCardId: issue.jobCardId || null,
          remarks: `Admin deleted issue ${issue.issueNo} — qty restored to LIVE stock.`,
          createdById: user.id,
        },
      });

      await tx.rmMaterialIssue.delete({ where: { id } });
      return { success: true, message: `Material Issue ${issue.issueNo} deleted and ${qty} qty restored to LIVE stock.` };
    });
  }

  async deleteReturn(id: string, user: any) {
    if (!canDeleteGateEntry(user)) {
      throw new ForbiddenException('Only Admin (SUPER_ADMIN) can delete Material Returns.');
    }
    return this.prisma.$transaction(async (tx) => {
      const ret = await tx.rmMaterialReturn.findUnique({
        where: { id },
        include: { item: true },
      });
      if (!ret) throw new NotFoundException('Material Return not found.');

      const qty = round2(ret.returnQty);
      const bucket = await tx.rmStockBucket.findUnique({ where: { itemId: ret.itemId } });
      if (!bucket || bucket.liveQty + 0.0001 < qty) {
        throw new BadRequestException(
          `Cannot delete Return ${ret.returnNo}: current LIVE stock (${bucket?.liveQty || 0}) is less than ${qty}. Stock may already be issued again.`,
        );
      }
      if (ret.batchId) {
        const batch = await tx.rmBatch.findUnique({ where: { id: ret.batchId } });
        if (batch) {
          if (batch.availableQty + 0.0001 < qty) {
            throw new BadRequestException(
              `Cannot delete Return ${ret.returnNo}: batch ${batch.batchNo} available qty (${batch.availableQty}) is less than ${qty}.`,
            );
          }
          const nextAvail = round2(Math.max(0, batch.availableQty - qty));
          await tx.rmBatch.update({
            where: { id: batch.id },
            data: {
              availableQty: nextAvail,
              ...(nextAvail <= 0 && batch.status === 'LIVE' ? { status: 'DEPLETED' } : {}),
            },
          });
        }
      }

      const nextLive = round2(Math.max(0, bucket.liveQty - qty));
      await tx.rmStockBucket.update({
        where: { id: bucket.id },
        data: { liveQty: nextLive },
      });

      if (ret.issueId) {
        const issue = await tx.rmMaterialIssue.findUnique({ where: { id: ret.issueId } });
        if (issue) {
          await tx.rmMaterialIssue.update({
            where: { id: issue.id },
            data: { returnedQty: round2(Math.max(0, (issue.returnedQty || 0) - qty)) },
          });
        }
      }

      await tx.rmStockTransaction.create({
        data: {
          itemId: ret.itemId,
          batchId: ret.batchId || null,
          txType: 'ADMIN_DELETE_RETURN_REVERT',
          bucket: 'LIVE',
          direction: 'OUT',
          qty,
          unitCost: bucket.avgUnitCost || ret.item?.unitPrice || 0,
          totalValue: round2(qty * (bucket.avgUnitCost || ret.item?.unitPrice || 0)),
          balanceAfter: nextLive,
          sourceType: 'RETURN',
          sourceRef: ret.returnNo,
          departmentId: ret.departmentId || null,
          remarks: `Admin deleted return ${ret.returnNo} — qty reversed from LIVE stock.`,
          createdById: user.id,
        },
      });

      await tx.rmMaterialReturn.delete({ where: { id } });
      return { success: true, message: `Material Return ${ret.returnNo} deleted and stock reversed.` };
    });
  }
}

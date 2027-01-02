import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { DispositionDto, DispositionAction } from './rejections.dto';
import {
  assertCategoryMatches,
  CATEGORY_FLOW_DEFINITIONS,
  getSFlowDefinition,
  normalizeCategory,
  resolveEffectiveJobCategory,
} from '../../common/utils/job-category.util';

@Injectable()
export class RejectionsService {
  constructor(private prisma: PrismaService) {}

  async getPendingRejections(category?: string) {
    const records = await this.prisma.stageMovementLog.findMany({
      where: {
        qtyRejected: { gt: 0 },
        qcReviewStatus: 'PENDING_QC',
      },
      include: {
        stage: {
          select: { name: true, code: true }
        },
        subJobCard: {
          include: {
            jobCard: {
              include: {
                processFlowMaster: { select: { name: true, category: true } },
                product: {
                  select: { code: true, name: true, specCardNo: true }
                }
              }
            }
          }
        },
        createdBy: {
          select: { name: true }
        }
      },
      orderBy: { createdAt: 'asc' },
    });

    const filterCategory = normalizeCategory(category);
    const scoped = filterCategory
      ? records.filter((r) =>
          resolveEffectiveJobCategory(r.subJobCard?.jobCard || {}) === filterCategory,
        )
      : records;

    return scoped.map((r: any) => {
      const jc = r.subJobCard?.jobCard;
      const cardArea = Number(jc?.custPnlAreaSqm || jc?.prodPnlAreaSqm || 0);
      const cardPcb = Number(jc?.totalPcbQty || jc?.custPnlQty || (jc?.prodPnlQty ? jc.prodPnlQty * 4 : 0) || jc?.totalQty || 0);
      const rejectedAreaSqm =
        cardArea > 0 && cardPcb > 0 && r.qtyRejected > 0
          ? Number(((r.qtyRejected / cardPcb) * cardArea).toFixed(3))
          : 0;
      return {
        ...r,
        rejectedAreaSqm,
      };
    });
  }

  async setDisposition(movementId: string, dto: DispositionDto, user: any, expectedCategory?: string) {
    const roleName = user?.roleName || user?.role || user?.role?.name;
    const isQcOrAdmin = ['SUPER_ADMIN', 'QC_OFFICER', 'admin', 'qc'].includes(roleName);

    if (!isQcOrAdmin) {
      throw new ForbiddenException('Only QC or Admin can set rejection disposition');
    }

    const movement = await this.prisma.stageMovementLog.findUnique({
      where: { id: movementId },
      include: {
        subJobCard: {
          include: {
            jobCard: {
              include: {
                product: { select: { specCardNo: true } },
                processFlowMaster: { select: { name: true, category: true } },
              }
            }
          }
        }
      }
    });

    if (!movement) {
      throw new NotFoundException(`Movement log with ID ${movementId} not found`);
    }

    if (expectedCategory && movement.subJobCard?.jobCard) {
      assertCategoryMatches(expectedCategory, movement.subJobCard.jobCard);
    }

    if (movement.qcReviewStatus !== 'PENDING_QC') {
      throw new BadRequestException('This rejection has already been reviewed');
    }

    if (dto.action === DispositionAction.REWORK) {
      if (!dto.reworkStageId) {
        throw new BadRequestException('reworkStageId is required when disposition is REWORK');
      }
      const jcCat = resolveEffectiveJobCategory(movement.subJobCard?.jobCard || {});
      const targetStage = await this.prisma.processStage
        .findUnique({ where: { id: dto.reworkStageId }, select: { name: true } })
        .catch(() => null);
      if (!targetStage) {
        throw new NotFoundException(`Rework target stage "${dto.reworkStageId}" not found.`);
      }
      const norm = (s: string) =>
        String(s || '').toLowerCase().replace(/^\d+[\.\s\-]+/, '').replace(/[^a-z0-9]/g, '').trim();
      const allowedSlugs = new Set<string>();
      if (jcCat === 'S') {
        const sFlowDef = getSFlowDefinition(movement.subJobCard?.jobCard?.processFlowMaster?.name);
        sFlowDef.stageNames.forEach((st) => allowedSlugs.add(norm(st)));
      } else {
        (CATEGORY_FLOW_DEFINITIONS[jcCat] || []).forEach((fl) =>
          fl.stageNames.forEach((st) => allowedSlugs.add(norm(st))),
        );
      }
      if (allowedSlugs.size > 0 && !allowedSlugs.has(norm(targetStage.name))) {
        throw new BadRequestException(
          `Selected rework stage "${targetStage.name}" does not belong to the ${jcCat}-Number process flow.`,
        );
      }
    }

    const userId = user?.id || user?.sub || user?.userId;

    return this.prisma.$transaction(async (tx) => {
      // Conditional atomic guard to prevent concurrent double-disposition
      const claimed = await tx.stageMovementLog.updateMany({
        where: { id: movementId, qcReviewStatus: 'PENDING_QC' },
        data: {
          qcReviewStatus: dto.action === DispositionAction.SCRAP ? 'APPROVED_SCRAP' : 'APPROVED_REWORK',
          qcReviewedById: userId,
          qcReviewedAt: new Date(),
          qcRemarks: dto.qcRemarks || null,
        },
      });
      if (claimed.count === 0) {
        throw new BadRequestException('This rejection entry has already been reviewed by another user.');
      }
      const updatedMovement = await tx.stageMovementLog.findUnique({ where: { id: movementId } });

      if (dto.action === DispositionAction.REWORK) {
        // Pick next unused -RW<n> suffix by scanning existing sub-lot numbers (safe against deletions)
        const existingSubs = await tx.subJobCard.findMany({
          where: { jobCardId: movement.subJobCard.jobCardId },
          select: { subJobCardNo: true },
        });
        let maxRw = 0;
        for (const s of existingSubs) {
          const m = s.subJobCardNo.match(/-RW(\d+)$/i);
          if (m) maxRw = Math.max(maxRw, parseInt(m[1], 10) || 0);
        }
        const reworkSubJobCardNo = `${movement.subJobCard.jobCard.jobCardNo}-RW${maxRw + 1}`;
        const parentJc = movement.subJobCard.jobCard;
        const basePcb = Number(parentJc.totalPcbQty || parentJc.custPnlQty || movement.subJobCard.totalPcbQty || movement.subJobCard.qty || 1);
        const ratio = basePcb > 0 ? movement.qtyRejected / basePcb : 0;
        const baseArea = Number(parentJc.custPnlAreaSqm || parentJc.prodPnlAreaSqm || 0);
        const rwArea = baseArea > 0 ? Number((baseArea * ratio).toFixed(2)) : null;
        const rwProdArea = rwArea;
        const rwCustArea = rwArea;
        
        const newReworkCard = await tx.subJobCard.create({
          data: {
            subJobCardNo: reworkSubJobCardNo,
            jobCardId: movement.subJobCard.jobCardId,
            parentSubJobCardId: movement.subJobCardId,
            currentStageId: dto.reworkStageId,
            qty: movement.qtyRejected,
            totalPcbQty: movement.qtyRejected,
            custPnlQty: movement.qtyRejected,
            prodPnlQty: movement.qtyRejected > 0 ? Math.ceil(movement.qtyRejected / 4) : 0,
            prodPnlAreaSqm: rwProdArea,
            custPnlAreaSqm: rwCustArea,
            qtyReceived: movement.qtyRejected,
            qtyProcessed: 0,
            qtyHold: 0,
            qtyRejected: 0,
            status: 'IN_STAGE',
            qrCodeValue: `QR-${reworkSubJobCardNo}-${Date.now()}`,
            isRework: true,
            createdById: userId,
          }
        });

        // Reopen parent JobCard if it was previously marked COMPLETED or READY_FOR_DISPATCH (clear completedAt)
        if (parentJc.status === 'COMPLETED' || parentJc.status === 'READY_FOR_DISPATCH') {
          await tx.jobCard.update({
            where: { id: parentJc.id },
            data: { status: 'IN_PROGRESS', completedAt: null },
          });
        }

        // Re-read fresh sub-lot qtyRejected inside tx to avoid race overwrites on concurrent QC actions
        const freshSub = await tx.subJobCard.findUnique({
          where: { id: movement.subJobCardId },
          select: { qtyRejected: true },
        });
        await tx.subJobCard.update({
          where: { id: movement.subJobCardId },
          data: {
            qtyRejected: Math.max(0, Number(freshSub?.qtyRejected || 0) - movement.qtyRejected),
          }
        });

        return { movement: updatedMovement, newReworkCard };
      }

      return { movement: updatedMovement };
    });
  }
}

import { Injectable, NotFoundException, BadRequestException, HttpException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { SubJobCardStatus } from '@prisma/client';
import * as qrcode from 'qrcode';
import { StageUpdateDto } from './sub-job-cards.dto';
import {
  assertCategoryMatches,
  CATEGORY_FLOW_DEFINITIONS,
  getSFlowDefinition,
  resolveEffectiveJobCategory,
} from '../../common/utils/job-category.util';

@Injectable()
export class SubJobCardsService {
  constructor(private prisma: PrismaService) {}

  async findOne(id: string) {
    const rawId = (id || '').trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId);

    const includeOptions = {
      currentStage: true,
      jobCard: {
        include: {
          product: true,
          customerPO: {
            include: { customer: true },
          },
          processFlowMaster: {
            include: {
              steps: {
                include: { stage: true },
                orderBy: { stepOrder: 'asc' as const },
              },
            },
          },
        },
      },
    };

    let subCard = isUuid
      ? await this.prisma.subJobCard.findUnique({
          where: { id: rawId },
          include: includeOptions,
        })
      : null;

    if (!subCard) {
      subCard = await this.prisma.subJobCard.findFirst({
        where: {
          OR: [
            { subJobCardNo: rawId },
            { subJobCardNo: rawId.replace(/^sjc-/i, '') },
          ],
        },
        include: includeOptions,
      });
    }

    if (!subCard) {
      throw new NotFoundException(`Sub Job Card with ID "${id}" not found`);
    }

    return subCard;
  }

  async findByQrValue(qrValue: string, expectedCategory?: string) {
    if (!qrValue) {
      throw new NotFoundException('QR Code value parameter is empty');
    }

    let cleanQuery = qrValue.trim();
    // Support scanning direct Traveler Tag / PDF URLs seamlessly
    const urlMatch = cleanQuery.match(/\/(?:job-cards|job-cards-pdf|stage-update)\/([A-Za-z0-9\-_]+)/i);
    if (urlMatch && urlMatch[1]) {
      cleanQuery = urlMatch[1].trim();
    }

    // 1. Prefer exact match on SubJobCard first so prefixes like "26-27-10" don't pull unrelated categories
    const subInclude = {
      currentStage: true,
      jobCard: {
        include: {
          product: true,
          customerPO: { include: { customer: true } },
          processFlowMaster: {
            include: {
              steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' as const } },
            },
          },
        },
      },
    };
    let subCards = await this.prisma.subJobCard.findMany({
      where: {
        OR: [
          { qrCodeValue: { equals: cleanQuery, mode: 'insensitive' } },
          { subJobCardNo: { equals: cleanQuery, mode: 'insensitive' } },
        ],
      },
      include: subInclude,
    });
    if (subCards.length === 0) {
      subCards = await this.prisma.subJobCard.findMany({
        where: {
          OR: [
            { subJobCardNo: { contains: cleanQuery, mode: 'insensitive' } },
            { qrCodeValue: { contains: cleanQuery, mode: 'insensitive' } },
          ],
        },
        include: subInclude,
      });
    }

    if (subCards.length > 0) {
      let scopedSubCards = subCards;
      if (expectedCategory) {
        const matchingCategoryCards = subCards.filter((sc) => {
          try {
            assertCategoryMatches(expectedCategory, sc.jobCard || {});
            return true;
          } catch {
            return false;
          }
        });
        if (matchingCategoryCards.length === 0) {
          // Throw the exact category mismatch error if none match the active category
          assertCategoryMatches(expectedCategory, subCards[0].jobCard || {});
        }
        scopedSubCards = matchingCategoryCards;
      }
      return {
        type: 'SUB_JOB_CARD_LIST',
        count: scopedSubCards.length,
        category: resolveEffectiveJobCategory(scopedSubCards[0]?.jobCard || {}),
        data: scopedSubCards.length === 1 ? scopedSubCards[0] : scopedSubCards,
      };
    }

    // 2. Check Parent JobCard (prefer exact match before contains so "26-27-10" never grabs "26-27-100")
    const jobCardInclude = {
      product: true,
      customerPO: { include: { customer: true } },
      processFlowMaster: {
        include: {
          steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' as const } },
        },
      },
      subJobCards: {
        include: { currentStage: true },
        orderBy: { subJobCardNo: 'asc' as const },
      },
    };
    let jobCard = await this.prisma.jobCard.findFirst({
      where: {
        OR: [
          { qrCodeValue: { equals: cleanQuery, mode: 'insensitive' } },
          { jobCardNo: { equals: cleanQuery, mode: 'insensitive' } },
        ],
      },
      include: jobCardInclude,
    });
    if (!jobCard) {
      jobCard = await this.prisma.jobCard.findFirst({
        where: {
          OR: [
            { jobCardNo: { contains: cleanQuery, mode: 'insensitive' } },
            { qrCodeValue: { contains: cleanQuery, mode: 'insensitive' } },
          ],
        },
        include: jobCardInclude,
      });
    }

    if (jobCard) {
      if (expectedCategory) {
        assertCategoryMatches(expectedCategory, jobCard);
      }
      return {
        type: 'JOB_CARD',
        category: resolveEffectiveJobCategory(jobCard),
        data: jobCard,
      };
    }

    throw new NotFoundException(`No Job Card or Sub-Job Card found matching QR or Barcode "${cleanQuery}"`);
  }

  async getQrCodeImage(id: string) {
    const subCard = await this.prisma.subJobCard.findUnique({
      where: { id },
      include: {
        jobCard: {
          include: { product: true },
        },
      },
    });

    if (!subCard) {
      throw new NotFoundException(`Sub Job Card with ID "${id}" not found`);
    }

    const payload = {
      type: 'SUB_JOB_CARD',
      id: subCard.id,
      subJobCardNo: subCard.subJobCardNo,
      jobCardNo: subCard.jobCard.jobCardNo,
      productCode: subCard.jobCard.product.code,
      qty: subCard.qty,
      qrCodeValue: subCard.qrCodeValue,
    };

    const dataUrl = await qrcode.toDataURL(JSON.stringify(payload), {
      width: 300,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });

    return {
      id: subCard.id,
      subJobCardNo: subCard.subJobCardNo,
      qrCodeValue: subCard.qrCodeValue,
      dataUrl,
      payload,
    };
  }

  async updateStatus(id: string, status: SubJobCardStatus) {
    const subCard = await this.prisma.subJobCard.findUnique({ where: { id } });
    if (!subCard) {
      throw new NotFoundException(`Sub Job Card with ID "${id}" not found`);
    }

    return this.prisma.subJobCard.update({
      where: { id },
      data: { status },
      include: {
        currentStage: true,
        jobCard: true,
      },
    });
  }

  async getCurrentStage(id: string) {
    const subCard: any = await this.findOne(id);
    let steps = subCard.jobCard?.processFlowMaster?.steps || [];
    const subJobCat = resolveEffectiveJobCategory(subCard.jobCard || {});
    const subFlowName = String(subCard.jobCard?.processFlowMaster?.name || '').trim().toUpperCase();
    // Guard legacy S/M cards still linked to PF-01 or empty steps: resolve their canonical flow from DB
    if (
      (subJobCat === 'S' || subJobCat === 'M') &&
      (steps.length === 0 || subFlowName.startsWith('PF-'))
    ) {
      const targetFlowName =
        subJobCat === 'M'
          ? CATEGORY_FLOW_DEFINITIONS.M[0].name
          : getSFlowDefinition(subFlowName).name;
      const canonicalFlow = await this.prisma.processFlowMaster.findFirst({
        where: { name: targetFlowName },
        include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
      });
      if (canonicalFlow?.steps && canonicalFlow.steps.length > 0) {
        steps = canonicalFlow.steps;
      }
    }
    const currentStep = steps.find((s: any) => s.stageId === subCard.currentStageId);

    return {
      subJobCardId: subCard.id,
      subJobCardNo: subCard.subJobCardNo,
      jobCardNo: subCard.jobCard?.jobCardNo,
      productCode: subCard.jobCard?.product?.code,
      status: subCard.status,
      currentStage: subCard.currentStage,
      stepOrder: currentStep?.stepOrder || 1,
      totalSteps: steps.length || 10,
      wip: {
        qtyTotal: subCard.qty,
        qtyReceived: subCard.qtyReceived || 0,
        qtyProcessed: subCard.qtyProcessed || 0,
        qtyHold: subCard.qtyHold || 0,
        qtyRejected: subCard.qtyRejected || 0,
        qtyAvailableToForward: Math.max(0, (subCard.qtyProcessed || 0) - (subCard.qtyHold || 0)),
      },
    };
  }

  async getTraceabilityHistory(id: string, user: any) {
    const rawId = (id || '').trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId);

    let subCard = isUuid
      ? await this.prisma.subJobCard.findUnique({ where: { id: rawId } })
      : null;

    if (!subCard) {
      subCard = await this.prisma.subJobCard.findFirst({
        where: {
          OR: [
            { subJobCardNo: rawId },
            { subJobCardNo: rawId.replace(/^sjc-/i, '') },
          ],
        },
      });
    }

    if (!subCard) {
      throw new NotFoundException(`Sub Job Card with ID "${id}" not found`);
    }

    const logs = await this.prisma.stageMovementLog.findMany({
      where: { subJobCardId: subCard.id },
      include: {
        stage: true,
        createdBy: {
          select: {
            id: true,
            name: true,
            email: true,
            role: { select: { name: true } },
            department: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!user) return logs;
    const roleName = user.roleName || user.role || user.role?.name;
    const isOperator = roleName === 'PROCESS_OPERATOR' || roleName === 'process_user';
    const isCustomer = roleName === 'CUSTOMER' || roleName === 'customer';

    let filtered: any[] = logs;
    if (isOperator && user.assignedStageId) {
      filtered = logs.filter((l) => l.stageId === user.assignedStageId);
    }

    if (isCustomer) {
      filtered = filtered.map((l: any) => ({
        ...l,
        createdBy: { id: 'hidden', name: 'Production Floor', email: 'hidden', role: { name: 'Staff' } },
      }));
    }

    return filtered;
  }

  async executeStageUpdate(id: string, dto: StageUpdateDto, user: any) {
    const subCard: any = await this.findOne(id);

    const expectedCategory = dto.expectedCategory || (dto as any).category;
    if (expectedCategory) {
      assertCategoryMatches(expectedCategory, subCard.jobCard || {});
    }

    if (subCard.status === SubJobCardStatus.COMPLETED) {
      throw new BadRequestException('This Sub Job Card is already completed and cannot be updated');
    }

    if (dto.clientRequestId) {
      const existing = await this.prisma.stageMovementLog.findUnique({
        where: { clientRequestId: dto.clientRequestId },
      });
      if (existing) {
        throw new HttpException(
          {
            statusCode: 409,
            error: 'DUPLICATE_SUBMISSION',
            message: 'This update was already recorded',
            movementId: existing.id,
          },
          409,
        );
      }
    }

    const roleName = String(user?.roleName || user?.role || user?.role?.name || '').toUpperCase();
    const isOperator =
      roleName === 'PROCESS_OPERATOR' ||
      roleName === 'STAGE_OPERATOR' ||
      roleName === 'PROCESS_USER' ||
      roleName === 'NORMAL_USER' ||
      roleName === 'NORMAL' ||
      roleName.includes('OPERATOR');
    const isAdminOrPlanner =
      roleName === 'SUPER_ADMIN' ||
      roleName === 'PRODUCTION_PLANNER' ||
      roleName === 'ADMIN' ||
      roleName === 'PRODUCTION_MANAGER' ||
      roleName.includes('SUPER') ||
      roleName.includes('MASTER') ||
      roleName.includes('ADMIN') ||
      roleName.includes('PLANNER') ||
      roleName.includes('MANAGER');
    const hasAssignedStage = Boolean(user?.assignedStageId && String(user.assignedStageId).toUpperCase() !== 'ALL');
    const isRestrictedStageUser = (isOperator || hasAssignedStage) && !isAdminOrPlanner;

    if (isRestrictedStageUser) {
      throw new HttpException(
        {
          statusCode: 403,
          error: 'STAGE_ID_READ_ONLY',
          message: 'Stage ID accounts have monitoring access only. Job movement and stage updates are restricted to authorized management/admin users.',
        },
        403,
      );
    }

    const isOverride = Boolean(
      dto.isOverride || (isAdminOrPlanner && user?.assignedStageId && user?.assignedStageId !== subCard.currentStageId),
    );

    if (dto.qtyReceived > subCard.qty) {
      throw new BadRequestException('Received quantity cannot exceed Sub Job Card total lot quantity');
    }
    if (dto.qtyProcessed > dto.qtyReceived) {
      throw new BadRequestException('Processed quantity cannot exceed received quantity');
    }
    const totalOut = dto.qtyForwarded + (dto.qtyRejected || 0) + (dto.qtyHold || 0);
    if (totalOut > dto.qtyProcessed) {
      throw new BadRequestException('Sum of forwarded, rejected, and hold quantities cannot exceed processed quantity');
    }
    if (totalOut > subCard.qty) {
      throw new BadRequestException('Cannot forward or reject more than available lot quantity');
    }
    if ((dto.qtyRejected || 0) > 0 && !dto.rejectionReason) {
      throw new BadRequestException('rejectionReason is mandatory when rejected quantity is greater than 0');
    }

    let steps = subCard.jobCard?.processFlowMaster?.steps || [];
    const subJobCat = resolveEffectiveJobCategory(subCard.jobCard || {});
    const subFlowName = String(subCard.jobCard?.processFlowMaster?.name || '').trim().toUpperCase();
    // Guard legacy S/M cards still linked to PF-01 or empty steps: resolve their canonical flow from DB
    if (
      (subJobCat === 'S' || subJobCat === 'M') &&
      (steps.length === 0 || subFlowName.startsWith('PF-'))
    ) {
      const targetFlowName =
        subJobCat === 'M'
          ? CATEGORY_FLOW_DEFINITIONS.M[0].name
          : getSFlowDefinition(subFlowName).name;
      const canonicalFlow = await this.prisma.processFlowMaster.findFirst({
        where: { name: targetFlowName },
        include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
      });
      if (canonicalFlow?.steps && canonicalFlow.steps.length > 0) {
        steps = canonicalFlow.steps;
      }
    }
    const currentStep = steps.find((s: any) => s.stageId === subCard.currentStageId);
    const nextStep = currentStep ? steps.find((s: any) => s.stepOrder > currentStep.stepOrder) : null;
    const effectiveUser = user;
    const userId = effectiveUser?.id || effectiveUser?.sub || effectiveUser?.userId || subCard.createdById;

    if (!subCard.currentStageId) {
      throw new BadRequestException('Cannot execute stage update: Sub Job Card is not currently assigned to an active process stage.');
    }
    const activeStageId = subCard.currentStageId;

    return this.prisma.$transaction(async (tx) => {
      const movementLog = await tx.stageMovementLog.create({
        data: {
          subJobCardId: subCard.id,
          stageId: activeStageId,
          qtyReceived: dto.qtyReceived,
          qtyProcessed: dto.qtyProcessed,
          qtyForwarded: dto.qtyForwarded,
          qtyRejected: dto.qtyRejected || 0,
          qtyHold: dto.qtyHold || 0,
          rejectionReason: dto.rejectionReason || null,
          remarks: dto.remarks || null,
          qcReviewStatus: (dto.qtyRejected || 0) > 0 ? 'PENDING_QC' : 'NOT_APPLICABLE',
          isOverride,
          clientRequestId: dto.clientRequestId || null,
          createdById: userId,
        },
      });

      let splitOccurred = false;
      let newSubJobCard = null;

      // Calculate exact 1 PCB SQM ratio (Total Area / Total PCB Qty)
      const totalJobPcbQty = subCard.jobCard?.totalPcbQty || subCard.jobCard?.custPnlQty || subCard.jobCard?.totalQty || subCard.qty || 1;
      const totalJobSqmArea = subCard.jobCard?.custPnlAreaSqm || subCard.jobCard?.prodPnlAreaSqm || subCard.custPnlAreaSqm || subCard.prodPnlAreaSqm || 0;
      const sqmPerPcb = totalJobPcbQty > 0 ? totalJobSqmArea / totalJobPcbQty : 0;

      // Validation above enforces (qtyForwarded + qtyRejected + qtyHold <= qtyProcessed <= qtyReceived <= subCard.qty),
      // so dto.qtyForwarded is ALREADY net of qtyRejected — do NOT subtract qtyRejected a second time.
      const effectiveRejectedQty = dto.qtyRejected || 0;
      const effectiveHoldQty = dto.qtyHold || 0;
      const netForwardedQty = Math.max(0, dto.qtyForwarded);
      const isFullMovement =
        effectiveHoldQty === 0 && dto.qtyForwarded + effectiveRejectedQty >= subCard.qty;

      if (isFullMovement && netForwardedQty > 0) {
        // FULL JOB MOVEMENT (entire lot moving minus any rejections logged during movement)
        const finalNextStageQty = netForwardedQty;
        const finalNextStageSqm = Number((finalNextStageQty * sqmPerPcb).toFixed(2));

        if (nextStep) {
          await tx.subJobCard.update({
            where: { id: subCard.id },
            data: {
              currentStageId: nextStep.stageId,
              status: SubJobCardStatus.IN_STAGE,
              qty: finalNextStageQty,
              totalPcbQty: finalNextStageQty,
              custPnlQty: finalNextStageQty,
              prodPnlQty: finalNextStageQty,
              prodPnlAreaSqm: finalNextStageSqm,
              custPnlAreaSqm: finalNextStageSqm,
              qtyReceived: 0,
              qtyProcessed: 0,
              qtyHold: 0,
              qtyRejected: subCard.qtyRejected + effectiveRejectedQty,
            },
          });
        } else {
          await tx.subJobCard.update({
            where: { id: subCard.id },
            data: {
              currentStageId: null,
              status: SubJobCardStatus.COMPLETED,
              qty: finalNextStageQty,
              totalPcbQty: finalNextStageQty,
              custPnlQty: finalNextStageQty,
              prodPnlQty: finalNextStageQty,
              prodPnlAreaSqm: finalNextStageSqm,
              custPnlAreaSqm: finalNextStageSqm,
              qtyReceived: dto.qtyReceived,
              qtyProcessed: dto.qtyProcessed,
              qtyHold: 0,
              qtyRejected: subCard.qtyRejected + effectiveRejectedQty,
            },
          });
          await this.checkAndUpdateParentJobCard(tx, subCard.jobCardId);
        }
      } else if (dto.qtyForwarded > 0) {
        // UNCOMPLETED / PARTIAL MOVEMENT
        splitOccurred = true;
        const remainingQtyAtCurrentStage = Math.max(0, subCard.qty - netForwardedQty - effectiveRejectedQty);
        const remainingSqmAtCurrentStage = Number((remainingQtyAtCurrentStage * sqmPerPcb).toFixed(2));
        const forwardedNextStageSqm = Number((netForwardedQty * sqmPerPcb).toFixed(2));

        // Update remaining WIP at current stage under same Job Card
        await tx.subJobCard.update({
          where: { id: subCard.id },
          data: {
            qty: remainingQtyAtCurrentStage,
            totalPcbQty: remainingQtyAtCurrentStage,
            custPnlQty: remainingQtyAtCurrentStage,
            prodPnlQty: remainingQtyAtCurrentStage,
            prodPnlAreaSqm: remainingSqmAtCurrentStage,
            custPnlAreaSqm: remainingSqmAtCurrentStage,
            qtyReceived: Math.max(0, dto.qtyReceived - netForwardedQty - effectiveRejectedQty),
            qtyProcessed: Math.max(0, dto.qtyProcessed - netForwardedQty - effectiveRejectedQty),
            qtyHold: effectiveHoldQty,
            qtyRejected: subCard.qtyRejected + effectiveRejectedQty,
            status: effectiveHoldQty > 0 ? SubJobCardStatus.ON_HOLD : (remainingQtyAtCurrentStage === 0 ? SubJobCardStatus.COMPLETED : SubJobCardStatus.IN_STAGE),
          },
        });

        if (nextStep && netForwardedQty > 0) {
          const parentJobCard = subCard.jobCard || (await tx.jobCard.findUnique({
            where: { id: subCard.jobCardId },
            select: { jobCardNo: true },
          }));
          const baseJobCardNo = parentJobCard?.jobCardNo || subCard.subJobCardNo;

          const allExistingSubs = await tx.subJobCard.findMany({
            where: { jobCardId: subCard.jobCardId },
            select: { subJobCardNo: true },
          });

          const usedLetters = new Set<string>();
          for (const s of allExistingSubs) {
            if (s.subJobCardNo.startsWith(`${baseJobCardNo}-`)) {
              const suffix = s.subJobCardNo.slice(`${baseJobCardNo}-`.length).trim();
              if (/^[A-Z]+$/i.test(suffix)) {
                usedLetters.add(suffix.toUpperCase());
              }
            }
          }

          const toLetters = (idx: number): string => {
            let n = idx;
            let out = '';
            do {
              out = String.fromCharCode(65 + (n % 26)) + out;
              n = Math.floor(n / 26) - 1;
            } while (n >= 0);
            return out;
          };
          let letterIdx = 0;
          let nextLetter = toLetters(letterIdx);
          while (usedLetters.has(nextLetter)) {
            letterIdx++;
            nextLetter = toLetters(letterIdx);
          }

          const newSubJobCardNo = `${baseJobCardNo}-${nextLetter}`;

          newSubJobCard = await tx.subJobCard.create({
            data: {
              subJobCardNo: newSubJobCardNo,
              jobCardId: subCard.jobCardId,
              parentSubJobCardId: subCard.id,
              currentStageId: nextStep.stageId,
              qty: netForwardedQty,
              totalPcbQty: netForwardedQty,
              custPnlQty: netForwardedQty,
              prodPnlQty: netForwardedQty,
              prodPnlAreaSqm: forwardedNextStageSqm,
              custPnlAreaSqm: forwardedNextStageSqm,
              qtyReceived: 0,
              qtyProcessed: 0,
              qtyHold: 0,
              qtyRejected: 0,
              status: SubJobCardStatus.IN_STAGE,
              isRework: Boolean(subCard.isRework),
              qrCodeValue: `RFE-JC-${newSubJobCardNo}-${nextStep.stageId.slice(0, 4)}-${Date.now().toString().slice(-4)}`,
              createdById: userId,
            },
          });

          const splitDetail = `Partial movement: Created Split Lot ${newSubJobCard.subJobCardNo} (${netForwardedQty} forwarded, ${remainingQtyAtCurrentStage} remained)`;
          await tx.stageMovementLog.update({
            where: { id: movementLog.id },
            data: {
              remarkType: 'SPLIT_MOVEMENT',
              remarks: dto.remarks ? `${dto.remarks} • ${splitDetail}` : splitDetail,
            },
          });
        }
        if (remainingQtyAtCurrentStage === 0 && !nextStep) {
          await this.checkAndUpdateParentJobCard(tx, subCard.jobCardId);
        }
      } else {
        const remainingQty = Math.max(0, subCard.qty - effectiveRejectedQty);
        const remainingSqm = Number((remainingQty * sqmPerPcb).toFixed(2));
        await tx.subJobCard.update({
          where: { id: subCard.id },
          data: {
            qty: remainingQty,
            totalPcbQty: remainingQty,
            custPnlQty: remainingQty,
            prodPnlQty: remainingQty,
            prodPnlAreaSqm: remainingSqm,
            custPnlAreaSqm: remainingSqm,
            qtyReceived: dto.qtyReceived,
            qtyProcessed: dto.qtyProcessed,
            qtyHold: effectiveHoldQty,
            qtyRejected: subCard.qtyRejected + effectiveRejectedQty,
            status: effectiveHoldQty > 0 ? SubJobCardStatus.ON_HOLD : (remainingQty === 0 ? SubJobCardStatus.REJECTED_SCRAP : SubJobCardStatus.IN_STAGE),
          },
        });
        if (remainingQty === 0) {
          await this.checkAndUpdateParentJobCard(tx, subCard.jobCardId);
        }
      }

      return {
        movementId: movementLog.id,
        splitOccurred,
        subJobCardStatus: (dto.qtyHold || 0) > 0 ? 'ON_HOLD' : 'IN_STAGE',
        newSubJobCard: newSubJobCard
          ? {
              id: newSubJobCard.id,
              subJobCardNo: newSubJobCard.subJobCardNo,
              qty: newSubJobCard.qty,
              currentStageId: newSubJobCard.currentStageId,
            }
          : null,
        remainingAtCurrentStage: {
          subJobCardNo: subCard.subJobCardNo,
          qty: Math.max(0, subCard.qty - dto.qtyForwarded - effectiveRejectedQty),
        },
      };
    });
  }

  private async checkAndUpdateParentJobCard(tx: any, jobCardId: string) {
    const allSubCards = await tx.subJobCard.findMany({ where: { jobCardId } });
    const allDone =
      allSubCards.length > 0 &&
      allSubCards.every(
        (c: any) =>
          c.status === SubJobCardStatus.COMPLETED ||
          c.status === SubJobCardStatus.REJECTED_SCRAP,
      );
    if (allDone) {
      await tx.jobCard.update({
        where: { id: jobCardId },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });
    }
  }
}

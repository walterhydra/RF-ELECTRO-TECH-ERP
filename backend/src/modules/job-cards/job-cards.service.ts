import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { JobCardStatus, SubJobCardStatus, POStatus, RoleCode } from '@prisma/client';
import * as qrcode from 'qrcode';
import * as bcrypt from 'bcryptjs';
import {
  assertCategoryMatches,
  CATEGORY_FLOW_DEFINITIONS,
  CATEGORY_MISMATCH_MESSAGE,
  detectCategoryFromFlowName,
  detectCategoryFromPartCode,
  doesFlowStepsMatchDefinition,
  getSFlowDefinition,
  JobCategory,
  M_FLOW_EXTRA_STAGES,
  normalizeCategory,
  normalizeSFlowName,
  resolveEffectiveJobCategory,
  S_FLOW_EXTRA_STAGES,
} from '../../common/utils/job-category.util';

@Injectable()
export class JobCardsService {
  constructor(private prisma: PrismaService) { }

  async generateFromPo(customerPoId: string, createdById: string, expectedCategory?: string) {
    if (!createdById) {
      const defaultUser = await this.prisma.user.findFirst();
      createdById = defaultUser?.id || '';
    }
    if (!customerPoId) {
      throw new BadRequestException('customerPoId is required');
    }

    const po = await this.prisma.customerPO.findUnique({
      where: { id: customerPoId },
      include: {
        product: {
          include: {
            processFlow: { select: { name: true, category: true } },
          },
        },
        customer: true,
        jobCards: true,
      },
    });

    if (!po) {
      throw new NotFoundException(`Customer PO with ID "${customerPoId}" not found`);
    }

    if (po.status === POStatus.CANCELLED || po.status === POStatus.CLOSED) {
      throw new BadRequestException(`Cannot generate Job Card for PO in status "${po.status}"`);
    }

    if (!po.product || !po.product.processFlowId) {
      throw new BadRequestException(`Product specification card attached to PO lacks a manufacturing process flow`);
    }

    const poCategory: JobCategory =
      detectCategoryFromPartCode(po.product.specCardNo) ||
      normalizeCategory(po.product.processFlow?.category) ||
      detectCategoryFromFlowName(po.product.processFlow?.name) ||
      'D';
    assertCategoryMatches(expectedCategory, {
      category: poCategory,
      rfePartCode: po.product.specCardNo,
      product: po.product,
      processFlowMaster: po.product.processFlow,
    });

    // Generate sequential jobCardNo safely
    const lastJc = await this.prisma.jobCard.findFirst({
      orderBy: { createdAt: 'desc' },
    });

    let nextNum = 1;
    if (lastJc && lastJc.jobCardNo) {
      const match = lastJc.jobCardNo.match(/\d+$/);
      if (match) {
        const parsed = parseInt(match[0], 10);
        if (!isNaN(parsed)) {
          nextNum = parsed + 1;
        }
      }
    }
    const jobCardNo = `JC${String(nextNum).padStart(3, '0')}`;
    const qrCodeValue = `RFE-JC-${jobCardNo}-${Date.now().toString().slice(-4)}`;

    return this.prisma.$transaction(async (tx) => {
      const jobCard = await tx.jobCard.create({
        data: {
          jobCardNo,
          category: poCategory,
          rfePartCode: po.product.specCardNo || null,
          customerPoId,
          productId: po.productId,
          processFlowMasterId: po.product.processFlowId,
          totalQty: po.orderQty,
          status: JobCardStatus.CREATED,
          qrCodeValue,
          createdById,
        },
        include: {
          customerPO: {
            include: { customer: true },
          },
          product: true,
          processFlowMaster: true,
          subJobCards: true,
        },
      });

      // Update PO status
      await tx.customerPO.update({
        where: { id: customerPoId },
        data: { status: POStatus.IN_PRODUCTION },
      });

      return jobCard;
    }, { maxWait: 15000, timeout: 30000 });
  }

  async findAll(
    query?: {
      status?: JobCardStatus;
      customerPoId?: string;
      productId?: string;
      search?: string;
      stageId?: string;
      assignedStageId?: string;
      stageName?: string;
      stage?: string;
      assignedStage?: string;
      [key: string]: any;
    },
    user?: any,
  ) {
    const where: any = {};
    if (query?.status) where.status = query.status;
    if (query?.customerPoId) where.customerPoId = query.customerPoId;
    if (query?.productId) where.productId = query.productId;
    if (query?.search) {
      where.OR = [
        { jobCardNo: { contains: query.search, mode: 'insensitive' } },
        { customerPO: { poNo: { contains: query.search, mode: 'insensitive' } } },
        { product: { name: { contains: query.search, mode: 'insensitive' } } },
        { product: { code: { contains: query.search, mode: 'insensitive' } } },
        { rfePartCode: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    const rawJobCards = await this.prisma.jobCard.findMany({
      where,
      include: {
        customerPO: {
          include: { customer: true },
        },
        product: true,
        processFlowMaster: {
          include: {
            steps: {
              include: { stage: true },
              orderBy: { stepOrder: 'asc' },
            },
          },
        },
        createdBy: {
          select: { id: true, name: true, email: true, role: true },
        },
        dispatches: {
          include: {
            createdBy: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        subJobCards: {
          include: { currentStage: true },
          orderBy: { subJobCardNo: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const requestedCategory = normalizeCategory(query?.category);
    const jobCards = requestedCategory
      ? rawJobCards.filter((jc) => resolveEffectiveJobCategory(jc) === requestedCategory)
      : rawJobCards;

    // Batch fetch all sub-job card rejection logs & last movements in 2 single queries instead of N+1 sequential loop queries
    const allSubCards = jobCards.flatMap((jc) => jc.subJobCards || []);
    const allSubCardIds = allSubCards.map((s) => s.id);

    const [allRejectionLogs, allLastMovements] = await Promise.all([
      allSubCardIds.length > 0
        ? this.prisma.stageMovementLog.findMany({
          where: {
            subJobCardId: { in: allSubCardIds },
            qtyRejected: { gt: 0 },
          },
          include: { stage: true },
          orderBy: { createdAt: 'asc' },
        }).catch(() => [])
        : [],
      allSubCardIds.length > 0
        ? this.prisma.stageMovementLog.findMany({
          where: { subJobCardId: { in: allSubCardIds } },
          include: {
            createdBy: { select: { id: true, name: true, email: true, role: true } },
            stage: true,
          },
          orderBy: { createdAt: 'desc' },
        }).catch(() => [])
        : [],
    ]);

    // Group rejection logs by subJobCardId in memory O(1)
    const rejectionLogsBySubId = new Map<string, any[]>();
    for (const log of allRejectionLogs) {
      const logs = rejectionLogsBySubId.get(log.subJobCardId) || [];
      logs.push(log);
      rejectionLogsBySubId.set(log.subJobCardId, logs);
    }

    // Group last movement by subJobCardId in memory O(1)
    const lastMovementBySubId = new Map<string, any>();
    for (const log of allLastMovements) {
      if (!lastMovementBySubId.has(log.subJobCardId)) {
        lastMovementBySubId.set(log.subJobCardId, log);
      }
    }

    // Auto-correct sub-job card PCB quantities & calculate rejection logs in memory
    for (const jc of jobCards) {
      if (jc.subJobCards && jc.subJobCards.length > 0) {
        const masterPcbQty = Number(jc.totalPcbQty || jc.custPnlQty || (jc.prodPnlQty ? jc.prodPnlQty * 4 : 0));

        jc.subJobCards.forEach((sub, subIdx) => {
          // Do not resurrect explicit 0-qty (scrapped/empty) lots back to masterPcbQty
          const subPcbQty =
            sub.totalPcbQty !== null && sub.totalPcbQty !== undefined
              ? sub.totalPcbQty
              : sub.qty !== null && sub.qty !== undefined
                ? sub.qty
                : masterPcbQty;

          let cleanNo = sub.subJobCardNo;
          const isReworkLot = Boolean((sub as any).isRework) || /-RW\d+$/i.test(cleanNo || '');

          // 1. Preserve -RW* rework suffixes untouched
          if (!isReworkLot) {
            if (jc.subJobCards.length <= 1) {
              cleanNo = jc.jobCardNo;
            } else if (subIdx === 0 && (cleanNo === `${jc.jobCardNo}-1` || cleanNo === jc.jobCardNo || !cleanNo.startsWith(`${jc.jobCardNo}-`))) {
              cleanNo = jc.jobCardNo;
            }
          }

          if (sub.totalPcbQty !== subPcbQty || sub.qty !== subPcbQty || sub.subJobCardNo !== cleanNo) {
            sub.totalPcbQty = subPcbQty;
            sub.qty = subPcbQty;
            sub.custPnlQty = subPcbQty;
            sub.prodPnlQty = subPcbQty > 0 ? Math.ceil(subPcbQty / 4) : 0;
            sub.subJobCardNo = cleanNo;
            // Read-only enrichment inside GET — do not mutate DB on GET requests
          }
        });

        // Collect rejection logs from in-memory map in 0ms
        const subCardIds = jc.subJobCards.map((s) => s.id);
        const rejectionLogs = subCardIds.flatMap((subId) => rejectionLogsBySubId.get(subId) || []);

        const jcCanonicalArea = Number(jc.custPnlAreaSqm || jc.prodPnlAreaSqm || 0);
        const jcCanonicalPcb = Number(jc.totalPcbQty || jc.custPnlQty || (jc.prodPnlQty ? jc.prodPnlQty * 4 : 0) || jc.totalQty || 0);
        let totalRejectedPcb = 0;
        let totalRejectedArea = 0;
        const formattedLogs = rejectionLogs.map((log) => {
          totalRejectedPcb += log.qtyRejected || 0;
          const sqm = jcCanonicalArea > 0 && jcCanonicalPcb > 0
            ? Number(((jcCanonicalArea * log.qtyRejected) / jcCanonicalPcb).toFixed(3))
            : 0;
          totalRejectedArea += sqm;
          return {
            stageName: log.stage?.name || '1. SHEARING',
            rejectedPcbQty: log.qtyRejected,
            rejectedAreaSqm: sqm,
            remark: log.remarks || 'Stage Rejection',
            timestamp: log.createdAt ? log.createdAt.toISOString() : new Date().toISOString(),
          };
        });

        (jc as any).rejectedPcbQty = totalRejectedPcb;
        (jc as any).rejectedAreaSqm = Number(totalRejectedArea.toFixed(2));
        (jc as any).rejectionLogs = formattedLogs;

        // Fetch last movement log from in-memory map in 0ms
        let lastMovement: any = null;
        for (const subId of subCardIds) {
          const movement = lastMovementBySubId.get(subId);
          if (movement) {
            if (!lastMovement || new Date(movement.createdAt) > new Date(lastMovement.createdAt)) {
              lastMovement = movement;
            }
          }
        }

        if (lastMovement) {
          (jc as any).lastMovementBy = lastMovement.createdBy;
          (jc as any).lastMovementAt = lastMovement.createdAt;
          (jc as any).lastMovementStage = lastMovement.stage?.name;
          if (jc.status === JobCardStatus.COMPLETED || jc.status === 'READY_FOR_DISPATCH' || jc.status === 'DISPATCHED' || jc.status === 'DELIVERED') {
            (jc as any).completedBy = lastMovement.createdBy;
            if (!jc.completedAt) {
              (jc as any).completedAt = lastMovement.createdAt;
            }
          }
        }

        // Populate active stage info directly on job card object for client sync
        const effectiveCat = resolveEffectiveJobCategory(jc);
        (jc as any).category = effectiveCat;
        const flowSteps = (jc.processFlowMaster as any)?.steps || [];
        const isMCat = effectiveCat === 'M';
        const isSCat = effectiveCat === 'S';
        const sFlowDef = isSCat ? getSFlowDefinition((jc.processFlowMaster as any)?.name) : null;
        const m1CanonicalStages = CATEGORY_FLOW_DEFINITIONS.M[0].stageNames;
        const resolveM1StageInfo = (rawName?: string | null) => {
          const clean = String(rawName || '').trim().toLowerCase().replace(/^\d+[\.\s\-]+/, '').replace(/[^a-z0-9]/g, '');
          let idx = m1CanonicalStages.findIndex((ms) => ms.toLowerCase().replace(/^\d+[\.\s\-]+/, '').replace(/[^a-z0-9]/g, '') === clean);
          if (idx < 0 && clean === 'vg') idx = m1CanonicalStages.findIndex((ms) => ms.toLowerCase().includes('v-cut'));
          if (idx < 0 && clean === 'premaskqcaoi') idx = m1CanonicalStages.findIndex((ms) => ms.toLowerCase().includes('premask-qc'));
          if (idx < 0 && clean === 'shearing') idx = 0;
          if (idx < 0) idx = 0;
          return { idx, name: m1CanonicalStages[idx] };
        };
        const resolveSStageInfo = (rawName?: string | null) => {
          const sStages = sFlowDef?.stageNames || CATEGORY_FLOW_DEFINITIONS.S[0].stageNames;
          const clean = String(rawName || '').trim().toLowerCase().replace(/^\d+[\.\s\-]+/, '').replace(/[^a-z0-9]/g, '');
          let idx = sStages.findIndex((ss) => ss.toLowerCase().replace(/^\d+[\.\s\-]+/, '').replace(/[^a-z0-9]/g, '') === clean);
          if (idx < 0 && clean === 'vg') idx = sStages.findIndex((ss) => ss.toLowerCase().includes('v-cut'));
          if (idx < 0 && clean === 'shearing') idx = 0;
          if (idx < 0) idx = 0;
          return { idx, name: sStages[idx] };
        };
        const flowStageNames: string[] = isMCat
          ? m1CanonicalStages
          : isSCat && sFlowDef
            ? sFlowDef.stageNames
            : flowSteps.length > 0
              ? flowSteps.map((s: any) => s.stage?.name).filter(Boolean)
              : [];
        (jc as any).flowStages = flowStageNames;
        const firstFlowStageName = flowStageNames[0] || '1. SHEARING';
        const lastFlowStageName = flowStageNames[flowStageNames.length - 1] || '20. PACKING';
        const lastFlowStageIndex = flowStageNames.length > 0 ? flowStageNames.length - 1 : 19;

        const isUnlaunchedCard =
          jc.status === JobCardStatus.CREATED ||
          (jc.status as string) === 'NOT_LAUNCHED' ||
          (jc.status as string) === 'UNLAUNCHED' ||
          (jc.status as string) === 'PENDING_LAUNCH';

        if (isUnlaunchedCard) {
          (jc as any).currentStageName = firstFlowStageName;
          (jc as any).currentStageIndex = 0;
        } else if (
          jc.status === JobCardStatus.COMPLETED ||
          jc.status === 'READY_FOR_DISPATCH' ||
          jc.status === 'DISPATCHED' ||
          jc.status === 'DELIVERED'
        ) {
          (jc as any).currentStageName = lastFlowStageName;
          (jc as any).currentStageIndex = lastFlowStageIndex;
        } else {
          const sortedSubCards = [...(jc.subJobCards || [])]
            .filter((s: any) => s.status !== 'PENDING_LAUNCH' && s.status !== 'CREATED')
            .sort((a: any, b: any) => {
              const idxA = isMCat
                ? resolveM1StageInfo(a.currentStage?.name).idx
                : isSCat
                  ? resolveSStageInfo(a.currentStage?.name).idx
                  : flowSteps.length > 0
                    ? flowSteps.findIndex((fs: any) => fs.stageId === a.currentStageId)
                    : (a.currentStage?.defaultOrder || 0);
              const idxB = isMCat
                ? resolveM1StageInfo(b.currentStage?.name).idx
                : isSCat
                  ? resolveSStageInfo(b.currentStage?.name).idx
                  : flowSteps.length > 0
                    ? flowSteps.findIndex((fs: any) => fs.stageId === b.currentStageId)
                    : (b.currentStage?.defaultOrder || 0);
              return idxB - idxA;
            });
          const topSub = sortedSubCards[0];
          if (topSub && topSub.currentStage) {
            if (isMCat) {
              const mInfo = resolveM1StageInfo(topSub.currentStage.name);
              (jc as any).currentStageName = mInfo.name;
              (jc as any).currentStageIndex = mInfo.idx;
            } else if (isSCat) {
              const sInfo = resolveSStageInfo(topSub.currentStage.name);
              (jc as any).currentStageName = sInfo.name;
              (jc as any).currentStageIndex = sInfo.idx;
            } else {
              (jc as any).currentStageName = topSub.currentStage.name;
              const flowIdx = flowSteps.length > 0
                ? flowSteps.findIndex((fs: any) => fs.stageId === topSub.currentStageId || fs.stage?.name === topSub.currentStage?.name)
                : -1;
              (jc as any).currentStageIndex = flowIdx >= 0 ? flowIdx : Math.max(0, (topSub.currentStage.defaultOrder || 1) - 1);
            }
          } else {
            (jc as any).currentStageName = firstFlowStageName;
            (jc as any).currentStageIndex = 0;
          }
        }
      } else {
        const effectiveCat = resolveEffectiveJobCategory(jc);
        (jc as any).category = effectiveCat;
        const flowSteps = (jc.processFlowMaster as any)?.steps || [];
        const flowStageNames: string[] = effectiveCat === 'M'
          ? CATEGORY_FLOW_DEFINITIONS.M[0].stageNames
          : effectiveCat === 'S'
            ? getSFlowDefinition((jc.processFlowMaster as any)?.name).stageNames
            : flowSteps.length > 0
              ? flowSteps.map((s: any) => s.stage?.name).filter(Boolean)
              : [];
        (jc as any).flowStages = flowStageNames;
        if (
          jc.status === JobCardStatus.COMPLETED ||
          jc.status === 'READY_FOR_DISPATCH' ||
          jc.status === 'DISPATCHED' ||
          jc.status === 'DELIVERED'
        ) {
          (jc as any).currentStageName = flowStageNames[flowStageNames.length - 1] || '20. PACKING';
          (jc as any).currentStageIndex = flowStageNames.length > 0 ? flowStageNames.length - 1 : 19;
        } else {
          (jc as any).currentStageName = flowStageNames[0] || '1. SHEARING';
          (jc as any).currentStageIndex = 0;
        }
      }
    }



    // Helper to normalize stage names (e.g. "2. DRILLING", "DRILLING", "drilling" -> "drilling")
    const normalizeStageSlug = (s: string) => {
      return String(s || '')
        .toLowerCase()
        .replace(/^\d+\.\s*/, '')
        .replace(/[^a-z0-9]/g, '')
        .trim();
    };

    // Stage filtering criteria: only if explicitly requested via query parameter AND not 'ALL'
    const queryStage = query?.stageName || query?.stage || query?.assignedStage;
    const isExplicitAll = queryStage && (queryStage.toUpperCase() === 'ALL' || queryStage.toUpperCase().includes('ALL STAGES'));

    const roleName = String(user?.roleName || user?.role || user?.role?.name || user?.roleCode || '').toUpperCase();
    const userStageId = user?.assignedStageId || user?.assignedStage?.id;
    const userStageName = user?.assignedStageName || user?.assignedStage?.name || (typeof user?.assignedStage === 'string' ? user.assignedStage : null);
    const hasAssignedStage = Boolean(userStageId || (userStageName && userStageName.toUpperCase() !== 'ALL'));

    const isSuperAdmin =
      !hasAssignedStage &&
      (roleName.includes('SUPER') ||
        roleName.includes('ADMIN') ||
        roleName.includes('MASTER') ||
        roleName.includes('PLANNER'));

    const isOperator =
      !isSuperAdmin &&
      (hasAssignedStage ||
        roleName === 'NORMAL_USER' ||
        roleName === 'PROCESS_OPERATOR' ||
        roleName === 'NORMAL' ||
        roleName === 'OPERATOR' ||
        roleName.includes('OPERATOR') ||
        roleName.includes('QC'));

    const targetStageId =
      isOperator && hasAssignedStage
        ? (userStageId || null)
        : !isExplicitAll
          ? (query?.stageId || query?.assignedStageId || (isOperator ? userStageId : null))
          : null;
    const targetStageRaw =
      isOperator && hasAssignedStage
        ? (userStageName || null)
        : !isExplicitAll
          ? (queryStage || (isOperator ? userStageName : null))
          : null;
    const targetStageSlug = targetStageRaw ? normalizeStageSlug(targetStageRaw) : null;

    // Apply strict stage isolation ONLY if an operator or a specific non-ALL stage was requested
    if ((isOperator && (targetStageId || targetStageSlug)) || (!isExplicitAll && queryStage && (targetStageId || targetStageSlug))) {
      const filteredCards = jobCards.map((jc: any) => {
        const cardStageSlug = normalizeStageSlug(jc.currentStageName);
        const cardMatches = (targetStageId && jc.currentStageId === targetStageId) || (targetStageSlug && cardStageSlug === targetStageSlug);

        const cardCatForLaunch = resolveEffectiveJobCategory(jc);
        const isShearingTarget =
          cardCatForLaunch === 'M'
            ? (targetStageSlug === 'ilshearing' || targetStageSlug === '1ilshearing')
            : (targetStageSlug === 'shearing' || targetStageSlug === '1shearing');
        const isCardFinalized =
          jc.status === 'COMPLETED' ||
          jc.status === 'READY_FOR_DISPATCH' ||
          jc.status === 'DISPATCHED' ||
          jc.status === 'DELIVERED';
        const isCardUnlaunched =
          jc.status === 'CREATED' ||
          jc.status === 'PENDING_LAUNCH' ||
          jc.status === 'NOT_LAUNCHED' ||
          jc.status === 'UNLAUNCHED' ||
          (!jc.launchedAt && !isCardFinalized);

        // CRITICAL: If this card is unlaunched, it MUST NEVER appear in any stage other than Shearing!
        if (isCardUnlaunched && !isShearingTarget) {
          return null;
        }

        // If job card has sub-lots, check if any sub-lot is at this stage
        if (jc.subJobCards && Array.isArray(jc.subJobCards) && jc.subJobCards.length > 0) {
          const matchingSubs = jc.subJobCards.filter((s: any) => {
            const isSubUnlaunched = s.status === 'PENDING_LAUNCH' || s.status === 'CREATED' || isCardUnlaunched;
            if (isSubUnlaunched) {
              return isShearingTarget;
            }
            if (targetStageId && s.currentStageId === targetStageId) return true;
            const subStageSlug = normalizeStageSlug(s.currentStage?.name || '');
            if (targetStageSlug && subStageSlug === targetStageSlug) return true;
            return false;
          });

          if (matchingSubs.length > 0) {
            // Recalculate WIP PCB qty & area scoped to this stage's lots only
            const stagePcbQty = matchingSubs.reduce((acc: number, cur: any) => acc + (cur.totalPcbQty || cur.qty || 0), 0);
            const stageAreaSqm = Number(
              matchingSubs.reduce((acc: number, cur: any) => acc + (cur.custPnlAreaSqm || cur.prodPnlAreaSqm || 0), 0).toFixed(2)
            );

            return {
              ...jc,
              subJobCards: matchingSubs,
              totalPcbQty: stagePcbQty || jc.totalPcbQty,
              custPnlQty: stagePcbQty || jc.custPnlQty,
              prodPnlQty: Math.ceil((stagePcbQty || jc.totalPcbQty) / 4),
              custPnlAreaSqm: stageAreaSqm || jc.custPnlAreaSqm,
              prodPnlAreaSqm: stageAreaSqm || jc.prodPnlAreaSqm,
              currentStageName: matchingSubs[0].currentStage?.name || jc.currentStageName,
              _matchedStage: true,
            };
          }
        }

        // If targeting Shearing stage, include unlaunched cards so operator can launch them
        if (isShearingTarget && isCardUnlaunched) {
          return {
            ...jc,
            _matchedStage: true,
          };
        }

        // If no sub-lots, check if the parent job card itself is at this stage (NEVER if unlaunched!)
        if (cardMatches && !isCardUnlaunched) {
          return {
            ...jc,
            _matchedStage: true,
          };
        }

        return null;
      }).filter((jc): jc is any => jc !== null && jc._matchedStage === true);

      return filteredCards;
    }

    return jobCards;
  }

  async findOne(id: string, client: any = this.prisma) {
    const db = client || this.prisma;
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

    let jobCard: any = null;
    try {
      if (isUuid) {
        jobCard = await db.jobCard.findUnique({
          where: { id },
          include: {
            customerPO: { include: { customer: true } },
            product: true,
            processFlowMaster: {
              include: {
                steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } },
              },
            },
            subJobCards: {
              include: {
                currentStage: true,
                movements: { include: { stage: true }, orderBy: { createdAt: 'asc' } },
              },
              orderBy: { subJobCardNo: 'asc' },
            },
          },
        });
      } else {
        jobCard = await db.jobCard.findFirst({
          where: { jobCardNo: { equals: id, mode: 'insensitive' } },
          include: {
            customerPO: { include: { customer: true } },
            product: true,
            processFlowMaster: {
              include: {
                steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } },
              },
            },
            subJobCards: {
              include: {
                currentStage: true,
                movements: { include: { stage: true }, orderBy: { createdAt: 'asc' } },
              },
              orderBy: { subJobCardNo: 'asc' },
            },
          },
        });
      }
    } catch (err1: any) {
      console.error('findOne full include failed:', err1?.message || err1);
      try {
        if (isUuid) {
          jobCard = await db.jobCard.findUnique({
            where: { id },
            include: {
              customerPO: { include: { customer: true } },
              product: true,
              processFlowMaster: true,
              subJobCards: true,
            },
          });
        } else {
          jobCard = await db.jobCard.findFirst({
            where: { jobCardNo: { equals: id, mode: 'insensitive' } },
            include: {
              customerPO: { include: { customer: true } },
              product: true,
              processFlowMaster: true,
              subJobCards: true,
            },
          });
        }
      } catch (err2: any) {
        console.error('findOne simple include failed:', err2?.message || err2);
        try {
          jobCard = isUuid
            ? await db.jobCard.findUnique({ where: { id } })
            : await db.jobCard.findFirst({ where: { jobCardNo: { equals: id, mode: 'insensitive' } } });
        } catch (err3: any) {
          console.error('findOne plain query failed:', err3?.message || err3);
          throw new BadRequestException(`Database query error: ${err3?.message || 'Unknown Prisma error'}`);
        }
      }
    }

    if (!jobCard) {
      // Check if scanned code is a SubJobCard Number (e.g. 26-27-3781-A or 26-27-3781-1)
      const sub = await db.subJobCard.findFirst({
        where: isUuid ? { OR: [{ id }, { subJobCardNo: { equals: id, mode: 'insensitive' } }] } : { subJobCardNo: { equals: id, mode: 'insensitive' } },
        include: {
          jobCard: {
            include: {
              customerPO: { include: { customer: true } },
              product: true,
              processFlowMaster: {
                include: {
                  steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } },
                },
              },
              subJobCards: {
                include: {
                  currentStage: true,
                  movements: { include: { stage: true }, orderBy: { createdAt: 'asc' } },
                },
                orderBy: { subJobCardNo: 'asc' },
              },
            },
          },
        },
      }).catch(() => null);

      if (sub && sub.jobCard) {
        jobCard = sub.jobCard;
      }
    }

    if (!jobCard) {
      throw new NotFoundException(`Job Card with ID "${id}" not found`);
    }

    const flowStepsForIdx = (jobCard as any).processFlowMaster?.steps || [];
    const effectiveFindOneCat = resolveEffectiveJobCategory(jobCard as any);
    (jobCard as any).category = effectiveFindOneCat;
    const findOneCanonicalStages =
      effectiveFindOneCat === 'S'
        ? getSFlowDefinition((jobCard as any).processFlowMaster?.name).stageNames
        : effectiveFindOneCat === 'M'
          ? CATEGORY_FLOW_DEFINITIONS.M[0].stageNames
          : CATEGORY_FLOW_DEFINITIONS.D[0].stageNames;
    const sortedSubCards = [...((jobCard as any).subJobCards || [])].sort((a: any, b: any) => {
      const orderA = flowStepsForIdx.length > 0
        ? flowStepsForIdx.findIndex((fs: any) => fs.stageId === a.currentStageId)
        : (a.currentStage?.defaultOrder || 0);
      const orderB = flowStepsForIdx.length > 0
        ? flowStepsForIdx.findIndex((fs: any) => fs.stageId === b.currentStageId)
        : (b.currentStage?.defaultOrder || 0);
      return orderB - orderA;
    });
    const topSub = sortedSubCards[0];
    if (topSub && topSub.currentStage) {
      (jobCard as any).currentStageName = topSub.currentStage.name;
      const stepMatchIdx = flowStepsForIdx.length > 0
        ? flowStepsForIdx.findIndex((fs: any) => fs.stageId === topSub.currentStageId || fs.stage?.name === topSub.currentStage?.name)
        : -1;
      (jobCard as any).currentStageIndex = stepMatchIdx >= 0 ? stepMatchIdx : Math.max(0, (topSub.currentStage.defaultOrder || 1) - 1);
    } else if (
      jobCard.status === JobCardStatus.COMPLETED ||
      jobCard.status === 'READY_FOR_DISPATCH' ||
      jobCard.status === 'DISPATCHED' ||
      jobCard.status === 'DELIVERED'
    ) {
      const lastFlowStep = flowStepsForIdx.length > 0 ? flowStepsForIdx[flowStepsForIdx.length - 1] : null;
      (jobCard as any).currentStageName =
        lastFlowStep?.stage?.name || findOneCanonicalStages[findOneCanonicalStages.length - 1] || '20. PACKING';
      (jobCard as any).currentStageIndex =
        flowStepsForIdx.length > 0 ? flowStepsForIdx.length - 1 : Math.max(0, findOneCanonicalStages.length - 1);
    } else {
      const firstFlowStep = flowStepsForIdx.length > 0 ? flowStepsForIdx[0] : null;
      (jobCard as any).currentStageName = firstFlowStep?.stage?.name || findOneCanonicalStages[0] || '1. SHEARING';
      (jobCard as any).currentStageIndex = 0;
    }

    return jobCard;
  }

  async seedCloudDb() {
    try {
      const deps = await this.ensureDependencies();
      const seeded: string[] = [];

      const defaultCards = [
        { jobCardNo: 'JC001', customerCode: 'CUST-RF045', rfePartCode: 'D3625', customerPartNo: 'EV-900W-WP-TO247', priority: 'NORMAL', prodPnlQty: 40, custPnlQty: 160, totalPcbQty: 160, prodPnlAreaSqm: 50, custPnlAreaSqm: 45, autoLaunch: true },
        { jobCardNo: 'JC002', customerCode: 'CUST-RF045', rfePartCode: 'D3625', customerPartNo: 'EV-900W-WP-TO247', priority: 'HIGH', prodPnlQty: 80, custPnlQty: 320, totalPcbQty: 320, prodPnlAreaSqm: 100, custPnlAreaSqm: 90, autoLaunch: true },
        { jobCardNo: 'JC003', customerCode: 'CUST-RF045', rfePartCode: 'D3625', customerPartNo: 'EV-900W-WP-TO247', priority: 'URGENT', prodPnlQty: 20, custPnlQty: 80, totalPcbQty: 80, prodPnlAreaSqm: 25, custPnlAreaSqm: 22.5, autoLaunch: true },
        { jobCardNo: 'JC004', customerCode: 'CUST-RF045', rfePartCode: 'D3625', customerPartNo: 'EV-900W-WP-TO247', priority: 'NORMAL', prodPnlQty: 50, custPnlQty: 200, totalPcbQty: 200, prodPnlAreaSqm: 62.5, custPnlAreaSqm: 56.25, autoLaunch: true },
        { jobCardNo: 'JC005', customerCode: 'CUST-RF045', rfePartCode: 'D3625', customerPartNo: 'EV-900W-WP-TO247', priority: 'HIGH', prodPnlQty: 30, custPnlQty: 120, totalPcbQty: 120, prodPnlAreaSqm: 37.5, custPnlAreaSqm: 33.75, autoLaunch: true },
        { jobCardNo: 'JC006', customerCode: 'CUST-RF045', rfePartCode: 'D3625', customerPartNo: 'EV-900W-WP-TO247', priority: 'NORMAL', prodPnlQty: 60, custPnlQty: 240, totalPcbQty: 240, prodPnlAreaSqm: 75, custPnlAreaSqm: 67.5, autoLaunch: true },
        { jobCardNo: 'JC007', customerCode: 'CUST-RF045', rfePartCode: 'D3625', customerPartNo: 'EV-900W-WP-TO247', priority: 'NORMAL', prodPnlQty: 45, custPnlQty: 180, totalPcbQty: 180, prodPnlAreaSqm: 56.25, custPnlAreaSqm: 50.62, autoLaunch: true },
        { jobCardNo: 'JC008', customerCode: 'CUST-RF045', rfePartCode: 'D3625', customerPartNo: 'EV-900W-WP-TO247', priority: 'HIGH', prodPnlQty: 70, custPnlQty: 280, totalPcbQty: 280, prodPnlAreaSqm: 87.5, custPnlAreaSqm: 78.75, autoLaunch: true },
        { jobCardNo: 'JC009', customerCode: 'CUST-RF045', rfePartCode: 'D3625', customerPartNo: 'EV-900W-WP-TO247', priority: 'URGENT', prodPnlQty: 25, custPnlQty: 100, totalPcbQty: 100, prodPnlAreaSqm: 31.25, custPnlAreaSqm: 28.12, autoLaunch: true },
        { jobCardNo: '26-27-0010', customerCode: 'CUST-RF045', rfePartCode: 'D3625', customerPartNo: 'EV-900W-WP-TO247', priority: 'NORMAL', prodPnlQty: 100, custPnlQty: 400, totalPcbQty: 400, prodPnlAreaSqm: 125, custPnlAreaSqm: 112.5, autoLaunch: true },
        { jobCardNo: '26-27-0011', customerCode: 'CUST-RF045', rfePartCode: 'D3625', customerPartNo: 'EV-900W-WP-TO247', priority: 'NORMAL', prodPnlQty: 40, custPnlQty: 160, totalPcbQty: 160, prodPnlAreaSqm: 50, custPnlAreaSqm: 45, autoLaunch: false },
        { jobCardNo: '26-27-0012', customerCode: 'CUST-RF045', rfePartCode: 'D3625', customerPartNo: 'EV-900W-WP-TO247', priority: 'NORMAL', prodPnlQty: 60, custPnlQty: 240, totalPcbQty: 240, prodPnlAreaSqm: 75, custPnlAreaSqm: 67.5, autoLaunch: false },
      ];

      for (const cardData of defaultCards) {
        try {
          await this.createJobCard(cardData, deps.defaultUser.id);
          seeded.push(cardData.jobCardNo);
        } catch (err: any) {
          console.error(`Seed card ${cardData.jobCardNo} failed:`, err?.message);
        }
      }

      const allCards = await this.prisma.jobCard.findMany({
        include: {
          customerPO: { include: { customer: true } },
          product: true,
          processFlowMaster: true,
          subJobCards: { include: { currentStage: true }, orderBy: { subJobCardNo: 'asc' } },
        },
        orderBy: { createdAt: 'desc' },
      });

      return allCards;
    } catch (error: any) {
      console.error('seedCloudDb error:', error);
      return {
        success: false,
        error: error?.message || String(error),
        stack: error?.stack,
      };
    }
  }

  async splitJobCard(id: string, splitsInput: any, createdById: string) {
    if (!createdById) {
      const defaultUser = await this.prisma.user.findFirst();
      createdById = defaultUser?.id || '';
    }
    const jobCard = await this.findOne(id);
    if (splitsInput && !Array.isArray(splitsInput) && (splitsInput.expectedCategory || splitsInput.category)) {
      assertCategoryMatches(splitsInput.expectedCategory || splitsInput.category, jobCard);
    }

    if (jobCard.status !== JobCardStatus.CREATED && jobCard.status !== JobCardStatus.NOT_LAUNCHED) {
      throw new BadRequestException(`Cannot split Job Card that is already in status "${jobCard.status}". Splits can only occur before production launch.`);
    }

    // Normalize splits payload format ({ splits: [...] }, { quantities: [...] }, or raw Array)
    let rawSplits: any[] = [];
    if (Array.isArray(splitsInput)) {
      rawSplits = splitsInput;
    } else if (splitsInput && Array.isArray(splitsInput.splits)) {
      rawSplits = splitsInput.splits;
    } else if (splitsInput && Array.isArray(splitsInput.quantities)) {
      rawSplits = splitsInput.quantities;
    }

    const splits = rawSplits.map((item) => {
      if (typeof item === 'number') return { qty: item };
      if (typeof item === 'string') return { qty: parseInt(item, 10) || 0 };
      if (item && typeof item.qty !== 'undefined') return { qty: Number(item.qty) };
      return { qty: 0 };
    });

    if (!splits || splits.length === 0) {
      throw new BadRequestException('splits array is required and cannot be empty');
    }

    let totalSplitQty = 0;
    for (const split of splits) {
      const qty = Number(split.qty);
      if (isNaN(qty) || qty <= 0 || !Number.isInteger(qty)) {
        throw new BadRequestException('Each split quantity must be a positive integer');
      }
      totalSplitQty += qty;
    }

    if (totalSplitQty !== jobCard.totalQty) {
      throw new BadRequestException(
        `Quantity sum of Sub Job Cards (${totalSplitQty}) must equal total Job Card quantity (${jobCard.totalQty})`
      );
    }

    await this.prisma.$transaction(async (tx) => {
      // Delete any pre-existing unlaunched sub-job cards for this parent
      await tx.subJobCard.deleteMany({
        where: { jobCardId: jobCard.id, status: SubJobCardStatus.PENDING_LAUNCH },
      });

      const createdSubCards = [];
      for (let i = 0; i < splits.length; i++) {
        // Rule 2: Single lot stays identical to jobCardNo; split lots get uppercase letter suffixes (-A, -B, -C)
        const toLetters = (idx: number): string => {
          let n = idx;
          let res = '';
          do {
            res = String.fromCharCode(65 + (n % 26)) + res;
            n = Math.floor(n / 26) - 1;
          } while (n >= 0);
          return res;
        };
        const subJobCardNo = splits.length <= 1 ? jobCard.jobCardNo : `${jobCard.jobCardNo}-${toLetters(i)}`;
        const qrCodeValue = `RFE-SJC-${subJobCardNo}-${Date.now().toString().slice(-4)}`;
        const subQty = Number(splits[i].qty);
        const ratio = jobCard.totalQty > 0 ? subQty / jobCard.totalQty : 1;

        const subCard = await tx.subJobCard.create({
          data: {
            subJobCardNo,
            jobCardId: jobCard.id,
            qty: subQty,
            prodPnlQty: subQty,
            totalPcbQty: jobCard.totalPcbQty ? Math.round(jobCard.totalPcbQty * ratio) : null,
            prodPnlAreaSqm: jobCard.prodPnlAreaSqm ? Number((jobCard.prodPnlAreaSqm * ratio).toFixed(2)) : null,
            custPnlAreaSqm: jobCard.custPnlAreaSqm ? Number((jobCard.custPnlAreaSqm * ratio).toFixed(2)) : null,
            status: SubJobCardStatus.PENDING_LAUNCH,
            qrCodeValue,
            createdById,
          },
        });
        createdSubCards.push(subCard);
      }

      return id;
    }, { maxWait: 15000, timeout: 30000 });

    return this.findOne(id);
  }

  private async ensureDependencies() {
    let superAdminRole = await this.prisma.role.findFirst({
      where: { name: RoleCode.SUPER_ADMIN },
    }).catch(() => null);

    if (!superAdminRole) {
      superAdminRole = await this.prisma.role.findFirst().catch(() => null);
    }

    if (!superAdminRole) {
      try {
        superAdminRole = await this.prisma.role.create({
          data: { name: RoleCode.SUPER_ADMIN, description: 'Super Administrator' },
        });
      } catch (e: any) {
        console.error('Failed to create superAdminRole:', e?.message || e);
        superAdminRole = await this.prisma.role.findFirst().catch(() => null);
      }
    }

    let defaultUser = await this.prisma.user.findFirst().catch(() => null);
    if (!defaultUser && superAdminRole) {
      try {
        const defaultPasswordHash = await bcrypt.hash('Admin@123', 10);
        defaultUser = await this.prisma.user.create({
          data: {
            name: 'System Admin',
            email: 'admin@rfelectro.com',
            passwordHash: defaultPasswordHash,
            roleId: superAdminRole.id,
          },
        });
      } catch (e: any) {
        console.error('Failed to create default user:', e?.message || e);
        defaultUser = await this.prisma.user.findFirst().catch(() => null);
      }
    }

    if (!defaultUser) {
      // Direct attempt without superAdminRole check to get exact error
      try {
        let role = superAdminRole;
        if (!role) {
          role = await this.prisma.role.upsert({
            where: { name: RoleCode.SUPER_ADMIN },
            update: {},
            create: { name: RoleCode.SUPER_ADMIN, description: 'Super Administrator' },
          });
        }
        const defaultPasswordHash = await bcrypt.hash('Admin@123', 10);
        defaultUser = await this.prisma.user.create({
          data: {
            name: 'System Admin',
            email: `admin_${Date.now()}@rfelectro.com`,
            passwordHash: defaultPasswordHash,
            roleId: role.id,
          },
        });
      } catch (finalErr: any) {
        console.error('Direct user creation failed:', finalErr?.message || finalErr);
        throw new BadRequestException(`Database initialization error: ${finalErr?.message || 'Database tables might not be synced yet.'}`);
      }
    }

    if (!defaultUser) {
      throw new BadRequestException('System initialization error: Could not find or create default User account.');
    }

    // Ensure standard 20 process stages exist matching PF-OI Standard Flow
    const defaultStageList = [
      { name: '1. SHEARING', code: 'SHR', order: 1 },
      { name: '2. DRILLING', code: 'DRL', order: 2 },
      { name: '3. DRL-QC', code: 'DRL-QC', order: 3 },
      { name: '4. DML', code: 'DML', order: 4 },
      { name: '5. PIT', code: 'PIT', order: 5 },
      { name: '6. PIT-QC', code: 'PIT-QC', order: 6 },
      { name: '7. PLATING', code: 'PLT', order: 7 },
      { name: '8. ETCHING', code: 'ETC', order: 8 },
      { name: '9. PREMASK-QC/AOI', code: 'PM-QC', order: 9 },
      { name: '10. PISM', code: 'PISM', order: 10 },
      { name: '11. PISM-QC', code: 'PISM-QC', order: 11 },
      { name: '12. LEGEND PRINT', code: 'LGD', order: 12 },
      { name: '13. HASL', code: 'HASL', order: 13 },
      { name: '14. HASL-QC', code: 'HASL-QC', order: 14 },
      { name: '15. ROUTING', code: 'RTE', order: 15 },
      { name: '16. VG', code: 'VG', order: 16 },
      { name: '17. BBT', code: 'BBT', order: 17 },
      { name: '18. FQC (AI)', code: 'FQC', order: 18 },
      { name: '19. PDI-AQL', code: 'PDI', order: 19 },
      { name: '20. PACKING', code: 'PKG', order: 20 },
    ];

    try {
      let stages = await this.prisma.processStage.findMany({ orderBy: { defaultOrder: 'asc' } }).catch(() => []);

      for (const item of defaultStageList) {
        const itemCodeLower = (item.code || '').toLowerCase().trim();
        const itemNameLower = (item.name || '').toLowerCase().trim();
        const cleanItemName = (item.name || '').replace(/^\d+[\.\s\-]+/, '').trim().toLowerCase();

        // Safe search without throwing on null name/code
        const existing = stages.find((s) => {
          const sName = (s?.name || '').toLowerCase().trim();
          const sCode = (s?.code || '').toLowerCase().trim();
          const sCleanName = sName.replace(/^\d+[\.\s\-]+/, '').trim();
          return (sCode && sCode === itemCodeLower) || (sName && sName === itemNameLower) || (sCleanName && sCleanName === cleanItemName);
        });

        if (existing) {
          if (existing.defaultOrder !== item.order || existing.code !== item.code || existing.name !== item.name) {
            try {
              await this.prisma.processStage.update({
                where: { id: existing.id },
                data: { name: item.name, defaultOrder: item.order, code: item.code },
              });
            } catch {
              try {
                await this.prisma.processStage.update({
                  where: { id: existing.id },
                  data: { name: item.name, defaultOrder: item.order },
                });
              } catch { }
            }
          }
        } else {
          const existingByOrder = stages.find((s) => s.defaultOrder === item.order);
          if (existingByOrder) {
            try {
              await this.prisma.processStage.update({
                where: { id: existingByOrder.id },
                data: { name: item.name, defaultOrder: item.order, code: item.code },
              });
            } catch {
              try {
                await this.prisma.processStage.update({
                  where: { id: existingByOrder.id },
                  data: { name: item.name, defaultOrder: item.order },
                });
              } catch { }
            }
          } else {
            try {
              await this.prisma.processStage.create({
                data: {
                  code: item.code,
                  name: item.name,
                  defaultOrder: item.order,
                  description: `${item.name} Stage`,
                },
              });
            } catch {
              try {
                await this.prisma.processStage.create({
                  data: {
                    code: `${item.code}_${Date.now().toString().slice(-4)}`,
                    name: item.name,
                    defaultOrder: item.order,
                    description: `${item.name} Stage`,
                  },
                });
              } catch { }
            }
          }
        }
      }

      // Ensure M Number (Multilayer PCB) and S Number (S1/S2 Single Side) extra stages exist without touching D 20 standard stages
      for (const extraItem of [...M_FLOW_EXTRA_STAGES, ...S_FLOW_EXTRA_STAGES]) {
        const extraNameLower = extraItem.name.toLowerCase().trim();
        const extraCodeLower = extraItem.code.toLowerCase().trim();
        const existingExtra = stages.find((s) => {
          const sName = (s?.name || '').toLowerCase().trim();
          const sClean = sName.replace(/^\d+[\.\s\-]+/, '').trim();
          const sCode = (s?.code || '').toLowerCase().trim();
          return sName === extraNameLower || sClean === extraNameLower || (sCode && sCode === extraCodeLower);
        });
        if (!existingExtra) {
          try {
            await this.prisma.processStage.create({
              data: {
                code: extraItem.code,
                name: extraItem.name,
                defaultOrder: extraItem.order,
                description: extraItem.description,
              },
            });
          } catch {
            // Non-fatal if already created concurrently
          }
        }
      }

      // NOTE: Never delete custom ProcessStage rows or overwrite existing non-canonical stages during ensureDependencies().
      // Only ensure canonical D / M / S stages exist so custom admin-configured stages remain safe.
    } catch (err: any) {
      console.warn(`Stage synchronization warning in ensureDependencies: ${err?.message || err}`);
    }

    let stages = await this.prisma.processStage.findMany({ orderBy: { defaultOrder: 'asc' } }).catch(() => []);

    let processFlow = await this.prisma.processFlowMaster.findFirst({
      where: {
        isActive: true,
        OR: [{ name: 'PF-01' }, { name: 'PF-01 Standard Flow' }],
      },
      include: { steps: { orderBy: { stepOrder: 'asc' } } },
    }).catch(() => null);

    // Always create or ensure PF-01 (D Number) flow master exists
    if (!processFlow) {
      try {
        processFlow = await this.prisma.processFlowMaster.create({
          data: {
            name: 'PF-01',
            category: 'D',
            totalSteps: stages.length || 20,
            createdById: defaultUser.id,
          },
          include: { steps: { orderBy: { stepOrder: 'asc' } } },
        });
      } catch {
        processFlow = await this.prisma.processFlowMaster.findFirst({
          where: { category: 'D' },
          include: { steps: { orderBy: { stepOrder: 'asc' } } },
        }).catch(() => null);
      }
    }

    // ── Ensure PF-01 (D Number) steps match ONLY the 20 canonical D/S stages (never M1 extra stages) ──
    const extraStagesAll = [...M_FLOW_EXTRA_STAGES, ...S_FLOW_EXTRA_STAGES];
    const mExtraCodes = new Set(extraStagesAll.map((m) => m.code.toLowerCase().trim()));
    const mExtraNames = new Set(extraStagesAll.map((m) => m.name.toLowerCase().trim()));
    const pf01Stages = stages.filter((s) => {
      const sCode = (s?.code || '').toLowerCase().trim();
      const sNameClean = (s?.name || '').replace(/^\d+[\.\s\-]+/, '').toLowerCase().trim();
      if ((s?.defaultOrder ?? 0) > 20) return false;
      if (mExtraCodes.has(sCode) || mExtraNames.has(sNameClean)) return false;
      return true;
    });

    if (processFlow && pf01Stages.length > 0) {
      if (processFlow.category !== 'D') {
        await this.prisma.processFlowMaster.update({
          where: { id: processFlow.id },
          data: { category: 'D' },
        }).catch(() => { });
      }
      for (let i = 0; i < pf01Stages.length; i++) {
        await this.prisma.processFlowStep.upsert({
          where: {
            processFlowMasterId_stepOrder: {
              processFlowMasterId: processFlow.id,
              stepOrder: i + 1,
            },
          },
          update: { stageId: pf01Stages[i].id },
          create: {
            processFlowMasterId: processFlow.id,
            stageId: pf01Stages[i].id,
            stepOrder: i + 1,
          },
        }).catch(() => { });
      }

      await this.prisma.processFlowStep.deleteMany({
        where: {
          processFlowMasterId: processFlow.id,
          stepOrder: { gt: pf01Stages.length },
        },
      }).catch(() => { });

      await this.prisma.processFlowMaster.update({
        where: { id: processFlow.id },
        data: { totalSteps: pf01Stages.length },
      }).catch(() => { });

      processFlow = await this.prisma.processFlowMaster.findUnique({
        where: { id: processFlow.id },
        include: { steps: { orderBy: { stepOrder: 'asc' } } },
      }).catch(() => null) || processFlow;
    }

    // ── Ensure S Number (SF-01/S1, SF-02/S2) and M Number (MF-01) Process Flows exist ──
    if (stages.length > 0) {
      for (const cat of ['S', 'M'] as JobCategory[]) {
        for (const flowDef of CATEGORY_FLOW_DEFINITIONS[cat]) {
          try {
            let catFlow = await this.prisma.processFlowMaster.findFirst({
              where: { name: flowDef.name },
              include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
            });
            if (!catFlow) {
              catFlow = await this.prisma.processFlowMaster.create({
                data: {
                  name: flowDef.name,
                  category: cat,
                  totalSteps: flowDef.stageNames.length,
                  isActive: true,
                  createdById: defaultUser.id,
                },
                include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
              });
            } else if (catFlow.category !== cat) {
              await this.prisma.processFlowMaster.update({
                where: { id: catFlow.id },
                data: { category: cat },
              }).catch(() => { });
            }

            const needsMSync =
              cat === 'M' &&
              (!catFlow?.steps || catFlow.steps.length !== flowDef.stageNames.length);
            const needsSSync =
              cat === 'S' &&
              Boolean(catFlow && !doesFlowStepsMatchDefinition(catFlow.steps, flowDef.stageNames));
            const needsEmptySync = Boolean(catFlow && (!catFlow.steps || catFlow.steps.length === 0));

            if (catFlow && (needsMSync || needsSSync || needsEmptySync)) {
              if (needsMSync || needsSSync) {
                await this.prisma.processFlowStep.deleteMany({
                  where: { processFlowMasterId: catFlow.id },
                }).catch(() => { });
              }
              let stepOrder = 1;
              for (const targetStageName of flowDef.stageNames) {
                const matchedStage = stages.find(
                  (s) =>
                    s.name.toLowerCase() === targetStageName.toLowerCase() ||
                    s.name.replace(/^\d+\.\s*/, '').toLowerCase() === targetStageName.replace(/^\d+\.\s*/, '').toLowerCase(),
                );
                if (matchedStage) {
                  await this.prisma.processFlowStep.create({
                    data: {
                      processFlowMasterId: catFlow.id,
                      stageId: matchedStage.id,
                      stepOrder: stepOrder++,
                    },
                  }).catch(() => { });
                }
              }
              await this.prisma.processFlowMaster.update({
                where: { id: catFlow.id },
                data: { totalSteps: stepOrder - 1 },
              }).catch(() => { });
            }
          } catch (catFlowErr: any) {
            console.warn(`Category flow sync warning for ${flowDef.name}:`, catFlowErr?.message);
          }
        }
      }
    }

    let customer = await this.prisma.customer.findFirst();
    if (!customer) {
      customer = await this.prisma.customer.create({
        data: {
          companyName: 'Apex Electronics Ltd',
          code: 'CUST-RF045',
          contactPerson: 'John Manager',
          email: 'contact@apexelectronics.com',
          phone: '9876543210',
        },
      });
    }

    let product = await this.prisma.product.findFirst();
    if (!product) {
      product = await this.prisma.product.create({
        data: {
          specCardNo: 'D3625',
          revisionNo: 'Rev-00',
          name: 'Main Motherboard V2',
          code: 'EV-900W-WP-TO247',
          customerId: customer.id,
          pcbSize: '100x150mm',
          layers: 4,
          thicknessMm: 1.6,
          copperWeight: '1oz',
          solderMask: 'Green',
          legend: 'White',
          surfaceFinish: 'HASL',
          processFlowId: processFlow.id,
          createdById: defaultUser.id,
        },
      });
    }

    let customerPO = await this.prisma.customerPO.findFirst();
    if (!customerPO) {
      customerPO = await this.prisma.customerPO.create({
        data: {
          poNo: `PO-2026-${Date.now().toString().slice(-4)}`,
          customerId: customer.id,
          productId: product.id,
          orderQty: 1000,
          poDate: new Date(),
          expectedDeliveryDate: new Date(Date.now() + 7 * 86400000),
          createdById: defaultUser.id,
        },
      });
    }

    return {
      defaultUser,
      processFlow,
      customer,
      product,
      customerPO,
    };
  }

  async createJobCard(data: any, createdById: string) {
    const deps = await this.ensureDependencies();

    let validUser = null;
    if (createdById) {
      validUser = await this.prisma.user.findUnique({ where: { id: createdById } }).catch(() => null);
    }
    const finalUserId = validUser ? validUser.id : deps.defaultUser.id;

    // Normalize user-entered text fields to UPPERCASE (never strip job card suffixes!)
    const normUpper = (val: any) =>
      val !== undefined && val !== null ? String(val).trim().toUpperCase() : '';
    if (data.jobCardNo) data.jobCardNo = normUpper(data.jobCardNo);
    if (data.customerPartNo) data.customerPartNo = normUpper(data.customerPartNo);
    if (data.rfePartCode) data.rfePartCode = normUpper(data.rfePartCode);
    if (data.customerCode) data.customerCode = normUpper(data.customerCode);
    if (data.pcbSize) data.pcbSize = normUpper(data.pcbSize);

    // Generate sequential jobCardNo if not provided
    let jobCardNo = data.jobCardNo;
    if (!jobCardNo) {
      const lastJc = await this.prisma.jobCard.findFirst({
        orderBy: { createdAt: 'desc' },
      });

      let nextNum = 1;
      if (lastJc && lastJc.jobCardNo) {
        const match = lastJc.jobCardNo.match(/\d+$/);
        if (match) {
          const parsed = parseInt(match[0], 10);
          if (!isNaN(parsed)) {
            nextNum = parsed + 1;
          }
        }
      }
      jobCardNo = `26-27-${String(nextNum).padStart(4, '0')}`;
    }

    const qrCodeValue = `RFE-JC-${jobCardNo}-${Date.now().toString().slice(-4)}`;

    // ── Strict Job Card Category (D / S / M) & Process Flow Validation ──
    const requestedCategory = normalizeCategory(data.category || data.expectedCategory);
    const partCategory = detectCategoryFromPartCode(data.rfePartCode);
    const flowNameInput = normalizeSFlowName(data.jobFlowSelection);

    if (data.rfePartCode && String(data.rfePartCode).trim() && !partCategory) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'JOB_CARD_CATEGORY_MISMATCH',
        message: 'R.F.E. Part Code must start with D, S, or M to match a valid Job Card Category.',
      });
    }

    if (requestedCategory && partCategory && requestedCategory !== partCategory) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'JOB_CARD_CATEGORY_MISMATCH',
        message: CATEGORY_MISMATCH_MESSAGE,
        expectedCategory: requestedCategory,
        actualCategory: partCategory,
      });
    }

    const effectiveCategory: JobCategory =
      partCategory ||
      requestedCategory ||
      detectCategoryFromFlowName(flowNameInput) ||
      'D';

    // Resolve requested process flow by ID, name, or category default
    let processFlow: any = null;
    if (data.processFlowMasterId) {
      processFlow = await this.prisma.processFlowMaster.findUnique({
        where: { id: data.processFlowMasterId },
        include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
      });
    } else if (flowNameInput) {
      processFlow = await this.prisma.processFlowMaster.findFirst({
        where: {
          isActive: true,
          OR: [
            { name: { equals: flowNameInput, mode: 'insensitive' } },
            { name: { startsWith: flowNameInput, mode: 'insensitive' } },
          ],
        },
        include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
      });
    }

    if (!processFlow) {
      processFlow = await this.prisma.processFlowMaster.findFirst({
        where: { isActive: true, category: effectiveCategory },
        include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
        orderBy: { name: 'asc' },
      });
    }

    if (!processFlow && effectiveCategory === 'D') {
      processFlow = deps.processFlow;
    }

    if (processFlow) {
      const flowCategory =
        normalizeCategory(processFlow.category) ||
        detectCategoryFromFlowName(processFlow.name) ||
        'D';
      if (flowCategory !== effectiveCategory) {
        throw new BadRequestException({
          statusCode: 400,
          error: 'JOB_CARD_CATEGORY_MISMATCH',
          message: CATEGORY_MISMATCH_MESSAGE,
          expectedCategory: flowCategory,
          actualCategory: effectiveCategory,
        });
      }
    } else {
      throw new BadRequestException(`No active Process Flow configured for ${effectiveCategory} Number category.`);
    }

    // Find or create customer based on customerCode
    let customer: any = null;
    if (data.customerCode && String(data.customerCode).trim()) {
      const code = String(data.customerCode).trim();
      customer = await this.prisma.customer.findFirst({
        where: {
          OR: [
            { code: { equals: code, mode: 'insensitive' } },
            { companyName: { equals: code, mode: 'insensitive' } },
          ],
        },
      });

      if (!customer) {
        try {
          customer = await this.prisma.customer.create({
            data: {
              code: code,
              companyName: data.customerName || code,
              contactPerson: code,
              email: `${code.toLowerCase().replace(/[^a-z0-9]/g, '') || 'client'}@customer.com`,
              isActive: true,
            },
          });
        } catch {
          customer = await this.prisma.customer.findFirst({
            where: {
              OR: [
                { code: { equals: code, mode: 'insensitive' } },
                { companyName: { equals: code, mode: 'insensitive' } },
              ],
            },
          });
        }
      }
    }

    if (!customer) {
      customer = deps.customer;
    }

    let product: any = null;
    const productOr: any[] = [];
    if (data.rfePartCode && String(data.rfePartCode).trim()) {
      productOr.push({ specCardNo: { equals: String(data.rfePartCode).trim(), mode: 'insensitive' } });
    }
    if (data.customerPartNo && String(data.customerPartNo).trim()) {
      productOr.push({ code: { equals: String(data.customerPartNo).trim(), mode: 'insensitive' } });
    }
    if (productOr.length > 0) {
      product = await this.prisma.product.findFirst({
        where: { OR: productOr },
      }).catch(() => null);
    }

    if (!product && data.rfePartCode && String(data.rfePartCode).trim()) {
      const specNo = String(data.rfePartCode).trim();
      const partCode = String(data.customerPartNo || specNo).trim();
      const specPrefixCat = detectCategoryFromPartCode(specNo) || normalizeCategory(data.category || data.expectedCategory) || 'D';
      const defaultLayers = specPrefixCat === 'S' ? 1 : specPrefixCat === 'M' ? 4 : 2;
      try {
        product = await this.prisma.product.create({
          data: {
            specCardNo: specNo,
            revisionNo: 'Rev-00',
            name: partCode,
            code: partCode,
            layers: Number(data.layers) || defaultLayers,
            thicknessMm: data.thicknessMm !== undefined && data.thicknessMm !== null && String(data.thicknessMm).trim() !== '' ? (Number(data.thicknessMm) || 0) : 0,
            copperWeight: data.copperWeight ? String(data.copperWeight) : '—',
            surfaceFinish: data.surfaceFinish ? String(data.surfaceFinish) : '—',
            solderMask: data.solderMask ? String(data.solderMask) : '—',
            legend: data.legend ? String(data.legend) : '—',
            materialType: data.materialType ? String(data.materialType) : (specPrefixCat === 'S' ? 'MCPCB / FR-4 / CEM-1' : '—'),
            pcbSize: data.pcbSize ? String(data.pcbSize) : '—',
            processFlowId: processFlow.id,
            createdById: finalUserId,
          },
        });
      } catch (prodErr: any) {
        console.warn('Auto-create product for job card failed, falling back:', prodErr?.message);
        product = await this.prisma.product.findFirst({
          where: { OR: [{ specCardNo: specNo }, { code: partCode }] },
        }).catch(() => null);
      }
    } else if (
      product &&
      (data.layers || data.thicknessMm || data.copperWeight || data.surfaceFinish || data.solderMask || data.materialType || data.pcbSize)
    ) {
      try {
        product = await this.prisma.product.update({
          where: { id: product.id },
          data: {
            ...(data.layers ? { layers: Number(data.layers) } : {}),
            ...(data.thicknessMm ? { thicknessMm: Number(data.thicknessMm) } : {}),
            ...(data.copperWeight ? { copperWeight: String(data.copperWeight) } : {}),
            ...(data.surfaceFinish ? { surfaceFinish: String(data.surfaceFinish) } : {}),
            ...(data.solderMask ? { solderMask: String(data.solderMask) } : {}),
            ...(data.materialType ? { materialType: String(data.materialType) } : {}),
            ...(data.pcbSize ? { pcbSize: String(data.pcbSize) } : {}),
          },
        });
      } catch (updErr: any) {
        console.warn('Update product specs failed:', updErr?.message);
      }
    }

    if (!product) {
      const partName = data.customerPartNo?.trim() || `JC-${jobCardNo}`;
      const specNo = data.rfePartCode?.trim() || `SPEC-${jobCardNo}`;
      const specPrefixCat = detectCategoryFromPartCode(specNo) || normalizeCategory(data.category || data.expectedCategory) || 'D';
      const defaultLayers = specPrefixCat === 'S' ? 1 : specPrefixCat === 'M' ? 4 : 2;
      try {
        product = await this.prisma.product.create({
          data: {
            specCardNo: specNo,
            revisionNo: 'Rev-00',
            name: partName,
            code: data.customerPartNo?.trim() || partName,
            layers: Number(data.layers) || defaultLayers,
            thicknessMm: data.thicknessMm !== undefined && data.thicknessMm !== null && String(data.thicknessMm).trim() !== '' ? (Number(data.thicknessMm) || 0) : 0,
            copperWeight: data.copperWeight ? String(data.copperWeight) : '—',
            surfaceFinish: data.surfaceFinish ? String(data.surfaceFinish) : '—',
            solderMask: data.solderMask ? String(data.solderMask) : '—',
            legend: data.legend ? String(data.legend) : '—',
            materialType: data.materialType ? String(data.materialType) : (specPrefixCat === 'S' ? 'MCPCB / FR-4 / CEM-1' : '—'),
            pcbSize: data.pcbSize ? String(data.pcbSize) : '—',
            processFlowId: processFlow?.id || deps.processFlow?.id,
            createdById: finalUserId,
          },
        });
      } catch {
        product = deps.product || (await this.prisma.product.findFirst());
      }
    }

    let customerPO: any = null;
    if (data.customerPoNo && String(data.customerPoNo).trim()) {
      customerPO = await this.prisma.customerPO.findFirst({
        where: { poNo: String(data.customerPoNo).trim() },
      });
    }

    const safeTargetDate = (data.targetDate && !isNaN(new Date(data.targetDate).getTime()))
      ? new Date(data.targetDate)
      : null;
    const safeDeliveryDate = safeTargetDate || new Date(Date.now() + 7 * 86400000);
    const safeLaunchedAt = (data.launchedAt && !isNaN(new Date(data.launchedAt).getTime()))
      ? new Date(data.launchedAt)
      : (data.autoLaunch ? new Date() : null);

    if (!customerPO && customer && customer.id !== deps.customer?.id) {
      const generatedPoNo = data.customerPoNo || `PO-${customer.code || customer.companyName}-${Date.now().toString().slice(-6)}`;
      try {
        customerPO = await this.prisma.customerPO.create({
          data: {
            poNo: generatedPoNo,
            customerId: customer.id,
            productId: product ? product.id : deps.product.id,
            orderQty: Number(data.totalPcbQty) || 0,
            poDate: new Date(),
            expectedDeliveryDate: safeDeliveryDate,
            createdById: finalUserId,
          },
        });
      } catch {
        customerPO = await this.prisma.customerPO.findFirst({
          where: { customerId: customer.id },
        });
      }
    }

    if (!customerPO) {
      customerPO = deps.customerPO;
    }

    const createdJobCard = await this.prisma.$transaction(async (tx) => {
      const fallbackPo = customerPO || deps.customerPO;
      const fallbackProduct = product || deps.product;
      const fallbackFlow = processFlow || deps.processFlow;

      const existingJc = await tx.jobCard.findFirst({
        where: { jobCardNo: { equals: jobCardNo, mode: 'insensitive' } },
        include: {
          customerPO: { include: { customer: true } },
          product: true,
          processFlowMaster: true,
          subJobCards: { include: { currentStage: true } },
        },
      });
      if (existingJc) {
        assertCategoryMatches(effectiveCategory, existingJc as any);
        return {
          ...existingJc,
          alreadyExists: true,
        };
      }

      const jobCard = await tx.jobCard.create({
        data: {
          jobCardNo,
          category: effectiveCategory,
          customerPoId: fallbackPo.id,
          productId: fallbackProduct.id,
          processFlowMasterId: fallbackFlow.id,
          totalQty: Number(data.prodPnlQty) || Number(data.totalPcbQty) || 0,
          photoUrl: data.photoUrl || null,
          customerPartNo: data.customerPartNo || '',
          rfePartCode: data.rfePartCode || '',
          customerCode: data.customerCode || '',
          targetDate: safeTargetDate,
          priority: data.priority || 'NORMAL',
          prodPnlQty: Number(data.prodPnlQty) || 0,
          custPnlQty: Number(data.custPnlQty) || 0,
          totalPcbQty: Number(data.totalPcbQty) || 0,
          prodPnlAreaSqm: Number(data.prodPnlAreaSqm) || 0,
          custPnlAreaSqm: Number(data.custPnlAreaSqm) || 0,
          status: data.autoLaunch ? JobCardStatus.IN_PROGRESS : JobCardStatus.CREATED,
          launchedAt: safeLaunchedAt,
          qrCodeValue,
          createdById: finalUserId,
        },
        include: {
          customerPO: { include: { customer: true } },
          product: true,
          processFlowMaster: true,
          subJobCards: true,
        },
      });

      let initialStageId: string | null = null;
      if (data.autoLaunch) {
        if (processFlow?.steps?.[0]?.stageId) {
          const candidateStageId = processFlow.steps[0].stageId;
          const validStage = await tx.processStage.findUnique({ where: { id: candidateStageId } });
          if (validStage) {
            initialStageId = validStage.id;
          }
        }
        if (!initialStageId) {
          const firstStage = await tx.processStage.findFirst({ orderBy: { defaultOrder: 'asc' } });
          initialStageId = firstStage?.id || null;
        }
      }

      const totalMasterPcb = Number(data.totalPcbQty) || 0;
      const rawSplits = Array.isArray(data.splits) ? data.splits : [];
      if (rawSplits.length > 0) {
        const toLetters = (idx: number): string => {
          let n = idx;
          let out = '';
          do {
            out = String.fromCharCode(65 + (n % 26)) + out;
            n = Math.floor(n / 26) - 1;
          } while (n >= 0);
          return out;
        };
        for (let i = 0; i < rawSplits.length; i++) {
          const subQty = Number(typeof rawSplits[i] === 'object' ? rawSplits[i].qty : rawSplits[i]);
          const subJobCardNo = rawSplits.length <= 1 ? jobCardNo : `${jobCardNo}-${toLetters(i)}`;
          const ratio = totalMasterPcb > 0 ? subQty / totalMasterPcb : 1;

          const existingSub = await tx.subJobCard.findFirst({ where: { subJobCardNo, jobCardId: jobCard.id } });
          if (!existingSub) {
            const createdSub = await tx.subJobCard.create({
              data: {
                subJobCardNo,
                jobCardId: jobCard.id,
                qty: subQty,
                totalPcbQty: subQty,
                custPnlQty: subQty,
                prodPnlQty: subQty > 0 ? Math.ceil(subQty / 4) : 0,
                prodPnlAreaSqm: (data.custPnlAreaSqm || data.prodPnlAreaSqm) ? Number((Number(data.custPnlAreaSqm || data.prodPnlAreaSqm) * ratio).toFixed(2)) : null,
                custPnlAreaSqm: (data.custPnlAreaSqm || data.prodPnlAreaSqm) ? Number((Number(data.custPnlAreaSqm || data.prodPnlAreaSqm) * ratio).toFixed(2)) : null,
                status: data.autoLaunch ? SubJobCardStatus.IN_STAGE : SubJobCardStatus.PENDING_LAUNCH,
                currentStageId: initialStageId,
                qrCodeValue: `RFE-SJC-${subJobCardNo}-${Date.now().toString().slice(-4)}`,
                createdById: finalUserId,
              },
            });
            if (data.autoLaunch && initialStageId && finalUserId) {
              await tx.stageMovementLog.create({
                data: {
                  subJobCardId: createdSub.id,
                  stageId: initialStageId,
                  qtyReceived: subQty,
                  qtyProcessed: subQty,
                  qtyForwarded: subQty,
                  qtyRejected: 0,
                  qtyHold: 0,
                  remarkType: 'INITIAL_LAUNCH',
                  remarks: 'Job Card created & immediately released to shop floor',
                  createdById: finalUserId,
                },
              });
            }
          }
        }
      } else {
        // Auto create 1 sub job card for full lot (matching exact jobCardNo)
        const subJobCardNo = jobCardNo;
        const existingSub = await tx.subJobCard.findFirst({ where: { subJobCardNo, jobCardId: jobCard.id } });
        if (!existingSub) {
          const createdSub = await tx.subJobCard.create({
            data: {
              subJobCardNo,
              jobCardId: jobCard.id,
              qty: totalMasterPcb,
              totalPcbQty: totalMasterPcb,
              custPnlQty: totalMasterPcb,
              prodPnlQty: Number(data.prodPnlQty) || (totalMasterPcb > 0 ? Math.ceil(totalMasterPcb / 4) : 0),
              prodPnlAreaSqm: Number(data.prodPnlAreaSqm) || Number(data.custPnlAreaSqm) || 0,
              custPnlAreaSqm: Number(data.custPnlAreaSqm) || 0,
              status: data.autoLaunch ? SubJobCardStatus.IN_STAGE : SubJobCardStatus.PENDING_LAUNCH,
              currentStageId: initialStageId,
              qrCodeValue: `RFE-SJC-${subJobCardNo}-${Date.now().toString().slice(-4)}`,
              createdById: finalUserId,
            },
          });
          if (data.autoLaunch && initialStageId && finalUserId) {
            await tx.stageMovementLog.create({
              data: {
                subJobCardId: createdSub.id,
                stageId: initialStageId,
                qtyReceived: totalMasterPcb,
                qtyProcessed: totalMasterPcb,
                qtyForwarded: totalMasterPcb,
                qtyRejected: 0,
                qtyHold: 0,
                remarkType: 'INITIAL_LAUNCH',
                remarks: 'Job Card created & immediately released to shop floor',
                createdById: finalUserId,
              },
            });
          }
        }
      }

      const refreshed = await tx.jobCard.findUnique({
        where: { id: jobCard.id },
        include: {
          customerPO: { include: { customer: true } },
          product: true,
          processFlowMaster: true,
          subJobCards: { include: { currentStage: true }, orderBy: { subJobCardNo: 'asc' } },
        },
      });

      return refreshed || jobCard;
    }, { maxWait: 15000, timeout: 30000 });

    return createdJobCard;
  }

  async updateJobCard(id: string, data: any) {
    const rawId = String(id || '').trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId);
    const where: any = isUuid
      ? { OR: [{ id: rawId }, { jobCardNo: { equals: rawId, mode: 'insensitive' } }] }
      : { jobCardNo: { equals: rawId, mode: 'insensitive' } };

    let existing: any = await this.prisma.jobCard.findFirst({
      where,
      include: { processFlowMaster: true },
    });

    // Fallback: if caller passed a SubJobCard UUID or subJobCardNo, resolve its parent JobCard
    if (!existing) {
      const sub = await this.prisma.subJobCard.findFirst({
        where: isUuid
          ? { OR: [{ id: rawId }, { subJobCardNo: { equals: rawId, mode: 'insensitive' } }] }
          : { subJobCardNo: { equals: rawId, mode: 'insensitive' } },
        include: {
          jobCard: { include: { processFlowMaster: true } },
        },
      });
      if (sub?.jobCard) {
        existing = sub.jobCard;
      }
    }

    if (!existing) {
      throw new NotFoundException(`Job Card "${rawId}" not found.`);
    }

    const reqCatForGuard = normalizeCategory(data.expectedCategory || data.category);
    if (reqCatForGuard) {
      assertCategoryMatches(reqCatForGuard, existing);
    }

    const nextRfePartCode = data.rfePartCode ?? existing.rfePartCode;
    const partCategory = detectCategoryFromPartCode(nextRfePartCode);
    const requestedCategory = normalizeCategory(data.category || data.expectedCategory);
    if (nextRfePartCode && String(nextRfePartCode).trim() && !partCategory) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'JOB_CARD_CATEGORY_MISMATCH',
        message: 'R.F.E. Part Code must start with D, S, or M to match a valid Job Card Category.',
      });
    }
    if (requestedCategory && partCategory && requestedCategory !== partCategory) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'JOB_CARD_CATEGORY_MISMATCH',
        message: CATEGORY_MISMATCH_MESSAGE,
      });
    }
    const nextCategory = partCategory || requestedCategory || normalizeCategory(existing.category) || 'D';

    let nextProcessFlowId = existing.processFlowMasterId;
    if (data.jobFlowSelection && String(data.jobFlowSelection).trim()) {
      const flowNameInput = normalizeSFlowName(data.jobFlowSelection);
      const matchedFlow = await this.prisma.processFlowMaster.findFirst({
        where: {
          isActive: true,
          OR: [
            { name: { equals: flowNameInput, mode: 'insensitive' } },
            { name: { startsWith: flowNameInput, mode: 'insensitive' } },
          ],
        },
      });
      if (matchedFlow) {
        const flowCat = normalizeCategory(matchedFlow.category) || detectCategoryFromFlowName(matchedFlow.name) || 'D';
        if (flowCat !== nextCategory) {
          throw new BadRequestException({
            statusCode: 400,
            error: 'JOB_CARD_CATEGORY_MISMATCH',
            message: CATEGORY_MISMATCH_MESSAGE,
          });
        }
        nextProcessFlowId = matchedFlow.id;
      }
    }

    const hasNumField = (val: any) => val !== undefined && val !== null && val !== '' && Number.isFinite(Number(val));
    const nextTotalPcbQty = hasNumField(data.totalPcbQty) ? Number(data.totalPcbQty) : existing.totalPcbQty;
    const nextProdPnlQty = hasNumField(data.prodPnlQty) ? Number(data.prodPnlQty) : existing.prodPnlQty;
    const nextCustPnlQty = hasNumField(data.custPnlQty) ? Number(data.custPnlQty) : existing.custPnlQty;
    const nextProdPnlAreaSqm = hasNumField(data.prodPnlAreaSqm) ? Number(data.prodPnlAreaSqm) : existing.prodPnlAreaSqm;
    const nextCustPnlAreaSqm = hasNumField(data.custPnlAreaSqm) ? Number(data.custPnlAreaSqm) : existing.custPnlAreaSqm;

    const normUpper = (val: any) =>
      val !== undefined && val !== null ? String(val).trim().toUpperCase() : '';
    const nextCustomerPartNo = data.customerPartNo !== undefined ? normUpper(data.customerPartNo) : existing.customerPartNo;
    const nextCustomerCode = data.customerCode !== undefined ? normUpper(data.customerCode) : existing.customerCode;
    const nextRfePartCodeUpper = nextRfePartCode !== undefined && nextRfePartCode !== null ? normUpper(nextRfePartCode) : nextRfePartCode;
    const nextPcbSize = data.pcbSize || data.product?.pcbSize;
    const requestedJobCardNo = data.jobCardNo !== undefined && String(data.jobCardNo).trim() ? normUpper(data.jobCardNo) : existing.jobCardNo;

    // If jobCardNo changed, verify no OTHER job card already owns that exact number (never strip suffixes!)
    let nextJobCardNo = existing.jobCardNo;
    if (requestedJobCardNo && requestedJobCardNo !== existing.jobCardNo) {
      const conflict = await this.prisma.jobCard.findFirst({
        where: {
          jobCardNo: { equals: requestedJobCardNo, mode: 'insensitive' },
          id: { not: existing.id },
        },
        select: { id: true, jobCardNo: true },
      });
      if (conflict) {
        throw new ConflictException(`Job Card "${requestedJobCardNo}" already exists. Please use a different Job Card No.`);
      }
      nextJobCardNo = requestedJobCardNo;
    }

    // Parse optional updated dates safely
    const parseOptDate = (val: any): Date | undefined => {
      if (val === undefined || val === null || String(val).trim() === '') return undefined;
      const d = new Date(val);
      return isNaN(d.getTime()) ? undefined : d;
    };
    const nextTargetDate = parseOptDate(data.targetDate);
    const nextLaunchedAt = parseOptDate(data.launchedAt);
    const nextTotalQty = hasNumField(data.totalQty)
      ? Number(data.totalQty)
      : (hasNumField(data.prodPnlQty) || hasNumField(data.totalPcbQty))
        ? (nextProdPnlQty || nextTotalPcbQty)
        : existing.totalQty;

    const rawStatusUpper = data.status ? String(data.status).trim().toUpperCase() : '';
    const validJobCardStatuses = new Set<string>(Object.values(JobCardStatus));
    const safeNextStatus: JobCardStatus =
      rawStatusUpper === 'UNLAUNCHED' || rawStatusUpper === 'PENDING_LAUNCH' || rawStatusUpper === 'NOT_LAUNCHED'
        ? JobCardStatus.CREATED
        : validJobCardStatuses.has(rawStatusUpper)
          ? (rawStatusUpper as JobCardStatus)
          : existing.status;

    await this.prisma.jobCard.update({
      where: { id: existing.id },
      data: {
        jobCardNo: nextJobCardNo,
        category: nextCategory,
        processFlowMasterId: nextProcessFlowId,
        customerPartNo: nextCustomerPartNo,
        rfePartCode: nextRfePartCodeUpper,
        customerCode: nextCustomerCode,
        priority: data.priority ?? existing.priority,
        totalQty: nextTotalQty,
        totalPcbQty: nextTotalPcbQty,
        prodPnlQty: nextProdPnlQty,
        custPnlQty: nextCustPnlQty,
        prodPnlAreaSqm: nextProdPnlAreaSqm,
        custPnlAreaSqm: nextCustPnlAreaSqm,
        ...(nextTargetDate ? { targetDate: nextTargetDate } : {}),
        ...(nextLaunchedAt ? { launchedAt: nextLaunchedAt } : {}),
        photoUrl: data.photoUrl !== undefined ? (data.photoUrl || null) : existing.photoUrl,
        status: safeNextStatus,
      },
    });

    // Keep linked product specs (including thicknessMm & pcbSize) in sync when edited
    const specLayers = data.layers ?? data.product?.layers;
    const specThickness = data.thicknessMm ?? data.product?.thicknessMm;
    const specCopper = data.copperWeight ?? data.product?.copperWeight;
    const specFinish = data.surfaceFinish ?? data.product?.surfaceFinish;
    const specMask = data.solderMask ?? data.product?.solderMask;
    const specMaterial = data.materialType ?? data.product?.materialType;
    if (
      existing.productId &&
      (specLayers || specThickness || specCopper || specFinish || specMask || specMaterial || nextPcbSize)
    ) {
      await this.prisma.product.update({
        where: { id: existing.productId },
        data: {
          ...(hasNumField(specLayers) ? { layers: Number(specLayers) } : {}),
          ...(hasNumField(specThickness) ? { thicknessMm: Number(specThickness) } : {}),
          ...(specCopper ? { copperWeight: String(specCopper) } : {}),
          ...(specFinish ? { surfaceFinish: String(specFinish) } : {}),
          ...(specMask ? { solderMask: String(specMask) } : {}),
          ...(specMaterial ? { materialType: String(specMaterial) } : {}),
          ...(nextPcbSize ? { pcbSize: normUpper(nextPcbSize) } : {}),
        },
      }).catch((err) => {
        console.warn('updateJobCard product spec sync warning:', err?.message || err);
      });
    }

    // Keep single unsplit sub-lot in sync when parent qty/area/jobCardNo is edited
    const existingSubs = await this.prisma.subJobCard.findMany({ where: { jobCardId: existing.id } });
    const jobNoChanged = nextJobCardNo !== existing.jobCardNo;
    if (
      existingSubs.length === 1 &&
      (jobNoChanged || hasNumField(data.totalPcbQty) || hasNumField(data.prodPnlQty) || hasNumField(data.custPnlQty) || hasNumField(data.prodPnlAreaSqm) || hasNumField(data.custPnlAreaSqm))
    ) {
      const onlySub = existingSubs[0];
      const syncSubNo = jobNoChanged && onlySub.subJobCardNo === existing.jobCardNo && !onlySub.isRework;
      await this.prisma.subJobCard.update({
        where: { id: onlySub.id },
        data: {
          ...(syncSubNo ? { subJobCardNo: nextJobCardNo, qrCodeValue: nextJobCardNo } : {}),
          qty: nextTotalPcbQty ?? onlySub.qty,
          totalPcbQty: nextTotalPcbQty ?? onlySub.totalPcbQty,
          custPnlQty: nextCustPnlQty ?? onlySub.custPnlQty,
          prodPnlQty: nextProdPnlQty ?? onlySub.prodPnlQty,
          prodPnlAreaSqm: nextProdPnlAreaSqm ?? onlySub.prodPnlAreaSqm,
          custPnlAreaSqm: nextCustPnlAreaSqm ?? onlySub.custPnlAreaSqm,
        },
      }).catch((err) => {
        console.warn('updateJobCard sub-lot sync warning:', err?.message || err);
      });
    }

    return this.findOne(existing.id);
  }

  async launchJobCard(id: string, user?: any, body?: any) {
    let jobCard: any = null;
    try {
      jobCard = await this.findOne(id);
    } catch (e) {
      const existing = await this.prisma.jobCard.findFirst({
        where: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? { OR: [{ id }, { jobCardNo: id }] } : { jobCardNo: id },
        include: {
          customerPO: { include: { customer: true } },
          product: true,
          processFlowMaster: { include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } } },
          subJobCards: { include: { currentStage: true } },
        },
      });
      if (!existing) {
        // Fallback: check if id is a SubJobCard ID or SubJobCardNo
        const subCard = await this.prisma.subJobCard.findFirst({
          where: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? { OR: [{ id }, { subJobCardNo: id }] } : { subJobCardNo: id },
          include: {
            jobCard: {
              include: {
                customerPO: { include: { customer: true } },
                product: true,
                processFlowMaster: { include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } } },
                subJobCards: { include: { currentStage: true } },
              },
            },
          },
        });
        if (subCard?.jobCard) {
          jobCard = subCard.jobCard;
        } else {
          throw new NotFoundException(`Job Card with ID or Number "${id}" not found`);
        }
      } else {
        jobCard = existing;
      }
    }

    const realJobCardId = jobCard.id;
    assertCategoryMatches(body?.expectedCategory || body?.category, jobCard);
    if (user) {
      this.validateUserStagePermission(user, null);
    }
    const launchCat = resolveEffectiveJobCategory(jobCard);
    let firstStageId = jobCard.processFlowMaster?.steps?.[0]?.stageId || null;
    if (!firstStageId || launchCat === 'M' || launchCat === 'S') {
      const catSteps = await this.resolveSFlowSteps(jobCard);
      if (catSteps?.[0]?.stageId) {
        firstStageId = catSteps[0].stageId;
      }
    }

    if (!firstStageId) {
      // Exact match for Stage 1 (never loose contains: 'SHEARING', which can match M-JOB's 'IL SHEARING')
      const shearingStage = await this.prisma.processStage.findFirst({
        where: {
          OR: [
            { name: { equals: '1. SHEARING', mode: 'insensitive' } },
            { name: { equals: 'SHEARING', mode: 'insensitive' } },
            { code: 'SHEARING' },
            { code: 'SHR' },
          ],
        },
      });
      if (shearingStage) {
        firstStageId = shearingStage.id;
      } else {
        const firstStage = await this.prisma.processStage.findFirst({ orderBy: { defaultOrder: 'asc' } });
        if (firstStage) firstStageId = firstStage.id;
      }
    }

    if (!firstStageId) {
      const createdStage = await this.prisma.processStage.create({
        data: {
          code: 'SHEARING',
          name: '1. SHEARING',
          defaultOrder: 1,
        },
      });
      firstStageId = createdStage.id;
    }

    return this.prisma.$transaction(async (tx) => {
      let launchSubCardId: string | null = null;
      const fullPcbQty = Number(jobCard.totalPcbQty || jobCard.totalQty || 0);

      if (!jobCard.subJobCards || jobCard.subJobCards.length === 0) {
        if (jobCard.status !== JobCardStatus.CREATED && jobCard.status !== JobCardStatus.NOT_LAUNCHED) {
          throw new BadRequestException(
            `Job Card "${jobCard.jobCardNo}" is already "${jobCard.status}" and cannot be re-launched.`,
          );
        }
        // Auto-create 1 single sub-job card for the full quantity (preserve area fields!)
        const subJobCardNo = jobCard.jobCardNo; // Rule 2: Single-lot WIP No must remain identical to jobCardNo
        const qrCodeValue = `RFE-SJC-${subJobCardNo}-${Date.now().toString().slice(-4)}`;

        const createdSub = await tx.subJobCard.create({
          data: {
            subJobCardNo,
            jobCardId: realJobCardId,
            qty: fullPcbQty,
            totalPcbQty: fullPcbQty,
            custPnlQty: fullPcbQty,
            prodPnlQty: jobCard.prodPnlQty || (fullPcbQty > 0 ? Math.ceil(fullPcbQty / 4) : 0),
            prodPnlAreaSqm: Number(jobCard.prodPnlAreaSqm || jobCard.custPnlAreaSqm || 0),
            custPnlAreaSqm: Number(jobCard.custPnlAreaSqm || jobCard.prodPnlAreaSqm || 0),
            status: SubJobCardStatus.IN_STAGE,
            currentStageId: firstStageId,
            qrCodeValue,
            createdById: jobCard.createdById,
          },
        });
        launchSubCardId = createdSub.id;
      } else {
        if (jobCard.status !== JobCardStatus.CREATED && jobCard.status !== JobCardStatus.NOT_LAUNCHED) {
          throw new BadRequestException(
            `Job Card "${jobCard.jobCardNo}" is already "${jobCard.status}" and cannot be re-launched.`,
          );
        }
        // Move ONLY pending sub job cards to IN_STAGE at stage 1 (never reset active/completed lots)
        await tx.subJobCard.updateMany({
          where: { jobCardId: realJobCardId, status: SubJobCardStatus.PENDING_LAUNCH },
          data: {
            status: SubJobCardStatus.IN_STAGE,
            currentStageId: firstStageId,
          },
        });
        launchSubCardId = jobCard.subJobCards[0]?.id || null;
      }

      let effectiveUser = user;
      const targetUserId = user?.id || user?.sub || user?.userId;
      const targetEmail = user?.email;

      const isUuidLocal = (val?: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val || '');
      if (targetUserId || targetEmail) {
        const dbUser = await tx.user.findFirst({
          where: {
            OR: [
              ...(isUuidLocal(targetUserId) ? [{ id: targetUserId }] : []),
              ...(targetEmail ? [{ email: targetEmail }] : []),
            ],
          },
          include: { role: true, department: true },
        });
        if (dbUser) {
          effectiveUser = {
            ...dbUser,
            sub: dbUser.id,
            roleName: dbUser.role?.name,
            departmentName: dbUser.department?.name,
          };
        }
      }

      // Safe resolution of User ID for foreign-key constraints
      let launchUserId: string | null = null;
      if (effectiveUser?.id) {
        launchUserId = effectiveUser.id;
      }
      if (!launchUserId && (targetUserId || targetEmail)) {
        const found = await tx.user.findFirst({
          where: {
            OR: [
              ...(targetUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetUserId) ? [{ id: targetUserId }] : []),
              ...(targetEmail ? [{ email: targetEmail }] : []),
            ],
          },
          select: { id: true },
        });
        if (found) launchUserId = found.id;
      }
      if (!launchUserId && jobCard.createdById) {
        const found = await tx.user.findUnique({
          where: { id: jobCard.createdById },
          select: { id: true },
        });
        if (found) launchUserId = found.id;
      }
      if (!launchUserId) {
        const fallbackUser = await tx.user.findFirst({ select: { id: true } });
        if (fallbackUser) launchUserId = fallbackUser.id;
      }

      const operatorName = effectiveUser?.name || user?.name || 'Production Planner / Admin';
      const roleName = effectiveUser?.role?.name || effectiveUser?.role || user?.role?.name || user?.role || 'Admin';

      if (launchSubCardId && launchUserId) {
        await tx.stageMovementLog.create({
          data: {
            subJobCardId: launchSubCardId,
            stageId: firstStageId,
            qtyReceived: fullPcbQty,
            qtyProcessed: fullPcbQty,
            qtyForwarded: fullPcbQty,
            qtyRejected: 0,
            qtyHold: 0,
            remarkType: 'INITIAL_LAUNCH',
            remarks: `Job Card released to shop floor by ${operatorName} (${roleName})`,
            createdById: launchUserId,
          },
        });
      }

      const updated = await tx.jobCard.update({
        where: { id: realJobCardId },
        data: {
          status: JobCardStatus.IN_PROGRESS,
          launchedAt: new Date(),
        },
        include: {
          customerPO: { include: { customer: true } },
          product: true,
          processFlowMaster: true,
          subJobCards: { include: { currentStage: true }, orderBy: { subJobCardNo: 'asc' } },
        },
      });

      return updated;
    }, { maxWait: 15000, timeout: 30000 });
  }

  async updateStatus(id: string, status: JobCardStatus) {
    const jobCard = await this.findOne(id);

    return this.prisma.$transaction(async (tx) => {
      if (status === JobCardStatus.COMPLETED) {
        await tx.subJobCard.updateMany({
          where: { jobCardId: jobCard.id },
          data: {
            status: SubJobCardStatus.COMPLETED,
            currentStageId: null,
          },
        });
        return tx.jobCard.update({
          where: { id: jobCard.id },
          data: {
            status: JobCardStatus.COMPLETED,
            completedAt: new Date(),
          },
          include: {
            customerPO: { include: { customer: true } },
            product: true,
            subJobCards: { include: { currentStage: true }, orderBy: { subJobCardNo: 'asc' } },
          },
        });
      } else {
        return tx.jobCard.update({
          where: { id: jobCard.id },
          data: { status },
          include: {
            customerPO: { include: { customer: true } },
            product: true,
            subJobCards: { include: { currentStage: true }, orderBy: { subJobCardNo: 'asc' } },
          },
        });
      }
    });
  }


  async getQrCodeImage(id: string, qrUrl?: string) {
    const jobCard = await this.findOne(id);

    const payload = {
      type: 'JOB_CARD',
      id: jobCard.id,
      jobCardNo: jobCard.jobCardNo,
      productCode: jobCard.product.code,
      totalQty: jobCard.totalQty,
      qrCodeValue: jobCard.qrCodeValue,
    };

    const trimmedUrl = typeof qrUrl === 'string' ? qrUrl.trim() : '';
    const isSafeHttpUrl = /^https?:\/\/[^\s]+$/i.test(trimmedUrl);
    const qrContent = isSafeHttpUrl ? trimmedUrl : JSON.stringify(payload);

    const dataUrl = await qrcode.toDataURL(qrContent, {
      width: 300,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    });

    return {
      id: jobCard.id,
      jobCardNo: jobCard.jobCardNo,
      qrCodeValue: jobCard.qrCodeValue,
      dataUrl,
      payload,
      encodedText: qrContent,
    };
  }

  async getTraceabilityHistory(id: string, user: any) {
    const rawId = (id || '').trim();
    const cleanNo = rawId.replace(/^jc-/, '');
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId);

    const userInclude = {
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: { select: { name: true } },
        department: { select: { name: true } },
        assignedStage: { select: { name: true } },
      },
    };

    let jobCard: any = null;
    const histJcInclude = {
      subJobCards: { include: { currentStage: true } },
      createdBy: userInclude,
      processFlowMaster: { select: { name: true, category: true } },
      product: { select: { specCardNo: true } },
    };
    if (isUuid) {
      jobCard = await this.prisma.jobCard.findUnique({
        where: { id: rawId },
        include: histJcInclude,
      }).catch(() => null);
    }
    if (!jobCard) {
      jobCard = await this.prisma.jobCard.findFirst({
        where: {
          OR: [
            { jobCardNo: rawId },
            { jobCardNo: cleanNo },
            ...(isUuid ? [{ id: rawId }] : []),
          ],
        },
        include: histJcInclude,
      }).catch(() => null);
    }
    if (!jobCard) {
      const subCard = await this.prisma.subJobCard.findFirst({
        where: {
          OR: [
            { subJobCardNo: rawId },
            { subJobCardNo: cleanNo },
            ...(isUuid ? [{ id: rawId }] : []),
          ],
        },
        include: {
          jobCard: {
            include: histJcInclude,
          },
        },
      }).catch(() => null);
      if (subCard && subCard.jobCard) {
        jobCard = subCard.jobCard;
      }
    }

    if (!jobCard) {
      return [];
    }

    const effectiveHistCat = resolveEffectiveJobCategory(jobCard);
    const defaultHistStages =
      effectiveHistCat === 'S'
        ? getSFlowDefinition(jobCard.processFlowMaster?.name).stageNames
        : CATEGORY_FLOW_DEFINITIONS[effectiveHistCat]?.[0]?.stageNames || CATEGORY_FLOW_DEFINITIONS.D[0].stageNames;
    const histFirstStage = defaultHistStages[0] || '1. SHEARING';
    const histLastStage = defaultHistStages[defaultHistStages.length - 1] || '20. PACKING';

    const subJobCardIds = (jobCard.subJobCards || []).map((s: any) => s.id).filter(Boolean);

    let logs = await this.prisma.stageMovementLog.findMany({
      where: {
        OR: [
          { subJobCard: { jobCardId: jobCard.id } },
          ...(subJobCardIds.length > 0 ? [{ subJobCardId: { in: subJobCardIds } }] : []),
        ],
      },
      include: {
        stage: true,
        createdBy: userInclude,
        subJobCard: {
          select: { id: true, subJobCardNo: true, currentStageId: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const formattedLogs: any[] = logs.map((l) => ({
      ...l,
      subJobCard: {
        ...l.subJobCard,
        subJobCardNo: l.subJobCard?.subJobCardNo || jobCard.jobCardNo,
      },
    }));

    // 1. If Job Card is finalized (and no explicit completion log was already recorded), prepend a Final Completion summary entry
    const hasExplicitCompletionLog = formattedLogs.some(
      (l) => l.remarkType === 'JOB_COMPLETED' || l.remarkType === 'JOB_COMPLETED_DIRECT',
    );
    const isFinalizedForHistory =
      jobCard.status === JobCardStatus.COMPLETED ||
      jobCard.status === 'READY_FOR_DISPATCH' ||
      jobCard.status === 'DISPATCHED' ||
      jobCard.status === 'DELIVERED';
    if (isFinalizedForHistory && !hasExplicitCompletionLog) {
      formattedLogs.unshift({
        id: `completed-summary-${jobCard.id}`,
        createdAt: jobCard.completedAt || jobCard.updatedAt || new Date(),
        subJobCard: { subJobCardNo: jobCard.jobCardNo },
        stage: { name: `${histLastStage} (COMPLETED)` },
        stageName: `${histLastStage} (COMPLETED)`,
        qtyReceived: Number(jobCard.totalPcbQty || jobCard.totalQty || 0),
        qtyForwarded: Number(jobCard.totalPcbQty || jobCard.totalQty || 0),
        qtyProcessed: Number(jobCard.totalPcbQty || jobCard.totalQty || 0),
        qtyRejected: 0,
        qtyHold: 0,
        remarkType: 'JOB_COMPLETED',
        remarks: `Job Card Completed: Manufacturing workflow finished successfully and released for dispatch (${Number(jobCard.totalPcbQty || 0)} PCBs)`,
        createdBy: jobCard.createdBy || {
          id: 'system',
          name: 'Production Floor / Admin',
          email: 'admin@rfelectrotech.com',
          role: { name: 'ADMIN' },
          department: { name: 'Management' },
        },
      });
    }

    // 2. Ensure initial launch & creation entries exist as foundational records of the Job Card lifecycle
    const totalQty = Number(jobCard.totalPcbQty || jobCard.totalQty || 0);
    const defaultCreator = jobCard.createdBy || {
      id: jobCard.createdById || 'planner',
      name: 'Production Planner',
      email: 'planner@rfelectrotech.com',
      role: { name: 'PLANNER' },
      department: { name: 'Planning & Control' },
    };

    const existingLaunchLog = formattedLogs.find(
      (l) => l.remarkType === 'INITIAL_LAUNCH' || String(l.id || '').startsWith('initial-launch-'),
    );
    const createdTimeMs = jobCard.createdAt ? new Date(jobCard.createdAt).getTime() : 0;
    const launchedTimeMs = jobCard.launchedAt
      ? new Date(jobCard.launchedAt).getTime()
      : (existingLaunchLog?.createdAt ? new Date(existingLaunchLog.createdAt).getTime() : 0);

    if (!existingLaunchLog && jobCard.launchedAt) {
      const sameTimeAutoLaunch = createdTimeMs > 0 && Math.abs(launchedTimeMs - createdTimeMs) <= 60000;
      formattedLogs.push({
        id: `initial-launch-${jobCard.id}`,
        createdAt: jobCard.launchedAt,
        subJobCard: { subJobCardNo: jobCard.jobCardNo },
        stage: { name: sameTimeAutoLaunch ? `${histFirstStage} (CREATED & LAUNCHED)` : `${histFirstStage} (INITIAL LAUNCH)` },
        stageName: sameTimeAutoLaunch ? `${histFirstStage} (CREATED & LAUNCHED)` : `${histFirstStage} (INITIAL LAUNCH)`,
        qtyReceived: totalQty,
        qtyForwarded: totalQty,
        qtyProcessed: totalQty,
        qtyRejected: 0,
        qtyHold: 0,
        remarkType: 'INITIAL_LAUNCH',
        remarks: sameTimeAutoLaunch
          ? 'Job Card created & immediately released to shop floor (1. SHEARING)'
          : 'Job Card released to shop floor for production launch',
        createdBy: defaultCreator,
      });
    }

    const hasCreatedLog = formattedLogs.some((l) => l.remarkType === 'JOB_CREATED');
    const needsSeparateCreatedEntry =
      !hasCreatedLog &&
      createdTimeMs > 0 &&
      (
        !launchedTimeMs ||
        Math.abs(launchedTimeMs - createdTimeMs) > 60000 ||
        (existingLaunchLog?.createdById && jobCard.createdById && existingLaunchLog.createdById !== jobCard.createdById)
      );

    if (needsSeparateCreatedEntry) {
      formattedLogs.push({
        id: `job-created-${jobCard.id}`,
        createdAt: jobCard.createdAt,
        subJobCard: { subJobCardNo: jobCard.jobCardNo },
        stage: { name: launchedTimeMs ? 'JOB CARD CREATED' : 'JOB CARD CREATED (PENDING LAUNCH)' },
        stageName: launchedTimeMs ? 'JOB CARD CREATED' : 'JOB CARD CREATED (PENDING LAUNCH)',
        qtyReceived: totalQty,
        qtyForwarded: totalQty,
        qtyProcessed: totalQty,
        qtyRejected: 0,
        qtyHold: 0,
        remarkType: 'JOB_CREATED',
        remarks: launchedTimeMs
          ? 'Job Card created in ERP system'
          : 'Job Card created in ERP system (awaiting shop floor launch)',
        createdBy: defaultCreator,
      });
    }

    formattedLogs.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
    );

    return this.filterLogsForUser(formattedLogs, user);
  }

  private filterLogsForUser(logs: any[], user: any) {
    if (!user) return logs;
    const roleName = String(user.roleName || user.role || user.role?.name || '').toUpperCase();
    const isCustomer = roleName === 'CUSTOMER';

    if (isCustomer) {
      return logs.map((l: any) => ({
        ...l,
        createdBy: { id: 'hidden', name: 'Production Floor', email: 'hidden', role: { name: 'Staff' } },
      }));
    }

    return logs;
  }

  private validateUserStagePermission(user: any, currentStage: any) {
    if (!user) {
      throw new ForbiddenException('Authentication required to perform stage operations.');
    }

    const roleName = String(user.roleName || user.role || user.role?.name || user.roleCode || '').toUpperCase();
    const isMasterOrSuper =
      roleName.includes('MASTER') ||
      roleName.includes('SUPER') ||
      roleName.includes('ADMIN') ||
      roleName.includes('PLANNER') ||
      roleName.includes('MANAGER') ||
      roleName === 'MASTER' ||
      roleName === 'SUPER_ADMIN' ||
      roleName === 'SUPER ADMIN' ||
      roleName === 'SUPER_USER' ||
      roleName === 'PRODUCTION_PLANNER' ||
      roleName === 'PRODUCTION_MANAGER';

    if (isMasterOrSuper) {
      return; // Full access for Master, Admin, Manager & Planner
    }

    const userAssignedStageId = String(user.assignedStageId || '').trim();
    const userAssignedStageName = String(user.assignedStageName || user.assignedStage?.name || '').trim();
    const hasAssignedStage =
      (Boolean(userAssignedStageId) && userAssignedStageId.toUpperCase() !== 'ALL') ||
      (Boolean(userAssignedStageName) && userAssignedStageName.toUpperCase() !== 'ALL');

    const isStageIdAccount =
      roleName === 'NORMAL_USER' ||
      roleName === 'PROCESS_OPERATOR' ||
      roleName === 'STAGE_OPERATOR' ||
      roleName === 'PROCESS_USER' ||
      roleName === 'NORMAL' ||
      roleName.includes('OPERATOR') ||
      hasAssignedStage;

    if (isStageIdAccount) {
      throw new ForbiddenException(
        'Forbidden (403): Stage ID accounts have monitoring access only and are not permitted to move, launch, or update job cards.',
      );
    }
  }

  async deleteJobCard(id: string, user: any) {
    if (!user) {
      throw new ForbiddenException('Authentication required to delete a Job Card.');
    }
    const roleName = String(
      user?.roleName || user?.role || user?.role?.name || user?.roleCode || user?.role_name || ''
    ).toUpperCase();
    const isSuperAdminOrMaster =
      roleName.includes('SUPER') ||
      roleName.includes('MASTER') ||
      roleName.includes('ADMIN') ||
      roleName === 'SUPER_ADMIN' ||
      roleName === 'SUPER ADMIN';

    if (!isSuperAdminOrMaster) {
      throw new ForbiddenException(
        'Forbidden (403): Only Super Admin / Master role is authorized to delete Job Cards. Action rejected.'
      );
    }

    const rawId = String(id || '').trim();
    if (!rawId) {
      throw new BadRequestException('Job Card ID or number is required for deletion');
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawId);

    // 1. Search for JobCard directly by exact ID or exact jobCardNo (case-insensitive)
    const jcOr: any[] = [{ jobCardNo: { equals: rawId, mode: 'insensitive' } }];
    if (isUuid) {
      jcOr.push({ id: rawId });
    }

    let jobCard = await this.prisma.jobCard.findFirst({
      where: { OR: jcOr.filter(Boolean) },
      include: { subJobCards: true },
    });

    // 2. If not found, search subJobCard table by exact ID or exact subJobCardNo (case-insensitive)
    if (!jobCard) {
      const subOr: any[] = [{ subJobCardNo: { equals: rawId, mode: 'insensitive' } }];
      if (isUuid) {
        subOr.push({ id: rawId });
      }

      const subCard = await this.prisma.subJobCard.findFirst({
        where: { OR: subOr.filter(Boolean) },
        include: { jobCard: { include: { subJobCards: true } } },
      });

      if (subCard && subCard.jobCard) {
        jobCard = subCard.jobCard;
      }
    }

    if (!jobCard) {
      return {
        success: true,
        message: `Job Card "${rawId}" deleted or not present in database.`,
      };
    }

    const targetId = jobCard.id;

    await this.prisma.$transaction(async (tx) => {
      const subCardIds = (jobCard.subJobCards || []).map((s) => s.id);

      // 1. Detach RM Store FK references to prevent Postgres P2003 foreign-key crashes
      await tx.rmMaterialIssue.updateMany({
        where: { jobCardId: targetId },
        data: { jobCardId: null },
      });
      await tx.rmStockTransaction.updateMany({
        where: { jobCardId: targetId },
        data: { jobCardId: null },
      });

      // 2. Delete associated dispatches (never swallow errors inside a Postgres transaction)
      await tx.dispatch.deleteMany({
        where: { jobCardId: targetId },
      });

      if (subCardIds.length > 0) {
        // 2. Delete stage movement logs
        await tx.stageMovementLog.deleteMany({
          where: { subJobCardId: { in: subCardIds } },
        });

        // 3. Null out parentSubJobCardId on subJobCards to avoid self-referential FK constraint blocks
        await tx.subJobCard.updateMany({
          where: { jobCardId: targetId },
          data: { parentSubJobCardId: null },
        });

        // 4. Delete all subJobCards for this job card
        await tx.subJobCard.deleteMany({
          where: { jobCardId: targetId },
        });
      }

      // 5. Delete master JobCard
      await tx.jobCard.delete({ where: { id: targetId } });
    });

    return {
      success: true,
      message: `Job Card ${jobCard.jobCardNo} deleted permanently from database.`,
    };
  }

  async clearAllJobCards() {
    await this.prisma.$transaction(async (tx) => {
      await tx.rmMaterialIssue.updateMany({ data: { jobCardId: null } });
      await tx.rmStockTransaction.updateMany({ data: { jobCardId: null } });
      await tx.stageMovementLog.deleteMany({});
      await tx.dispatch.deleteMany({});
      await tx.subJobCard.updateMany({ data: { parentSubJobCardId: null } });
      await tx.subJobCard.deleteMany({});
      await tx.jobCard.deleteMany({});
    });
    return { success: true, message: 'All Job Cards cleared successfully' };
  }

  private async getNextProcessStage(currentStage: any, flowSteps?: any[]): Promise<{ targetNextStageId: string | null; isLastStage: boolean }> {
    // 0. If the Job Card's ProcessFlowMaster defines ordered steps, strictly follow that flow!
    if (Array.isArray(flowSteps) && flowSteps.length > 0) {
      const sortedSteps = [...flowSteps].sort((a, b) => (a.stepOrder || 0) - (b.stepOrder || 0));
      if (!currentStage) {
        return {
          targetNextStageId: sortedSteps[0]?.stageId || null,
          isLastStage: false,
        };
      }

      const currentStageName = String(currentStage?.name || '').trim().toLowerCase();
      const currentCleanName = currentStageName.replace(/^\d+[\.\s\-]+/, '').trim();
      const currentCode = String(currentStage?.code || '').trim().toLowerCase();

      let stepIdx = sortedSteps.findIndex((s) => s.stageId === currentStage.id);
      if (stepIdx === -1 && currentStageName) {
        const isDCanonicalFlow = sortedSteps.some((st) => {
          const stClean = String(st.stage?.name || '').trim().toLowerCase().replace(/^\d+[\.\s\-]+/, '');
          return stClean === 'premask-qc/aoi' || stClean === 'vg';
        });
        stepIdx = sortedSteps.findIndex((s) => {
          const sName = String(s.stage?.name || '').trim().toLowerCase();
          const sClean = sName.replace(/^\d+[\.\s\-]+/, '').trim();
          const sCode = String(s.stage?.code || '').trim().toLowerCase();
          return (
            (sName && sName === currentStageName) ||
            (sClean && sClean === currentCleanName) ||
            (currentCode && sCode && sCode === currentCode) ||
            (!isDCanonicalFlow && currentCleanName === 'vg' && sClean === 'v-cut') ||
            (!isDCanonicalFlow && currentCleanName === 'premask-qc/aoi' && sClean === 'premask-qc')
          );
        });
      }

      if (stepIdx >= 0) {
        if (stepIdx >= sortedSteps.length - 1) {
          return { targetNextStageId: null, isLastStage: true };
        }
        return {
          targetNextStageId: sortedSteps[stepIdx + 1]?.stageId || null,
          isLastStage: false,
        };
      }

      // If current stage wasn't in flowSteps (e.g. S-flow card sitting at skipped stage like DML/PLATING),
      // advance forward to the next step after its defaultOrder instead of resetting back to step 0
      const hasTrailingDispatchStep = sortedSteps.some((s) =>
        String(s.stage?.name || '').trim().toLowerCase().includes('dispatch'),
      );
      if (currentCleanName.includes('pack') && !hasTrailingDispatchStep) {
        return { targetNextStageId: null, isLastStage: true };
      }
      const currentOrder = Number(currentStage?.defaultOrder || 0);
      if (currentOrder > 0) {
        const forwardStep = sortedSteps.find((s) => Number(s.stage?.defaultOrder || 0) > currentOrder);
        if (forwardStep?.stageId) {
          return {
            targetNextStageId: forwardStep.stageId,
            isLastStage: false,
          };
        }
        return { targetNextStageId: null, isLastStage: true };
      }
      return {
        targetNextStageId: sortedSteps[0]?.stageId || null,
        isLastStage: false,
      };
    }

    const defaultStageList = [
      { name: '1. SHEARING', code: 'SHR', order: 1 },
      { name: '2. DRILLING', code: 'DRL', order: 2 },
      { name: '3. DRL-QC', code: 'DRL-QC', order: 3 },
      { name: '4. DML', code: 'DML', order: 4 },
      { name: '5. PIT', code: 'PIT', order: 5 },
      { name: '6. PIT-QC', code: 'PIT-QC', order: 6 },
      { name: '7. PLATING', code: 'PLT', order: 7 },
      { name: '8. ETCHING', code: 'ETC', order: 8 },
      { name: '9. PREMASK-QC/AOI', code: 'PM-QC', order: 9 },
      { name: '10. PISM', code: 'PISM', order: 10 },
      { name: '11. PISM-QC', code: 'PISM-QC', order: 11 },
      { name: '12. LEGEND PRINT', code: 'LGD', order: 12 },
      { name: '13. HASL', code: 'HASL', order: 13 },
      { name: '14. HASL-QC', code: 'HASL-QC', order: 14 },
      { name: '15. ROUTING', code: 'RTE', order: 15 },
      { name: '16. VG', code: 'VG', order: 16 },
      { name: '17. BBT', code: 'BBT', order: 17 },
      { name: '18. FQC (AI)', code: 'FQC', order: 18 },
      { name: '19. PDI-AQL', code: 'PDI', order: 19 },
      { name: '20. PACKING', code: 'PKG', order: 20 },
    ];

    const currentStageName = String(currentStage?.name || '').trim();
    const currentCode = String(currentStage?.code || '').trim();
    const currentOrder = currentStage?.defaultOrder || 0;

    // If card is unlaunched (no current stage yet), target stage is Stage 1 (1. SHEARING)
    if (!currentStage && !currentStageName) {
      const firstItem = defaultStageList[0];
      const nextStage = await this.prisma.processStage.findFirst({
        where: {
          OR: [
            { name: firstItem.name },
            { code: firstItem.code },
            { defaultOrder: 1 },
          ],
        },
      });
      return {
        targetNextStageId: nextStage?.id || null,
        isLastStage: false,
      };
    }

    let currIdx = -1;

    // 1. Try numeric prefix from name (e.g. "1. SHEARING" -> 0, "5. PIT" -> 4)
    const numMatch = currentStageName.match(/^(\d+)\./);
    if (numMatch) {
      const n = parseInt(numMatch[1], 10);
      if (n >= 1 && n <= defaultStageList.length) {
        currIdx = n - 1;
      }
    }

    // 2. Try exact code match
    if (currIdx === -1 && currentCode) {
      currIdx = defaultStageList.findIndex((s) => s.code.toLowerCase() === currentCode.toLowerCase());
    }

    // 3. Try exact full name match
    if (currIdx === -1 && currentStageName) {
      currIdx = defaultStageList.findIndex((s) => s.name.toLowerCase() === currentStageName.toLowerCase());
    }

    // 4. Try stripped name match (without numeric prefix)
    if (currIdx === -1 && currentStageName) {
      const cClean = currentStageName.replace(/^\d+[\.\s\-]+/, '').trim().toLowerCase();
      currIdx = defaultStageList.findIndex((s) => {
        const sClean = s.name.replace(/^\d+[\.\s\-]+/, '').trim().toLowerCase();
        return sClean === cClean;
      });
    }

    // 5. Keyword fuzzy fallback
    if (currIdx === -1 && currentStageName) {
      const cLower = currentStageName.toLowerCase();
      if (cLower.includes('shear') || cLower.includes('cutting')) currIdx = 0;
      else if (cLower.includes('drl-qc') || cLower.includes('drill-qc')) currIdx = 2;
      else if (cLower.includes('drill') || cLower.includes('drl')) currIdx = 1;
      else if (cLower.includes('dml')) currIdx = 3;
      else if (cLower.includes('pit-qc') || cLower.includes('pth-qc')) currIdx = 5;
      else if (cLower.includes('pit') || cLower.includes('pth')) currIdx = 4;
      else if (cLower.includes('plat') || cLower.includes('photo')) currIdx = 6;
      else if (cLower.includes('premask') || cLower.includes('aoi') || cLower.includes('etching-qc')) currIdx = 8;
      else if (cLower.includes('etch')) currIdx = 7;
      else if (cLower.includes('pism-qc') || cLower.includes('solder mask-qc') || cLower.includes('sm-qc')) currIdx = 10;
      else if (cLower.includes('pism') || cLower.includes('solder')) currIdx = 9;
      else if (cLower.includes('legend')) currIdx = 11;
      else if (cLower.includes('hasl-qc')) currIdx = 13;
      else if (cLower.includes('hasl') || cLower.includes('hal') || cLower.includes('enig')) currIdx = 12;
      else if (cLower.includes('rout') || cLower.includes('cnc') || cLower.includes('punch')) currIdx = 14;
      else if (cLower === 'vg' || cLower.includes('v-groove') || cLower.includes('vgroove')) currIdx = 15;
      else if (cLower.includes('bbt') || cLower.includes('bare board') || cLower.includes('testing')) currIdx = 16;
      else if (cLower.includes('fqc') || cLower.includes('final qc')) currIdx = 17;
      else if (cLower.includes('pdi') || cLower.includes('aql')) currIdx = 18;
      else if (cLower.includes('pack')) currIdx = 19;
    }

    // 6. DefaultOrder fallback
    if (currIdx === -1 && currentOrder >= 1 && currentOrder <= defaultStageList.length) {
      currIdx = currentOrder - 1;
    }

    // 7. If still not identified, start from stage 1
    if (currIdx === -1) {
      currIdx = 0;
    }

    // If currently at or beyond Stage 20 PACKING (index 19) -> Moving out of last stage means COMPLETED
    if (currIdx >= defaultStageList.length - 1) {
      return { targetNextStageId: null, isLastStage: true };
    }

    // Next stage is currIdx + 1 (1..19)
    const targetItem = defaultStageList[currIdx + 1];
    const targetCleanName = targetItem.name.replace(/^\d+[\.\s\-]+/, '').trim();

    // Look up target stage in database
    let nextStage = await this.prisma.processStage.findFirst({
      where: {
        OR: [
          { name: targetItem.name },
          { name: targetCleanName },
          { code: targetItem.code },
          { defaultOrder: targetItem.order },
        ],
      },
      orderBy: { defaultOrder: 'asc' },
    });

    if (!nextStage) {
      try {
        nextStage = await this.prisma.processStage.create({
          data: {
            name: targetItem.name,
            code: targetItem.code,
            defaultOrder: targetItem.order,
            description: `${targetItem.name} Stage`,
          },
        });
      } catch {
        nextStage = await this.prisma.processStage.findFirst({
          where: {
            OR: [
              { defaultOrder: targetItem.order },
              { code: targetItem.code },
              { name: targetItem.name },
            ],
          },
        });
      }
    }

    return {
      targetNextStageId: nextStage?.id || null,
      isLastStage: false,
    };
  }

  private async resolveSFlowSteps(jobCard: any): Promise<any[]> {
    const existingSteps = jobCard?.processFlowMaster?.steps || [];
    const effectiveCat = jobCard ? resolveEffectiveJobCategory(jobCard) : 'D';
    if (!jobCard) {
      return existingSteps;
    }

    const flowName = String(jobCard.processFlowMaster?.name || '').trim().toUpperCase();
    if (effectiveCat === 'D') {
      const pf01Stages = CATEGORY_FLOW_DEFINITIONS.D[0].stageNames;
      if (
        (!flowName || flowName.startsWith('PF-01') || flowName === 'PF01') &&
        !doesFlowStepsMatchDefinition(existingSteps, pf01Stages)
      ) {
        const dFlow = await this.prisma.processFlowMaster.findFirst({
          where: { name: 'PF-01' },
          include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
        });
        if (dFlow?.steps && doesFlowStepsMatchDefinition(dFlow.steps, pf01Stages)) {
          return dFlow.steps;
        }
      }
      return existingSteps;
    }

    if (effectiveCat === 'M') {
      const expectedMStepCount = CATEGORY_FLOW_DEFINITIONS.M[0].stageNames.length;
      if (existingSteps.length === expectedMStepCount && !flowName.startsWith('PF-')) {
        return existingSteps;
      }

      await this.ensureDependencies();
      const mFlow = await this.prisma.processFlowMaster.findFirst({
        where: { name: 'MF-01' },
        include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
      });

      if (mFlow?.id && jobCard.id && jobCard.processFlowMasterId !== mFlow.id) {
        await this.prisma.jobCard.update({
          where: { id: jobCard.id },
          data: { processFlowMasterId: mFlow.id, category: 'M' },
        }).catch(() => { });
      }

      return mFlow?.steps || existingSteps;
    }

    const targetFlowDef = getSFlowDefinition(flowName);
    const targetFlowName = targetFlowDef.name;
    if (
      existingSteps.length > 0 &&
      !flowName.startsWith('PF-') &&
      doesFlowStepsMatchDefinition(existingSteps, targetFlowDef.stageNames)
    ) {
      return existingSteps;
    }

    let sFlow = await this.prisma.processFlowMaster.findFirst({
      where: { name: targetFlowName },
      include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
    });

    if (!sFlow || !doesFlowStepsMatchDefinition(sFlow.steps, targetFlowDef.stageNames)) {
      await this.ensureDependencies();
      sFlow = await this.prisma.processFlowMaster.findFirst({
        where: { name: targetFlowName },
        include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
      });
    }

    if (sFlow?.id && jobCard.id && jobCard.processFlowMasterId !== sFlow.id) {
      await this.prisma.jobCard.update({
        where: { id: jobCard.id },
        data: { processFlowMasterId: sFlow.id, category: 'S' },
      }).catch(() => { });
    }

    return sFlow?.steps || existingSteps;
  }

  async moveFull(id: string, body: { id?: string; cardId?: string; jobId?: string; jobCardNo?: string; subJobCardNo?: string; rejectPcbQty?: number; rejectQty?: number; remark?: string; remarkType?: string; status?: string } | any, user: any) {
    const cleanStr = (val?: string) => {
      const s = (val || '').trim();
      return s.startsWith('jc-') || s.startsWith('sub-') || s.startsWith('init-') ? '' : s;
    };
    const cardId = cleanStr(body?.cardId || body?.id || id);
    const subJobCardNo = cleanStr(body?.subJobCardNo || id);
    const jobCardNo = cleanStr(body?.jobCardNo);
    const rawTarget = cleanStr(id) || cardId || subJobCardNo || jobCardNo || (body?.jobCardNo || '').trim();
    const searchNo = jobCardNo || rawTarget;

    const isUuid = (val?: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val || '');
    const subInclude = {
      currentStage: true,
      jobCard: {
        include: {
          product: { select: { specCardNo: true } },
          processFlowMaster: {
            include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' as const } } },
          },
        },
      },
    };

    // 1. Strictly look up exact SubJobCard by UUID first so a split lot move NEVER grabs a sibling lot sharing parent jobCardNo
    let subCard: any = null;
    if (isUuid(cardId)) {
      subCard = await this.prisma.subJobCard.findUnique({ where: { id: cardId }, include: subInclude });
    }
    if (!subCard && isUuid(rawTarget) && rawTarget !== cardId) {
      subCard = await this.prisma.subJobCard.findUnique({ where: { id: rawTarget }, include: subInclude });
    }
    if (!subCard && subJobCardNo) {
      subCard = await this.prisma.subJobCard.findFirst({
        where: { OR: [{ subJobCardNo }, { qrCodeValue: subJobCardNo }] },
        include: subInclude,
      });
    }
    if (!subCard && rawTarget && rawTarget !== subJobCardNo) {
      subCard = await this.prisma.subJobCard.findFirst({
        where: { OR: [{ subJobCardNo: rawTarget }, { qrCodeValue: rawTarget }] },
        include: subInclude,
      });
    }
    if (!subCard && searchNo && searchNo !== subJobCardNo && searchNo !== rawTarget) {
      subCard = await this.prisma.subJobCard.findFirst({
        where: { subJobCardNo: searchNo },
        include: subInclude,
      });
    }

    let jobCardId = subCard ? subCard.jobCardId : rawTarget;
    if (!subCard) {
      const jcOr: any[] = [
        { jobCardNo: rawTarget },
        { jobCardNo: searchNo },
      ];
      if (isUuid(rawTarget)) {
        jcOr.push({ id: rawTarget });
      }
      if (isUuid(cardId) && cardId !== rawTarget) {
        jcOr.push({ id: cardId });
      }

      const jc: any = await this.prisma.jobCard.findFirst({
        where: {
          OR: jcOr.filter(Boolean),
        },
        include: {
          subJobCards: { include: { currentStage: true } },
          processFlowMaster: {
            include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
          },
        },
      });

      if (!jc) {
        throw new NotFoundException(`Job Card "${searchNo || rawTarget}" not found in database`);
      }

      if (jc) {
        jobCardId = jc.id;
        if (jc.subJobCards && jc.subJobCards.length > 0) {
          if (subJobCardNo) {
            subCard = jc.subJobCards.find((s: any) => s.subJobCardNo === subJobCardNo || s.subJobCardNo === searchNo);
          }
          if (!subCard && body?.currentStageName) {
            const targetStg = String(body.currentStageName).toLowerCase().replace(/^\d+[\.\s\-]+/, '').trim();
            subCard = jc.subJobCards.find((s: any) => {
              const currStg = String(s.currentStage?.name || '').toLowerCase().replace(/^\d+[\.\s\-]+/, '').trim();
              return currStg === targetStg;
            });
          }
          if (!subCard) {
            subCard = jc.subJobCards[0] as any;
          }
          if (subCard && !subCard.jobCard) {
            subCard.jobCard = jc;
          }
        }
      }
    }

    if (!subCard) {
      throw new NotFoundException(`Job Card "${searchNo || rawTarget}" not found`);
    }

    // Strict D/S/M category isolation check
    if (subCard.jobCard) {
      assertCategoryMatches(body?.expectedCategory || body?.category, subCard.jobCard);
      const effectiveCat = resolveEffectiveJobCategory(subCard.jobCard);
      const flowCat =
        normalizeCategory(subCard.jobCard.processFlowMaster?.category) ||
        detectCategoryFromFlowName(subCard.jobCard.processFlowMaster?.name);
      if (flowCat && !((effectiveCat === 'S' || effectiveCat === 'M') && flowCat === 'D')) {
        assertCategoryMatches(flowCat, subCard.jobCard);
      }
    }

    let effectiveUser = user;
    const targetUserId = user?.id || user?.sub || user?.userId;
    const targetEmail = user?.email;

    if (targetUserId || targetEmail) {
      const dbUser = await this.prisma.user.findFirst({
        where: {
          OR: [
            ...(isUuid(targetUserId) ? [{ id: targetUserId }] : []),
            ...(targetEmail ? [{ email: targetEmail }] : []),
          ],
        },
        include: { role: true, department: true, assignedStage: true },
      });
      if (dbUser) {
        effectiveUser = {
          ...dbUser,
          sub: dbUser.id,
          roleName: dbUser.role?.name,
          departmentName: dbUser.department?.name,
          assignedStageName: dbUser.assignedStage?.name,
        };
      }
    }

    let currentStage = subCard.currentStage;
    if (!currentStage && subCard.currentStageId) {
      currentStage = await this.prisma.processStage.findUnique({ where: { id: subCard.currentStageId } });
    }

    // ENFORCE STAGE-WISE USER ACCESS RIGHT AT BACKEND / API LEVEL
    this.validateUserStagePermission(effectiveUser, currentStage);

    // Pass the actual process flow steps to determine correct next stage
    const flowSteps = await this.resolveSFlowSteps(subCard.jobCard);
    const { targetNextStageId, isLastStage } = await this.getNextProcessStage(currentStage, flowSteps);

    if (body?.status === 'COMPLETED') {
      const allowDirectComplete = Boolean(body?.allowDirectComplete);
      if (!isLastStage && !allowDirectComplete) {
        throw new BadRequestException(
          `Cannot mark Job Card completed while lot "${subCard.subJobCardNo}" is at "${currentStage?.name || 'an intermediate stage'}". Complete the final stage first or enable direct completion.`,
        );
      }
      const isDirectComplete = !isLastStage && allowDirectComplete;

      // Resolve valid actor userId for traceability audit log
      let completionUserId: string | null = effectiveUser?.id || null;
      if (!completionUserId && (targetUserId || targetEmail)) {
        const found = await this.prisma.user.findFirst({
          where: {
            OR: [
              ...(isUuid(targetUserId) ? [{ id: targetUserId }] : []),
              ...(targetEmail ? [{ email: targetEmail }] : []),
            ],
          },
          select: { id: true },
        });
        if (found) completionUserId = found.id;
      }
      if (!completionUserId && subCard.createdById) {
        completionUserId = subCard.createdById;
      }
      if (!completionUserId) {
        const fallbackUser = await this.prisma.user.findFirst({ select: { id: true } });
        completionUserId = fallbackUser?.id || null;
      }

      const logStageId =
        currentStage?.id ||
        subCard.currentStageId ||
        flowSteps?.[0]?.stageId ||
        null;
      const lotPcbQty = Number(subCard.totalPcbQty || subCard.qty || 0);

      return this.prisma.$transaction(async (tx) => {
        if (logStageId && completionUserId) {
          await tx.stageMovementLog.create({
            data: {
              subJobCardId: subCard.id,
              stageId: logStageId,
              qtyReceived: lotPcbQty,
              qtyProcessed: lotPcbQty,
              qtyForwarded: lotPcbQty,
              qtyRejected: 0,
              qtyHold: 0,
              isOverride: isDirectComplete,
              remarkType: isDirectComplete ? 'JOB_COMPLETED_DIRECT' : 'JOB_COMPLETED',
              remarks:
                body?.remark ||
                (isDirectComplete
                  ? `Direct completion & Ready for Dispatch from "${currentStage?.name || 'intermediate stage'}"`
                  : `Lot marked COMPLETED & Ready for Dispatch at "${currentStage?.name || 'final stage'}"`),
              createdById: completionUserId,
            },
          });
        }
        await tx.subJobCard.update({
          where: { id: subCard.id },
          data: { status: SubJobCardStatus.COMPLETED, currentStageId: null },
        });
        const remainingActive = await tx.subJobCard.count({
          where: {
            jobCardId,
            status: { notIn: [SubJobCardStatus.COMPLETED, SubJobCardStatus.REJECTED_SCRAP] },
          },
        });
        if (remainingActive === 0) {
          await tx.jobCard.update({
            where: { id: jobCardId },
            data: { status: JobCardStatus.COMPLETED, completedAt: new Date(), updatedAt: new Date() },
          });
        }
        return this.findOne(jobCardId, tx);
      });
    }

    // Safe resolution of User ID for foreign-key constraints
    let userId: string | null = null;
    if (effectiveUser?.id) {
      userId = effectiveUser.id;
    }
    if (!userId && (targetUserId || targetEmail)) {
      const found = await this.prisma.user.findFirst({
        where: {
          OR: [
            ...(targetUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetUserId) ? [{ id: targetUserId }] : []),
            ...(targetEmail ? [{ email: targetEmail }] : []),
          ],
        },
        select: { id: true },
      });
      if (found) userId = found.id;
    }
    if (!userId && currentStage?.id) {
      const stageOp = await this.prisma.user.findFirst({
        where: { assignedStageId: currentStage.id },
        select: { id: true },
      });
      if (stageOp) userId = stageOp.id;
    }
    if (!userId && subCard.createdById) {
      const found = await this.prisma.user.findUnique({
        where: { id: subCard.createdById },
        select: { id: true },
      });
      if (found) userId = found.id;
    }
    if (!userId) {
      const fallbackUser = await this.prisma.user.findFirst({ select: { id: true } });
      if (fallbackUser) userId = fallbackUser.id;
    }
    const rejectPcb = Math.max(0, Number(body.rejectPcbQty || body.rejectQty) || 0);
    const currentPcb = Number(subCard.totalPcbQty || subCard.qty || 0);
    const currentArea = subCard.custPnlAreaSqm || subCard.prodPnlAreaSqm || 0;

    if (rejectPcb > currentPcb) {
      throw new BadRequestException(`Rejection PCB Qty (${rejectPcb}) cannot exceed current lot quantity (${currentPcb})`);
    }

    const movedPcb = currentPcb - rejectPcb;
    const unitArea = currentPcb > 0 ? currentArea / currentPcb : 0;
    const movedArea = Number((movedPcb * unitArea).toFixed(2));

    const rType = body.remarkType || (rejectPcb > 0 ? 'REJECTION' : (body.remark?.toLowerCase().includes('rework') ? 'REWORK' : body.remark?.toLowerCase().includes('process issue') ? 'PROCESS_ISSUE' : 'NONE'));
    const formattedRemarks = body.remark
      ? `[${rType}] ${body.remark}${rejectPcb > 0 ? ` (${rejectPcb} PCBs Rejected)` : ''}`
      : `[${rType}] Full Job Movement to next stage${rejectPcb > 0 ? ` (${rejectPcb} PCBs Rejected)` : ''}`;

    return this.prisma.$transaction(async (tx) => {
      let movementStageId = subCard.currentStageId || targetNextStageId;
      if (!movementStageId) {
        const firstStage = await tx.processStage.findFirst({ orderBy: { defaultOrder: 'asc' } });
        movementStageId = firstStage?.id || '';
      }
      // Create movement log with exact remarkType & QC review status so rejections show up in QC queue
      await tx.stageMovementLog.create({
        data: {
          subJobCardId: subCard.id,
          stageId: movementStageId,
          qtyReceived: currentPcb,
          qtyProcessed: currentPcb,
          qtyForwarded: movedPcb,
          qtyRejected: rejectPcb,
          qtyHold: 0,
          remarkType: rType,
          qcReviewStatus: rejectPcb > 0 ? 'PENDING_QC' : 'NOT_APPLICABLE',
          rejectionReason: rejectPcb > 0 ? (body.remark || 'Stage Rejection') : null,
          remarks: formattedRemarks,
          createdById: userId,
        },
      });

      // If 100% rejected (0 PCBs remaining), mark this lot REJECTED_SCRAP instead of advancing a 0-qty lot
      if (movedPcb <= 0) {
        await tx.subJobCard.update({
          where: { id: subCard.id },
          data: {
            status: SubJobCardStatus.REJECTED_SCRAP,
            qty: 0,
            totalPcbQty: 0,
            custPnlQty: 0,
            prodPnlQty: 0,
            custPnlAreaSqm: 0,
            prodPnlAreaSqm: 0,
            qtyRejected: (subCard.qtyRejected || 0) + rejectPcb,
          },
        });
        const remainingActive = await tx.subJobCard.count({
          where: {
            jobCardId,
            status: { notIn: [SubJobCardStatus.COMPLETED, SubJobCardStatus.REJECTED_SCRAP] },
          },
        });
        if (remainingActive === 0) {
          await tx.jobCard.update({
            where: { id: jobCardId },
            data: { status: JobCardStatus.COMPLETED, completedAt: new Date(), updatedAt: new Date() },
          });
        }
        return { success: true, message: 'All remaining quantity rejected; lot marked REJECTED_SCRAP.' };
      }

      if (!isLastStage) {
        let stageToSetId = targetNextStageId;
        if (!stageToSetId) {
          // Stay safely on current stage rather than jumping to wrong category stage (e.g. D's DRILLING for SF-02/MF-01)
          stageToSetId = subCard.currentStageId;
        }

        // AUTOMATIC LOT REUNIFICATION / MERGE (do not mix rework lots with regular lots):
        // Check if another sub-job-card of the SAME parent Job Card already exists at targetNextStageId
        const existingSubAtNextStage = await tx.subJobCard.findFirst({
          where: {
            jobCardId: subCard.jobCardId,
            currentStageId: stageToSetId,
            id: { not: subCard.id },
            status: SubJobCardStatus.IN_STAGE,
            isRework: Boolean((subCard as any).isRework),
          },
        });

        if (existingSubAtNextStage) {
          // Re-unite split lots: merge movedPcb and movedArea into the waiting sibling (preserve prodPnlAreaSqm fallback)
          const mergedQty = (existingSubAtNextStage.totalPcbQty || existingSubAtNextStage.qty || 0) + movedPcb;
          const existingArea = existingSubAtNextStage.custPnlAreaSqm || existingSubAtNextStage.prodPnlAreaSqm || 0;
          const mergedArea = Number((existingArea + movedArea).toFixed(2));

          await tx.subJobCard.update({
            where: { id: existingSubAtNextStage.id },
            data: {
              qty: mergedQty,
              totalPcbQty: mergedQty,
              custPnlQty: mergedQty,
              prodPnlQty: Math.ceil(mergedQty / 4),
              custPnlAreaSqm: mergedArea,
              prodPnlAreaSqm: mergedArea,
              qtyRejected: (existingSubAtNextStage.qtyRejected || 0) + (subCard.qtyRejected || 0) + rejectPcb,
              status: SubJobCardStatus.IN_STAGE,
            },
          });

          // Preserve complete traceability logs & avoid self-ref FK violation when deleting subCard
          await tx.stageMovementLog.updateMany({
            where: { subJobCardId: subCard.id },
            data: { subJobCardId: existingSubAtNextStage.id },
          });
          await tx.subJobCard.updateMany({
            where: { parentSubJobCardId: subCard.id },
            data: { parentSubJobCardId: existingSubAtNextStage.id },
          });

          // Delete the now-reunited redundant sub-card row
          await tx.subJobCard.delete({
            where: { id: subCard.id },
          });

          // Zero-regression rule: Single-lot WIP No must remain identical to jobCardNo
          const remainingSubs = await tx.subJobCard.findMany({
            where: { jobCardId: subCard.jobCardId },
          });
          if (remainingSubs.length === 1 && !remainingSubs[0].isRework && !/-RW\d+$/i.test(remainingSubs[0].subJobCardNo || '')) {
            const parentJc = await tx.jobCard.findUnique({
              where: { id: subCard.jobCardId },
              select: { jobCardNo: true },
            });
            if (parentJc) {
              await tx.subJobCard.update({
                where: { id: existingSubAtNextStage.id },
                data: { subJobCardNo: parentJc.jobCardNo },
              });
            }
          }
        } else {
          await tx.subJobCard.update({
            where: { id: subCard.id },
            data: {
              currentStageId: stageToSetId,
              status: SubJobCardStatus.IN_STAGE,
              qty: movedPcb,
              totalPcbQty: movedPcb,
              custPnlQty: movedPcb,
              prodPnlQty: Math.ceil(movedPcb / 4),
              custPnlAreaSqm: movedArea,
              prodPnlAreaSqm: movedArea,
              qtyRejected: (subCard.qtyRejected || 0) + rejectPcb,
            },
          });
        }

        await tx.jobCard.update({
          where: { id: jobCardId },
          data: {
            status: JobCardStatus.IN_PROGRESS,
            updatedAt: new Date(),
          },
        });
      } else {
        // Last stage reached (PACKING / DISPATCH) -> Mark completed
        // Check if there is already another completed sub-job-card of the SAME parent Job Card
        const existingCompletedSub = await tx.subJobCard.findFirst({
          where: {
            jobCardId: subCard.jobCardId,
            id: { not: subCard.id },
            status: SubJobCardStatus.COMPLETED,
          },
        });

        if (existingCompletedSub) {
          const mergedQty = (existingCompletedSub.totalPcbQty || existingCompletedSub.qty || 0) + movedPcb;
          const existingCompletedArea = existingCompletedSub.custPnlAreaSqm || existingCompletedSub.prodPnlAreaSqm || 0;
          const mergedArea = Number((existingCompletedArea + movedArea).toFixed(2));

          await tx.subJobCard.update({
            where: { id: existingCompletedSub.id },
            data: {
              qty: mergedQty,
              totalPcbQty: mergedQty,
              custPnlQty: mergedQty,
              prodPnlQty: Math.ceil(mergedQty / 4),
              custPnlAreaSqm: mergedArea,
              prodPnlAreaSqm: mergedArea,
              qtyRejected: (existingCompletedSub.qtyRejected || 0) + (subCard.qtyRejected || 0) + rejectPcb,
              status: SubJobCardStatus.COMPLETED,
            },
          });

          await tx.stageMovementLog.updateMany({
            where: { subJobCardId: subCard.id },
            data: { subJobCardId: existingCompletedSub.id },
          });
          await tx.subJobCard.updateMany({
            where: { parentSubJobCardId: subCard.id },
            data: { parentSubJobCardId: existingCompletedSub.id },
          });

          await tx.subJobCard.delete({
            where: { id: subCard.id },
          });

          const remainingSubs = await tx.subJobCard.findMany({
            where: { jobCardId: subCard.jobCardId },
          });
          if (remainingSubs.length === 1 && !remainingSubs[0].isRework && !/-RW\d+$/i.test(remainingSubs[0].subJobCardNo || '')) {
            const parentJc = await tx.jobCard.findUnique({
              where: { id: subCard.jobCardId },
              select: { jobCardNo: true },
            });
            if (parentJc) {
              await tx.subJobCard.update({
                where: { id: existingCompletedSub.id },
                data: { subJobCardNo: parentJc.jobCardNo },
              });
            }
          }
        } else {
          // Find the flow's last stage (or PACKING) to keep it set
          const lastFlowStepStageId =
            Array.isArray(flowSteps) && flowSteps.length > 0
              ? [...flowSteps].sort((a, b) => (a.stepOrder || 0) - (b.stepOrder || 0))[flowSteps.length - 1]?.stageId
              : null;
          const packingStage = lastFlowStepStageId
            ? { id: lastFlowStepStageId }
            : await tx.processStage.findFirst({
              where: { OR: [{ name: '20. PACKING' }, { code: 'PKG' }, { defaultOrder: 20 }] },
            });
          await tx.subJobCard.update({
            where: { id: subCard.id },
            data: {
              currentStageId: packingStage?.id ?? subCard.currentStageId,
              status: SubJobCardStatus.COMPLETED,
              qty: movedPcb,
              totalPcbQty: movedPcb,
              custPnlQty: movedPcb,
              prodPnlQty: Math.ceil(movedPcb / 4),
              custPnlAreaSqm: movedArea,
              prodPnlAreaSqm: movedArea,
              qtyRejected: (subCard.qtyRejected || 0) + rejectPcb,
            },
          });
        }

        // Only mark parent Job Card COMPLETED when ALL sibling sub-lots have finished
        const remainingActiveLots = await tx.subJobCard.count({
          where: {
            jobCardId,
            status: { notIn: [SubJobCardStatus.COMPLETED, SubJobCardStatus.REJECTED_SCRAP] },
          },
        });
        if (remainingActiveLots === 0) {
          await tx.jobCard.update({
            where: { id: jobCardId },
            data: {
              status: JobCardStatus.COMPLETED,
              completedAt: new Date(),
              updatedAt: new Date(),
            },
          });
        }
      }

      return {
        success: true,
        message: `Job Card moved successfully to next process stage.`,
      };
    }, { maxWait: 15000, timeout: 30000 });
  }

  async movePartial(
    id: string,
    body: {
      id?: string;
      cardId?: string;
      jobCardNo?: string;
      subJobCardNo?: string;
      currentStageName?: string;
      stageId?: string;
      qtyToMove: number;
      areaToMove?: number;
      remark?: string;
      pendingWorkReason?: string;
      remarkType?: string;
    } | any,
    user: any,
  ) {
    const cleanStr = (val?: string) => {
      const s = (val || '').trim();
      return s.startsWith('jc-') || s.startsWith('sub-') || s.startsWith('init-') ? '' : s;
    };
    const cardId = cleanStr(body?.cardId || body?.id || id);
    const subJobCardNo = cleanStr(body?.subJobCardNo || id);
    const jobCardNo = cleanStr(body?.jobCardNo);
    const rawTarget = cleanStr(id) || cardId || subJobCardNo || jobCardNo || (body?.jobCardNo || '').trim();
    const searchNo = jobCardNo || rawTarget;

    const isUuid = (val?: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val || '');

    const subCardOr: any[] = [];
    if (isUuid(cardId)) subCardOr.push({ id: cardId });
    if (rawTarget && isUuid(rawTarget) && rawTarget !== cardId) subCardOr.push({ id: rawTarget });
    if (subJobCardNo) subCardOr.push({ subJobCardNo });
    if (rawTarget && rawTarget !== subJobCardNo && rawTarget !== searchNo) subCardOr.push({ subJobCardNo: rawTarget });
    if (searchNo && searchNo !== rawTarget) subCardOr.push({ subJobCardNo: searchNo });
    if (rawTarget) subCardOr.push({ qrCodeValue: rawTarget });

    let subCard: any = subCardOr.length > 0 ? await this.prisma.subJobCard.findFirst({
      where: {
        OR: subCardOr.filter(Boolean),
      },
      include: {
        currentStage: true,
        jobCard: {
          include: {
            product: { select: { specCardNo: true } },
            processFlowMaster: {
              include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
            },
          },
        },
      },
    }) : null;

    let jobCardId = subCard ? subCard.jobCardId : rawTarget;
    if (!subCard) {
      const jcOr: any[] = [];
      if (searchNo) jcOr.push({ jobCardNo: searchNo });
      if (rawTarget && rawTarget !== searchNo) jcOr.push({ jobCardNo: rawTarget });
      if (isUuid(rawTarget)) jcOr.push({ id: rawTarget });
      if (cardId && isUuid(cardId)) jcOr.push({ id: cardId });

      let jc: any = await this.prisma.jobCard.findFirst({
        where: {
          OR: jcOr.filter(Boolean),
        },
        include: {
          subJobCards: { include: { currentStage: true } },
          processFlowMaster: {
            include: { steps: { include: { stage: true }, orderBy: { stepOrder: 'asc' } } },
          },
        },
      });

      if (!jc) {
        throw new NotFoundException(`Job Card or Sub-Job Card "${rawTarget}" not found in database`);
      }

      jobCardId = jc.id;
      if (jc.subJobCards && jc.subJobCards.length > 0) {
        if (subJobCardNo) {
          subCard = jc.subJobCards.find((s: any) => s.subJobCardNo === subJobCardNo || s.subJobCardNo === searchNo);
        }
        if (!subCard && body?.currentStageName) {
          const targetStg = String(body.currentStageName).toLowerCase().replace(/^\d+[\.\s\-]+/, '').trim();
          subCard = jc.subJobCards.find((s: any) => {
            const currStg = String(s.currentStage?.name || '').toLowerCase().replace(/^\d+[\.\s\-]+/, '').trim();
            return currStg === targetStg;
          });
        }
        if (!subCard) {
          subCard = jc.subJobCards[0] as any;
        }
        if (subCard && !subCard.jobCard) {
          subCard.jobCard = jc;
        }
      }

      if (!subCard) {
        const fullQty = Number(jc.totalPcbQty || jc.custPnlQty || 0);
        const initSteps = await this.resolveSFlowSteps(jc);
        const firstStage = initSteps?.[0]?.stageId
          ? { id: initSteps[0].stageId }
          : await this.prisma.processStage.findFirst({ orderBy: { defaultOrder: 'asc' } });
        subCard = (await this.prisma.subJobCard.create({
          data: {
            subJobCardNo: jc.jobCardNo,
            jobCardId: jc.id,
            qty: fullQty,
            totalPcbQty: fullQty,
            custPnlQty: fullQty,
            prodPnlQty: fullQty > 0 ? Math.ceil(fullQty / 4) : 0,
            custPnlAreaSqm: jc.custPnlAreaSqm || 0,
            prodPnlAreaSqm: jc.prodPnlAreaSqm || jc.custPnlAreaSqm || 0,
            status: SubJobCardStatus.IN_STAGE,
            currentStageId: firstStage?.id || null,
            qrCodeValue: `RFE-SJC-${jc.jobCardNo}-${Date.now().toString().slice(-4)}`,
            createdById: user?.id || jc.createdById,
          },
          include: { currentStage: true },
        })) as any;
        subCard.jobCard = jc;
      }
    } else {
      jobCardId = subCard.jobCardId;
    }

    // Strict D/S/M category isolation check
    if (subCard.jobCard) {
      assertCategoryMatches(body?.expectedCategory || body?.category, subCard.jobCard);
      const effectiveCat = resolveEffectiveJobCategory(subCard.jobCard);
      const flowCat =
        normalizeCategory(subCard.jobCard.processFlowMaster?.category) ||
        detectCategoryFromFlowName(subCard.jobCard.processFlowMaster?.name);
      if (flowCat && !((effectiveCat === 'S' || effectiveCat === 'M') && flowCat === 'D')) {
        assertCategoryMatches(flowCat, subCard.jobCard);
      }
    }

    let effectiveUser = user;
    const targetUserId = user?.id || user?.sub || user?.userId;
    const targetEmail = user?.email;

    if (targetUserId || targetEmail) {
      const dbUser = await this.prisma.user.findFirst({
        where: {
          OR: [
            ...(isUuid(targetUserId) ? [{ id: targetUserId }] : []),
            ...(targetEmail ? [{ email: targetEmail }] : []),
          ],
        },
        include: { role: true, department: true, assignedStage: true },
      });
      if (dbUser) {
        effectiveUser = {
          ...dbUser,
          sub: dbUser.id,
          roleName: dbUser.role?.name,
          departmentName: dbUser.department?.name,
          assignedStageName: dbUser.assignedStage?.name,
        };
      }
    }

    const qtyToMove = Number(body.qtyToMove);
    const masterPcbQty = Number(subCard.totalPcbQty || subCard.qty || 0);

    if (!Number.isFinite(qtyToMove) || !Number.isInteger(qtyToMove) || qtyToMove <= 0 || qtyToMove >= masterPcbQty) {
      throw new BadRequestException(
        `Quantity to move (${qtyToMove} PCBs) must be a positive integer less than remaining lot quantity (${masterPcbQty} PCBs)`,
      );
    }

    let currentStage = subCard.currentStage;
    if (!currentStage && subCard.currentStageId) {
      currentStage = await this.prisma.processStage.findUnique({ where: { id: subCard.currentStageId } });
    }

    // ENFORCE STAGE-WISE USER ACCESS RIGHT AT BACKEND / API LEVEL
    this.validateUserStagePermission(effectiveUser, currentStage);

    // Pass the actual process flow steps to determine correct next stage
    const flowSteps = await this.resolveSFlowSteps(subCard.jobCard);
    const { targetNextStageId, isLastStage } = await this.getNextProcessStage(currentStage, flowSteps);

    if (!targetNextStageId || isLastStage) {
      throw new BadRequestException('Job is already at the final stage and cannot move further');
    }

    const currentTotalArea = subCard.custPnlAreaSqm || subCard.prodPnlAreaSqm || 0;
    const rawAreaToMove = body.areaToMove !== undefined && body.areaToMove !== null ? Number(body.areaToMove) : NaN;
    const computedAreaToMove =
      currentTotalArea > 0 && masterPcbQty > 0
        ? Number(((currentTotalArea * qtyToMove) / masterPcbQty).toFixed(2))
        : 0;
    const areaToMove =
      Number.isFinite(rawAreaToMove) && rawAreaToMove >= 0 && rawAreaToMove <= currentTotalArea
        ? Number(rawAreaToMove.toFixed(2))
        : computedAreaToMove;
    const remainingQty = masterPcbQty - qtyToMove;

    // Safe resolution of User ID for foreign-key constraints
    let userId: string | null = null;
    if (effectiveUser?.id) {
      userId = effectiveUser.id;
    }
    if (!userId && (targetUserId || targetEmail)) {
      const found = await this.prisma.user.findFirst({
        where: {
          OR: [
            ...(targetUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetUserId) ? [{ id: targetUserId }] : []),
            ...(targetEmail ? [{ email: targetEmail }] : []),
          ],
        },
        select: { id: true },
      });
      if (found) userId = found.id;
    }
    if (!userId && currentStage?.id) {
      const stageOp = await this.prisma.user.findFirst({
        where: { assignedStageId: currentStage.id },
        select: { id: true },
      });
      if (stageOp) userId = stageOp.id;
    }
    if (!userId && subCard.createdById) {
      const found = await this.prisma.user.findUnique({
        where: { id: subCard.createdById },
        select: { id: true },
      });
      if (found) userId = found.id;
    }
    if (!userId) {
      const fallbackUser = await this.prisma.user.findFirst({ select: { id: true } });
      if (fallbackUser) userId = fallbackUser.id;
    }

    return this.prisma.$transaction(async (tx) => {
      let partStageId = subCard.currentStageId || targetNextStageId;
      if (!partStageId) {
        const firstStage = await tx.processStage.findFirst({ orderBy: { defaultOrder: 'asc' } });
        partStageId = firstStage?.id || '';
      }
      // 1. Log partial movement (qtyProcessed reflects qty moved, not double-counting retained lot!)
      await tx.stageMovementLog.create({
        data: {
          subJobCardId: subCard.id,
          stageId: partStageId,
          qtyReceived: masterPcbQty,
          qtyProcessed: qtyToMove,
          qtyForwarded: qtyToMove,
          qtyRejected: 0,
          qtyHold: 0,
          rejectionReason: body.pendingWorkReason || null,
          remarkType: body.remarkType || 'INCOMPLETE_MOVEMENT',
          remarks: body.remark || `Uncompleted / Partial Job Movement: ${qtyToMove} PCBs moved to next stage (${remainingQty} PCBs retained)`,
          createdById: userId,
        },
      });

      // 2. Reunite if sibling lot (matching isRework flag!) is already waiting at targetNextStageId
      const existingSubAtNextStage = await tx.subJobCard.findFirst({
        where: {
          jobCardId: subCard.jobCardId,
          currentStageId: targetNextStageId,
          id: { not: subCard.id },
          status: SubJobCardStatus.IN_STAGE,
          isRework: Boolean((subCard as any).isRework),
        },
      });

      if (existingSubAtNextStage) {
        const mergedQty = (existingSubAtNextStage.totalPcbQty || existingSubAtNextStage.qty || 0) + qtyToMove;
        const existingArea = existingSubAtNextStage.custPnlAreaSqm || existingSubAtNextStage.prodPnlAreaSqm || 0;
        const mergedArea = Number((existingArea + areaToMove).toFixed(2));
        await tx.subJobCard.update({
          where: { id: existingSubAtNextStage.id },
          data: {
            qty: mergedQty,
            totalPcbQty: mergedQty,
            custPnlQty: mergedQty,
            prodPnlQty: Math.ceil(mergedQty / 4),
            custPnlAreaSqm: mergedArea,
            prodPnlAreaSqm: mergedArea,
            status: SubJobCardStatus.IN_STAGE,
          },
        });
        await tx.stageMovementLog.create({
          data: {
            subJobCardId: existingSubAtNextStage.id,
            stageId: targetNextStageId,
            qtyReceived: qtyToMove,
            qtyProcessed: qtyToMove,
            qtyForwarded: qtyToMove,
            qtyRejected: 0,
            qtyHold: 0,
            remarkType: 'LOT_MERGE',
            remarks: `Partial Lot Merge: +${qtyToMove} PCBs merged from ${subCard.subJobCardNo} (Total now ${mergedQty} PCBs)`,
            createdById: userId,
          },
        });
      } else {
        const allSubs = await tx.subJobCard.findMany({
          where: { jobCardId: subCard.jobCardId },
          select: { subJobCardNo: true },
        });

        const parentJobCard = subCard.jobCard || (await tx.jobCard.findUnique({
          where: { id: subCard.jobCardId },
          select: { jobCardNo: true },
        }));
        const baseJobCardNo = parentJobCard?.jobCardNo || subCard.subJobCardNo;

        // Follow user rule: Split lots receive sequential unused uppercase letter suffixes (-A, -B, -C...)
        const usedLetters = new Set<string>();
        for (const s of allSubs) {
          if (s.subJobCardNo.startsWith(`${baseJobCardNo}-`)) {
            const suffix = s.subJobCardNo.slice(`${baseJobCardNo}-`.length).trim();
            if (/^[A-Z]+$/i.test(suffix)) usedLetters.add(suffix.toUpperCase());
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
        let letterSuffix = toLetters(letterIdx);
        while (usedLetters.has(letterSuffix)) {
          letterIdx++;
          letterSuffix = toLetters(letterIdx);
        }
        const nextSubNo = `${baseJobCardNo}-${letterSuffix}`;

        await tx.subJobCard.create({
          data: {
            subJobCardNo: nextSubNo,
            jobCardId: subCard.jobCardId,
            parentSubJobCardId: subCard.id,
            isRework: Boolean((subCard as any).isRework),
            qty: qtyToMove,
            totalPcbQty: qtyToMove,
            custPnlQty: qtyToMove,
            prodPnlQty: Math.ceil(qtyToMove / 4),
            custPnlAreaSqm: areaToMove,
            prodPnlAreaSqm: areaToMove,
            status: SubJobCardStatus.IN_STAGE,
            currentStageId: targetNextStageId,
            qrCodeValue: `RFE-SJC-${nextSubNo}-${Date.now().toString().slice(-4)}`,
            createdById: userId,
          },
        });
      }

      await tx.subJobCard.update({
        where: { id: subCard.id },
        data: {
          qty: remainingQty,
          totalPcbQty: remainingQty,
          custPnlQty: remainingQty,
          prodPnlQty: Math.ceil(remainingQty / 4),
          custPnlAreaSqm: Number(Math.max(0, currentTotalArea - areaToMove).toFixed(2)),
          prodPnlAreaSqm: Number(Math.max(0, currentTotalArea - areaToMove).toFixed(2)),
          status: SubJobCardStatus.IN_STAGE,
        },
      });

      // Ensure parent JobCard status is IN_PROGRESS so it displays as active across all devices
      await tx.jobCard.update({
        where: { id: subCard.jobCardId },
        data: {
          status: JobCardStatus.IN_PROGRESS,
          launchedAt: subCard.jobCard?.launchedAt || new Date(),
        },
      });

      return this.findOne(jobCardId, tx);
    }, { maxWait: 15000, timeout: 30000 });
  }
}


import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CATEGORY_FLOW_DEFINITIONS,
  detectCategoryFromPartCode,
  getSFlowDefinition,
  normalizeCategory,
  normalizeSFlowName,
  resolveEffectiveJobCategory,
} from '../../common/utils/job-category.util';

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService) { }

  private getCanonicalAreaSqm(jc: any): number {
    if (!jc) return 0;
    if (jc.custPnlAreaSqm && Number(jc.custPnlAreaSqm) > 0) return Number(jc.custPnlAreaSqm);
    if (jc.prodPnlAreaSqm && Number(jc.prodPnlAreaSqm) > 0) return Number(jc.prodPnlAreaSqm);
    return 0;
  }

  private getCanonicalPcbQty(jc: any): number {
    if (!jc) return 0;
    if (jc.totalPcbQty && Number(jc.totalPcbQty) > 0) return Number(jc.totalPcbQty);
    if (jc.custPnlQty && Number(jc.custPnlQty) > 0) return Number(jc.custPnlQty);
    if (jc.prodPnlQty && Number(jc.prodPnlQty) > 0) return Number(jc.prodPnlQty) * 4;
    if (jc.totalQty && Number(jc.totalQty) > 0) return Number(jc.totalQty);
    return 0;
  }

  private scaleQtyToSqm(jc: any, qty: number): number {
    const q = Number(qty || 0);
    if (q <= 0 || !jc) return 0;
    const area = this.getCanonicalAreaSqm(jc);
    const totalPcb = this.getCanonicalPcbQty(jc);
    if (area <= 0 || totalPcb <= 0) return 0;
    return Number(((q / totalPcb) * area).toFixed(3));
  }

  private normalizeStageSlug(name?: string | null): string {
    return String(name || '')
      .toLowerCase()
      .replace(/^\d+[\.\s\-]+/, '')
      .replace(/[^a-z0-9]/g, '')
      .trim();
  }

  private filterAndOrderStagesForCategory<T extends { name: string }>(
    stages: T[],
    filterCategory: 'D' | 'S' | 'M' | null,
  ): T[] {
    if (!filterCategory) return stages;
    const flowDefs = CATEGORY_FLOW_DEFINITIONS[filterCategory] || [];
    const orderMap = new Map<string, number>();
    let orderIdx = 0;
    for (const fl of flowDefs) {
      for (const s of fl.stageNames) {
        const slug = this.normalizeStageSlug(s);
        if (slug && !orderMap.has(slug)) {
          orderMap.set(slug, orderIdx++);
        }
      }
    }
    if (orderMap.size === 0) return stages;
    return stages
      .filter((st) => orderMap.has(this.normalizeStageSlug(st.name)))
      .sort(
        (a, b) =>
          (orderMap.get(this.normalizeStageSlug(a.name)) ?? 999) -
          (orderMap.get(this.normalizeStageSlug(b.name)) ?? 999),
      );
  }

  async getRejectionSummary(category?: string) {
    const filterCategory =
      category && category.toUpperCase() !== 'ALL' ? normalizeCategory(category) : null;
    // A query grouping by stage and qcReviewStatus (e.g. APPROVED_SCRAP vs APPROVED_REWORK)
    // Prisma grouping by stageId, but we might want more details, so we can fetch all and group in memory 
    // or use groupBy if suitable. Let's fetch the detailed movements with qtyRejected > 0
    const rawRejections = await this.prisma.stageMovementLog.findMany({
      where: {
        qtyRejected: { gt: 0 }
      },
      include: {
        stage: { select: { name: true, code: true } },
        subJobCard: {
          select: {
            jobCard: {
              select: {
                category: true,
                rfePartCode: true,
                totalQty: true,
                totalPcbQty: true,
                custPnlQty: true,
                prodPnlQty: true,
                custPnlAreaSqm: true,
                prodPnlAreaSqm: true,
                processFlowMaster: { select: { name: true, category: true } },
                product: { select: { code: true, name: true, specCardNo: true } }
              }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    const rejections = filterCategory
      ? rawRejections.filter(
        (r) => resolveEffectiveJobCategory(r.subJobCard?.jobCard || {}) === filterCategory,
      )
      : rawRejections;

    // We can group them by stage for the frontend
    const summaryByStage: Record<string, any> = {};

    for (const r of rejections) {
      const stageName = r.stage?.name || 'Unknown Stage';
      const stageCode =
        r.stage?.code ||
        stageName.replace(/^\d+[\.\s\-]+/, '').slice(0, 6).toUpperCase() ||
        'QC';
      if (!summaryByStage[stageName]) {
        summaryByStage[stageName] = {
          stageCode,
          stageName,
          totalRejected: 0,
          qtyRejected: 0,
          totalRejectedSqm: 0,
          qtyRejectedSqm: 0,
          totalScrapped: 0,
          totalScrappedSqm: 0,
          totalReworked: 0,
          totalReworkedSqm: 0,
          pendingReview: 0,
          pendingReviewSqm: 0,
          reasons: {}
        };
      }

      const summary = summaryByStage[stageName];
      const rejSqm = this.scaleQtyToSqm(r.subJobCard?.jobCard, r.qtyRejected);
      summary.totalRejected += r.qtyRejected;
      summary.qtyRejected += r.qtyRejected;
      summary.totalRejectedSqm = Number((summary.totalRejectedSqm + rejSqm).toFixed(3));
      summary.qtyRejectedSqm = summary.totalRejectedSqm;

      if (r.qcReviewStatus === 'APPROVED_SCRAP') {
        summary.totalScrapped += r.qtyRejected;
        summary.totalScrappedSqm = Number((summary.totalScrappedSqm + rejSqm).toFixed(3));
      } else if (r.qcReviewStatus === 'APPROVED_REWORK') {
        summary.totalReworked += r.qtyRejected;
        summary.totalReworkedSqm = Number((summary.totalReworkedSqm + rejSqm).toFixed(3));
      } else {
        summary.pendingReview += r.qtyRejected;
        summary.pendingReviewSqm = Number((summary.pendingReviewSqm + rejSqm).toFixed(3));
      }

      if (r.rejectionReason) {
        summary.reasons[r.rejectionReason] = (summary.reasons[r.rejectionReason] || 0) + r.qtyRejected;
      }
    }

    return Object.values(summaryByStage).map((s: any) => {
      const reasonEntries = Object.entries(s.reasons || {}) as Array<[string, number]>;
      const topReasonText = reasonEntries
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${k} (${v})`)
        .join(', ');
      return {
        ...s,
        reason: topReasonText || 'Standard Scrap',
      };
    });
  }

  async getReworkStatus(category?: string) {
    const filterCategory =
      category && category.toUpperCase() !== 'ALL' ? normalizeCategory(category) : null;
    // Rework sub job cards have isRework = true
    const records = await this.prisma.subJobCard.findMany({
      where: {
        isRework: true
      },
      include: {
        currentStage: { select: { name: true, code: true } },
        jobCard: {
          include: {
            processFlowMaster: { select: { name: true, category: true } },
            product: { select: { code: true, name: true, specCardNo: true } },
            customerPO: { include: { customer: { select: { companyName: true } } } }
          }
        },
        parentSubJobCard: { select: { subJobCardNo: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    const filtered = !filterCategory
      ? records
      : records.filter(
          (r) => resolveEffectiveJobCategory(r.jobCard || {}) === filterCategory,
        );
    return filtered.map((r: any) => {
      const subPcb = Number(r.totalPcbQty ?? r.qty ?? 0);
      const areaSqm = Number(
        (r.custPnlAreaSqm || r.prodPnlAreaSqm || this.scaleQtyToSqm(r.jobCard, subPcb)).toFixed(3),
      );
      return {
        ...r,
        areaSqm,
      };
    });
  }
  async getDailyProduction(category?: string) {
    const filterCategory =
      category && category.toUpperCase() !== 'ALL' ? normalizeCategory(category) : null;
    const rawMovements = await this.prisma.stageMovementLog.findMany({
      include: {
        stage: { select: { name: true, code: true } },
        subJobCard: {
          select: {
            jobCard: {
              select: {
                category: true,
                rfePartCode: true,
                totalQty: true,
                totalPcbQty: true,
                custPnlQty: true,
                prodPnlQty: true,
                custPnlAreaSqm: true,
                prodPnlAreaSqm: true,
                processFlowMaster: { select: { name: true, category: true } },
                product: { select: { specCardNo: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' }
    });
    const movements = filterCategory
      ? rawMovements.filter(
        (m) => resolveEffectiveJobCategory(m.subJobCard?.jobCard || {}) === filterCategory,
      )
      : rawMovements;

    const dailyByStage: Record<string, any> = {};

    for (const m of movements) {
      if (m.remarkType === 'INITIAL_LAUNCH' || m.remarkType === 'JOB_CREATED') continue;
      const dateKey = m.createdAt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const stageName = m.stage?.name || 'Unknown';
      const key = `${dateKey}_${stageName}`;

      if (!dailyByStage[key]) {
        dailyByStage[key] = {
          date: dateKey,
          stageName,
          qtyReceived: 0,
          qtyProcessed: 0,
          qtyForwarded: 0,
          qtyRejected: 0,
          sqmReceived: 0,
          sqmProcessed: 0,
          sqmForwarded: 0,
          sqmRejected: 0,
        };
      }

      const jc = m.subJobCard?.jobCard;
      dailyByStage[key].qtyReceived += m.qtyReceived;
      dailyByStage[key].qtyProcessed += m.qtyProcessed;
      dailyByStage[key].qtyForwarded += m.qtyForwarded;
      dailyByStage[key].qtyRejected += m.qtyRejected;
      dailyByStage[key].sqmReceived = Number((dailyByStage[key].sqmReceived + this.scaleQtyToSqm(jc, m.qtyReceived)).toFixed(3));
      dailyByStage[key].sqmProcessed = Number((dailyByStage[key].sqmProcessed + this.scaleQtyToSqm(jc, m.qtyProcessed)).toFixed(3));
      dailyByStage[key].sqmForwarded = Number((dailyByStage[key].sqmForwarded + this.scaleQtyToSqm(jc, m.qtyForwarded)).toFixed(3));
      dailyByStage[key].sqmRejected = Number((dailyByStage[key].sqmRejected + this.scaleQtyToSqm(jc, m.qtyRejected)).toFixed(3));
    }

    return Object.values(dailyByStage).sort((a: any, b: any) => b.date.localeCompare(a.date));
  }

  async getWip(category?: string) {
    const filterCategory =
      category && category.toUpperCase() !== 'ALL' ? normalizeCategory(category) : null;

    const activeSubCards = await this.prisma.subJobCard.findMany({
      where: {
        status: { in: ['PENDING_LAUNCH', 'IN_STAGE', 'ON_HOLD'] }
      },
      include: {
        currentStage: { select: { name: true, code: true, defaultOrder: true } },
        jobCard: {
          select: {
            jobCardNo: true,
            category: true,
            rfePartCode: true,
            totalQty: true,
            totalPcbQty: true,
            custPnlQty: true,
            prodPnlQty: true,
            custPnlAreaSqm: true,
            prodPnlAreaSqm: true,
            processFlowMaster: { select: { name: true, category: true } },
            product: { select: { name: true, specCardNo: true } },
          },
        },
      },
    });

    const wipByStage: Record<string, any> = {};

    for (const card of activeSubCards) {
      const cardCat = resolveEffectiveJobCategory(card.jobCard || {});
      if (filterCategory && cardCat !== filterCategory) continue;

      const stageName = card.currentStage?.name || 'Pending Launch';
      const stageCode =
        card.currentStage?.code ||
        stageName.replace(/^\d+[\.\s\-]+/, '').slice(0, 6).toUpperCase() ||
        'STG';
      const qtyVal = Number(card.totalPcbQty || card.qty || 0);
      const areaVal = Number(
        card.custPnlAreaSqm || card.prodPnlAreaSqm || this.scaleQtyToSqm(card.jobCard, qtyVal) || 0,
      );

      if (!wipByStage[stageName]) {
        wipByStage[stageName] = {
          stageCode,
          stageName,
          defaultOrder: card.currentStage?.defaultOrder ?? 999,
          totalLots: 0,
          subJobCardsCount: 0,
          totalQty: 0,
          wipQty: 0,
          areaSqm: 0,
          categoryCounts: { D: 0, S: 0, M: 0 },
          lots: [],
        };
      }
      wipByStage[stageName].totalLots += 1;
      wipByStage[stageName].subJobCardsCount += 1;
      wipByStage[stageName].totalQty += qtyVal;
      wipByStage[stageName].wipQty += qtyVal;
      wipByStage[stageName].areaSqm = Number((wipByStage[stageName].areaSqm + areaVal).toFixed(2));
      wipByStage[stageName].categoryCounts[cardCat] =
        (wipByStage[stageName].categoryCounts[cardCat] || 0) + 1;
      wipByStage[stageName].lots.push({
        subJobCardNo: card.subJobCardNo,
        jobCardNo: card.jobCard?.jobCardNo || card.subJobCardNo,
        category: cardCat,
        productName: card.jobCard?.product?.name,
        qty: qtyVal,
        areaSqm: Number(areaVal.toFixed(2)),
      });
    }

    return Object.values(wipByStage).sort(
      (a: any, b: any) => (a.defaultOrder ?? 999) - (b.defaultOrder ?? 999),
    );
  }

  async getJobCards(category?: string) {
    const filterCategory =
      category && category.toUpperCase() !== 'ALL' ? normalizeCategory(category) : null;
    const cards = await this.prisma.jobCard.findMany({
      include: {
        product: { select: { code: true, name: true, specCardNo: true } },
        processFlowMaster: { select: { name: true, category: true } },
        customerPO: { select: { poNo: true, customer: { select: { companyName: true } } } },
        subJobCards: { select: { id: true, qtyRejected: true } },
      },
      orderBy: { createdAt: 'desc' }
    });
    const rejLogs = await this.prisma.stageMovementLog.findMany({
      where: { qtyRejected: { gt: 0 } },
      select: { qtyRejected: true, subJobCard: { select: { jobCardId: true } } },
    }).catch(() => []);
    const rejByJcId = new Map<string, number>();
    for (const rl of rejLogs) {
      const jId = rl.subJobCard?.jobCardId;
      if (!jId) continue;
      rejByJcId.set(jId, (rejByJcId.get(jId) || 0) + (rl.qtyRejected || 0));
    }
    const enriched = cards.map((jc) => {
      const rejectedPcbQty = rejByJcId.get(jc.id) || 0;
      const areaSqm = Number(this.getCanonicalAreaSqm(jc).toFixed(2));
      const rejectedSqm = Number(this.scaleQtyToSqm(jc, rejectedPcbQty).toFixed(3));
      return {
        ...jc,
        areaSqm,
        rejectedPcbQty,
        rejectedSqm,
        category: resolveEffectiveJobCategory(jc),
      };
    });
    if (!filterCategory) return enriched;
    return enriched.filter((jc) => jc.category === filterCategory);
  }

  async getDispatch(category?: string) {
    const filterCategory =
      category && category.toUpperCase() !== 'ALL' ? normalizeCategory(category) : null;
    const dispatches = await this.prisma.dispatch.findMany({
      include: {
        jobCard: {
          select: {
            jobCardNo: true,
            category: true,
            rfePartCode: true,
            totalQty: true,
            totalPcbQty: true,
            custPnlQty: true,
            prodPnlQty: true,
            custPnlAreaSqm: true,
            prodPnlAreaSqm: true,
            processFlowMaster: { select: { name: true, category: true } },
            product: { select: { name: true, specCardNo: true } },
            customerPO: { select: { customer: { select: { companyName: true } } } },
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
    const enriched = dispatches.map((d) => ({
      ...d,
      dispatchedSqm: Number(this.scaleQtyToSqm(d.jobCard, d.dispatchedQty).toFixed(2)),
      category: d.jobCard ? resolveEffectiveJobCategory(d.jobCard) : (normalizeCategory(d.category) || 'D'),
    }));
    if (!filterCategory) return enriched;
    return enriched.filter((d) => d.category === filterCategory);
  }

  async getOrders(category?: string) {
    const filterCategory =
      category && category.toUpperCase() !== 'ALL' ? normalizeCategory(category) : null;
    const orders = await this.prisma.customerPO.findMany({
      include: {
        customer: { select: { companyName: true } },
        product: {
          select: {
            code: true,
            name: true,
            specCardNo: true,
            processFlow: { select: { name: true, category: true } },
          },
        },
        jobCards: {
          select: {
            totalQty: true,
            totalPcbQty: true,
            custPnlQty: true,
            prodPnlQty: true,
            custPnlAreaSqm: true,
            prodPnlAreaSqm: true,
            status: true,
            category: true,
            rfePartCode: true,
          },
        },
      },
      orderBy: { poDate: 'desc' }
    });
    const enrichedOrders = orders.map((po) => {
      const doneStatuses = new Set(['COMPLETED', 'READY_FOR_DISPATCH', 'DISPATCHED', 'DELIVERED']);
      const wipStatuses = new Set(['LAUNCHED', 'IN_PROGRESS', 'ON_HOLD']);
      let orderAreaSqm = 0;
      let completedPcbQty = 0;
      let completedSqm = 0;
      let wipPcbQty = 0;
      let wipSqm = 0;
      let pendingPcbQty = 0;
      let pendingSqm = 0;
      for (const jc of po.jobCards || []) {
        const pcb = this.getCanonicalPcbQty(jc);
        const sqm = this.getCanonicalAreaSqm(jc);
        const st = String(jc.status || '').toUpperCase();
        orderAreaSqm += sqm;
        if (doneStatuses.has(st)) {
          completedPcbQty += pcb;
          completedSqm += sqm;
        } else if (wipStatuses.has(st)) {
          wipPcbQty += pcb;
          wipSqm += sqm;
        } else {
          pendingPcbQty += pcb;
          pendingSqm += sqm;
        }
      }
      return {
        ...po,
        orderAreaSqm: Number(orderAreaSqm.toFixed(2)),
        completedPcbQty,
        completedSqm: Number(completedSqm.toFixed(2)),
        wipPcbQty,
        wipSqm: Number(wipSqm.toFixed(2)),
        pendingPcbQty,
        pendingSqm: Number(pendingSqm.toFixed(2)),
      };
    });
    if (!filterCategory) return enrichedOrders;
    return enrichedOrders.filter((po) => {
      if (po.jobCards && po.jobCards.length > 0) {
        return po.jobCards.some(
          (jc) =>
            resolveEffectiveJobCategory({
              category: jc.category,
              rfePartCode: jc.rfePartCode,
              product: po.product,
              processFlowMaster: po.product?.processFlow,
            }) === filterCategory,
        );
      }
      const fromProduct =
        detectCategoryFromPartCode(po.product?.specCardNo) ||
        normalizeCategory(po.product?.processFlow?.category);
      return fromProduct === filterCategory;
    });
  }

  async getTraceability(jobCardNo: string, category?: string) {
    const filterCategory =
      category && category.toUpperCase() !== 'ALL' ? normalizeCategory(category) : null;

    // Look up exact Job Card number first (real jobCardNos contain hyphens like 26-27-7151-80)
    const jobCard = await this.prisma.jobCard.findUnique({
      where: { jobCardNo },
      include: {
        processFlowMaster: { select: { name: true, category: true } },
        product: { select: { name: true, specCardNo: true } },
        subJobCards: {
          include: {
            currentStage: { select: { name: true } },
            movements: {
              include: { stage: { select: { name: true } }, createdBy: { select: { name: true } } },
              orderBy: { createdAt: 'asc' }
            }
          },
          orderBy: { createdAt: 'asc' }
        }
      }
    });

    if (jobCard) {
      if (filterCategory && resolveEffectiveJobCategory(jobCard) !== filterCategory) {
        return { type: 'JOB_CARD', data: null };
      }
      return { type: 'JOB_CARD', data: jobCard };
    }

    // Fall back to exact Sub-Job Card lookup (e.g., split lots like 26-27-7151-80-A)
    const subCard = await this.prisma.subJobCard.findUnique({
      where: { subJobCardNo: jobCardNo },
      include: {
        jobCard: {
          select: {
            jobCardNo: true,
            category: true,
            rfePartCode: true,
            totalQty: true,
            totalPcbQty: true,
            custPnlQty: true,
            prodPnlQty: true,
            custPnlAreaSqm: true,
            prodPnlAreaSqm: true,
            processFlowMaster: { select: { name: true, category: true } },
            product: { select: { name: true, specCardNo: true } },
          },
        },
        currentStage: { select: { name: true } },
        movements: {
          include: { stage: { select: { name: true } }, createdBy: { select: { name: true } } },
          orderBy: { createdAt: 'asc' }
        },
        parentSubJobCard: { select: { subJobCardNo: true } },
        childSubJobCards: { select: { subJobCardNo: true } }
      }
    });

    if (subCard && filterCategory && resolveEffectiveJobCategory(subCard.jobCard || {}) !== filterCategory) {
      return { type: 'SUB_JOB_CARD', data: null };
    }
    return { type: 'SUB_JOB_CARD', data: subCard };
  }

  async getAllTraceability(query?: { search?: string; type?: string; limit?: number; category?: string }) {
    const filterCategory =
      query?.category && query.category.toUpperCase() !== 'ALL' ? normalizeCategory(query.category) : null;
    const andConditions: any[] = [];
    if (query?.search && query.search.trim()) {
      const s = query.search.trim();
      andConditions.push({
        OR: [
          { subJobCard: { subJobCardNo: { contains: s, mode: 'insensitive' } } },
          { subJobCard: { jobCard: { jobCardNo: { contains: s, mode: 'insensitive' } } } },
          { stage: { name: { contains: s, mode: 'insensitive' } } },
          { remarks: { contains: s, mode: 'insensitive' } },
          { rejectionReason: { contains: s, mode: 'insensitive' } },
        ],
      });
    }
    if (query?.type === 'REJECTION') {
      andConditions.push({
        OR: [
          { qtyRejected: { gt: 0 } },
          { remarkType: { contains: 'REJECT' } },
        ],
      });
    } else if (query?.type === 'PARTIAL') {
      andConditions.push({
        OR: [
          { remarkType: 'INCOMPLETE_MOVEMENT' },
          { qtyHold: { gt: 0 } },
        ],
      });
    }
    if (filterCategory) {
      andConditions.push({
        subJobCard: {
          jobCard: {
            OR: [
              { category: filterCategory },
              { rfePartCode: { startsWith: filterCategory, mode: 'insensitive' as const } },
              { processFlowMaster: { category: filterCategory } },
            ],
          },
        },
      });
    }
    const where: any = andConditions.length > 0 ? { AND: andConditions } : {};

    const parsedLimit = Number(query?.limit);
    const limitNum = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(Math.floor(parsedLimit), 1000) : 200;
    const rawLogs = await this.prisma.stageMovementLog.findMany({
      where,
      include: {
        stage: true,
        createdBy: { select: { id: true, name: true, role: { select: { name: true } } } },
        subJobCard: {
          include: {
            jobCard: {
              select: {
                id: true,
                jobCardNo: true,
                category: true,
                rfePartCode: true,
                processFlowMaster: { select: { name: true, category: true } },
                product: { select: { name: true, code: true, specCardNo: true } },
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: filterCategory ? Math.max(limitNum * 3, 250) : limitNum,
    });

    const filteredLogs = filterCategory
      ? rawLogs.filter(
        (l) => resolveEffectiveJobCategory(l.subJobCard?.jobCard || {}) === filterCategory,
      )
      : rawLogs;

    return filteredLogs.slice(0, limitNum).map((l) => {
      const isRej = (l.qtyRejected || 0) > 0 || String(l.remarkType || '').includes('REJECT');
      const isPart = l.remarkType === 'INCOMPLETE_MOVEMENT' || ((l.qtyForwarded || 0) < (l.qtyReceived || 0) && (l.qtyReceived || 0) > 0);
      const remainingHold = Math.max(0, (l.qtyReceived || 0) - (l.qtyForwarded || 0) - (l.qtyRejected || 0));

      return {
        id: l.id,
        category: resolveEffectiveJobCategory(l.subJobCard?.jobCard || {}),
        jobCardNo: l.subJobCard?.jobCard?.jobCardNo || l.subJobCard?.subJobCardNo || '—',
        subJobCardNo: l.subJobCard?.subJobCardNo || '—',
        stageName: l.stage?.name || 'Stage',
        operatorId: l.createdBy?.name || 'Shop Floor Operator',
        operatorRole: l.createdBy?.role?.name || 'Operator',
        qtyReceived: l.qtyReceived || 0,
        qtyForwarded: l.qtyForwarded || 0,
        qtyHold: l.qtyHold || remainingHold || 0,
        qtyRejected: l.qtyRejected || 0,
        rejectionReason: l.rejectionReason,
        remarks: l.remarks,
        remarkType: l.remarkType,
        processedAt: l.createdAt,
        status: isRej ? 'DEFECT' : isPart ? 'PARTIAL' : 'FORWARDED',
      };
    });
  }

  async exportData(type: string, category?: string) {
    let data: any[] = [];
    if (type === 'orders') {
      data = (await this.getOrders(category)).map((o: any) => ({
        poNo: o.poNo,
        customer: o.customer?.companyName || '',
        product: o.product?.name || '',
        orderQtyPcb: o.orderQty ?? 0,
        orderAreaSqm: Number(o.orderAreaSqm ?? 0).toFixed(2),
        wipPcbQty: o.wipPcbQty ?? 0,
        wipSqm: Number(o.wipSqm ?? 0).toFixed(2),
        pendingPcbQty: o.pendingPcbQty ?? 0,
        pendingSqm: Number(o.pendingSqm ?? 0).toFixed(2),
        completedPcbQty: o.completedPcbQty ?? 0,
        completedSqm: Number(o.completedSqm ?? 0).toFixed(2),
        poDate: o.poDate instanceof Date ? o.poDate.toISOString().split('T')[0] : o.poDate || '',
        expectedDeliveryDate:
          o.expectedDeliveryDate instanceof Date
            ? o.expectedDeliveryDate.toISOString().split('T')[0]
            : o.expectedDeliveryDate || '',
        status: o.status || '',
      }));
    } else if (type === 'job-cards') {
      data = (await this.getJobCards(category)).map((j: any) => ({
        jobCardNo: j.jobCardNo,
        category: j.category || '',
        poNo: j.customerPO?.poNo || '',
        customer: j.customerPO?.customer?.companyName || '',
        product: j.product?.name || '',
        totalPcbQty: j.totalPcbQty ?? j.totalQty ?? 0,
        areaSqm: Number(j.areaSqm ?? this.getCanonicalAreaSqm(j)).toFixed(2),
        rejectedPcbQty: j.rejectedPcbQty ?? 0,
        rejectedSqm: Number(j.rejectedSqm ?? 0).toFixed(3),
        status: j.status || '',
        subLotsCount: Array.isArray(j.subJobCards) ? j.subJobCards.length : 0,
      }));
    } else if (type === 'dispatch') {
      data = (await this.getDispatch(category)).map((d: any) => ({
        dispatchNo: d.dispatchNo || '',
        category: d.category || '',
        jobCardNo: d.jobCard?.jobCardNo || '',
        customer: d.jobCard?.customerPO?.customer?.companyName || '',
        product: d.jobCard?.product?.name || '',
        dispatchedQtyPcb: d.dispatchedQty ?? 0,
        dispatchedSqm: Number(d.dispatchedSqm ?? 0).toFixed(2),
        deliveryStatus: d.deliveryStatus || '',
        createdAt: d.createdAt instanceof Date ? d.createdAt.toISOString() : d.createdAt || '',
      }));
    } else {
      throw new BadRequestException(`Invalid export type "${type}". Allowed: orders, job-cards, dispatch.`);
    }

    if (data.length === 0) return 'No Data';

    const csvCell = (val: unknown) => {
      if (val === null || val === undefined) return '""';
      const raw = val instanceof Date ? val.toISOString() : typeof val === 'object' ? JSON.stringify(val) : String(val);
      const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const keys = Object.keys(data[0] || {});
    const headers = keys.map(csvCell).join(',');
    const rows = data.map((obj) => keys.map((k) => csvCell(obj[k])).join(',')).join('\n');
    return `${headers}\n${rows}`;
  }

  async getDashboardSummary(category?: string) {
    const filterCategory =
      category && category.toUpperCase() !== 'ALL' ? normalizeCategory(category) : null;
    // 1. Total Active Sub-Job Cards & WIP Qty
    const rawActiveSubCards = await this.prisma.subJobCard.findMany({
      where: { status: { in: ['PENDING_LAUNCH', 'IN_STAGE', 'ON_HOLD'] } },
      include: {
        currentStage: { select: { name: true, code: true } },
        jobCard: {
          select: {
            category: true,
            rfePartCode: true,
            totalQty: true,
            totalPcbQty: true,
            custPnlQty: true,
            prodPnlQty: true,
            custPnlAreaSqm: true,
            prodPnlAreaSqm: true,
            processFlowMaster: { select: { name: true, category: true } },
            product: { select: { specCardNo: true } },
          },
        },
      }
    });
    const activeSubCards = filterCategory
      ? rawActiveSubCards.filter((c) => resolveEffectiveJobCategory(c.jobCard || {}) === filterCategory)
      : rawActiveSubCards;

    const totalWipQty = activeSubCards.reduce((acc, card) => acc + Number(card.totalPcbQty || card.qty || 0), 0);
    const totalWipSqm = Number(
      activeSubCards
        .reduce((acc, card) => acc + Number(card.custPnlAreaSqm || card.prodPnlAreaSqm || this.scaleQtyToSqm(card.jobCard, card.totalPcbQty || card.qty || 0)), 0)
        .toFixed(2),
    );

    // 2. Active Job Cards Count & Today's launched count
    const rawActiveJobCards = await this.prisma.jobCard.findMany({
      where: { status: { in: ['LAUNCHED', 'IN_PROGRESS', 'ON_HOLD'] } },
      include: {
        processFlowMaster: { select: { name: true, category: true } },
        product: { select: { code: true, name: true, layers: true, specCardNo: true } },
        customerPO: { include: { customer: { select: { companyName: true } } } },
        subJobCards: { include: { currentStage: { select: { name: true } } } }
      },
      orderBy: { createdAt: 'desc' }
    });
    const activeJobCards = filterCategory
      ? rawActiveJobCards.filter((jc) => resolveEffectiveJobCategory(jc) === filterCategory)
      : rawActiveJobCards;

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    let launchedToday = 0;
    if (filterCategory) {
      const todayCards = await this.prisma.jobCard.findMany({
        where: { createdAt: { gte: startOfToday } },
        select: {
          category: true,
          rfePartCode: true,
          processFlowMaster: { select: { name: true, category: true } },
          product: { select: { specCardNo: true } },
        },
      });
      launchedToday = todayCards.filter(
        (jc) => resolveEffectiveJobCategory(jc) === filterCategory,
      ).length;
    } else {
      launchedToday = await this.prisma.jobCard.count({
        where: { createdAt: { gte: startOfToday } }
      });
    }

    // 3. Movement logs for rejection & quality stats
    const rawMovementLogs = await this.prisma.stageMovementLog.findMany({
      include: {
        stage: { select: { name: true } },
        subJobCard: {
          include: {
            jobCard: {
              select: {
                jobCardNo: true,
                category: true,
                rfePartCode: true,
                totalQty: true,
                totalPcbQty: true,
                custPnlQty: true,
                prodPnlQty: true,
                custPnlAreaSqm: true,
                prodPnlAreaSqm: true,
                processFlowMaster: { select: { name: true, category: true } },
                product: { select: { name: true, specCardNo: true } },
              },
            },
          },
        },
      },
    });
    const movementLogs = filterCategory
      ? rawMovementLogs.filter(
        (l) => resolveEffectiveJobCategory(l.subJobCard?.jobCard || {}) === filterCategory,
      )
      : rawMovementLogs;

    let totalProcessed = 0;
    let totalProcessedSqm = 0;
    let totalRejected = 0;
    let totalRejectedSqm = 0;
    const stageRejections: Record<string, number> = {};
    const rejectionByJobCard: Record<string, { jobCardNo: string; productName: string; rejectedQty: number; rejectedSqm: number }> = {};

    movementLogs.forEach(log => {
      const jc = log.subJobCard?.jobCard;
      totalProcessed += log.qtyProcessed;
      totalProcessedSqm += this.scaleQtyToSqm(jc, log.qtyProcessed);
      totalRejected += log.qtyRejected;
      const rejSqm = this.scaleQtyToSqm(jc, log.qtyRejected);
      totalRejectedSqm += rejSqm;
      if (log.qtyRejected > 0 && log.stage?.name) {
        stageRejections[log.stage.name] = (stageRejections[log.stage.name] || 0) + log.qtyRejected;
      }
      if (log.qtyRejected > 0 && jc) {
        const jcNo = jc.jobCardNo;
        const pName = jc.product?.name || '';
        if (!rejectionByJobCard[jcNo]) {
          rejectionByJobCard[jcNo] = { jobCardNo: jcNo, productName: pName, rejectedQty: 0, rejectedSqm: 0 };
        }
        rejectionByJobCard[jcNo].rejectedQty += log.qtyRejected;
        rejectionByJobCard[jcNo].rejectedSqm = Number((rejectionByJobCard[jcNo].rejectedSqm + rejSqm).toFixed(3));
      }
    });

    const rejectionRate = totalProcessed > 0 ? ((totalRejected / totalProcessed) * 100).toFixed(2) : '0.00';

    const qualityData = Object.keys(stageRejections).map(stageName => ({
      name: stageName,
      Rejections: stageRejections[stageName]
    }));

    const top5RejectionCards = Object.values(rejectionByJobCard)
      .sort((a, b) => b.rejectedQty - a.rejectedQty)
      .slice(0, 5);

    // Overdue Tracking
    const now = new Date();
    const overdueCards = activeJobCards.filter(jc => jc.targetDate && new Date(jc.targetDate) < now);
    const overdueCount = overdueCards.length;
    const overduePcbQty = overdueCards.reduce((acc, jc) => acc + (jc.totalQty || 0), 0);

    // 4. Stage Load Summary (scoped to active category flow stages when filtered)
    const rawStages = await this.prisma.processStage.findMany({
      orderBy: { defaultOrder: 'asc' }
    });
    const stages = this.filterAndOrderStagesForCategory(rawStages, filterCategory);

    const stageLoadSummary = stages.map(stage => {
      const stageCards = activeSubCards.filter(c => c.currentStageId === stage.id);
      const volume = stageCards.reduce((acc, c) => acc + Number(c.totalPcbQty || c.qty || 0), 0);
      const volumeSqm = Number(
        stageCards
          .reduce((acc, c) => acc + Number(c.custPnlAreaSqm || c.prodPnlAreaSqm || this.scaleQtyToSqm(c.jobCard, c.totalPcbQty || c.qty || 0)), 0)
          .toFixed(2),
      );
      const capacityPercent = Math.min(100, Math.round((volume / 5000) * 100));
      let status = 'Optimal';
      if (capacityPercent > 85) status = 'High Load';
      else if (capacityPercent < 35) status = 'Low Load';

      return {
        stageName: stage.name,
        activeJobs: stageCards.length,
        volume,
        volumeSqm,
        capacity: `${capacityPercent}%`,
        status
      };
    });

    const top3WipStages = [...stageLoadSummary]
      .sort((a, b) => b.volume - a.volume)
      .slice(0, 3);

    // 5. Formatted Live Job Cards for Frontend
    const formattedJobs = activeJobCards.map(jc => {
      const currentStageName = jc.subJobCards[0]?.currentStage?.name || 'Launch';
      return {
        id: jc.jobCardNo,
        priority: 'Normal',
        priorityDisplay: 'Normal',
        title: `${jc.product?.name || 'PCB'} (${jc.product?.layers || 2}-Layer) - ${jc.totalQty} PCS`,
        stage: currentStageName,
        activeIndex: 2,
        customer: jc.customerPO?.customer?.companyName || 'RF Customer',
        productClass: `${jc.product?.layers || 2}-Layer PCB`
      };
    });

    // 6. Upcoming Dispatches (filter at DB level first so heavy D dispatches don't crowd out S/M)
    const rawUpcomingDispatches = await this.prisma.dispatch.findMany({
      ...(filterCategory
        ? {
            where: {
              OR: [
                { category: filterCategory },
                { jobCard: { category: filterCategory } },
                { jobCard: { rfePartCode: { startsWith: filterCategory, mode: 'insensitive' as const } } },
                { jobCard: { processFlowMaster: { category: filterCategory } } },
              ],
            },
          }
        : {}),
      take: filterCategory ? 25 : 5,
      orderBy: { createdAt: 'desc' },
      include: {
        jobCard: {
          select: {
            jobCardNo: true,
            category: true,
            rfePartCode: true,
            processFlowMaster: { select: { name: true, category: true } },
            product: { select: { name: true, specCardNo: true } },
            customerPO: { select: { customer: { select: { companyName: true } } } },
          }
        }
      }
    });
    const upcomingDispatches = (filterCategory
      ? rawUpcomingDispatches.filter(
        (d) =>
          (d.jobCard ? resolveEffectiveJobCategory(d.jobCard) : (normalizeCategory(d.category) || 'D')) ===
          filterCategory,
      )
      : rawUpcomingDispatches
    ).slice(0, 5);

    // Real On-Time Delivery % from completed/dispatched cards with targetDate
    const rawCompletedForOtd = await this.prisma.jobCard.findMany({
      where: {
        status: { in: ['COMPLETED', 'READY_FOR_DISPATCH', 'DISPATCHED', 'DELIVERED'] },
        targetDate: { not: null },
      },
      select: {
        targetDate: true,
        completedAt: true,
        updatedAt: true,
        category: true,
        rfePartCode: true,
        processFlowMaster: { select: { name: true, category: true } },
        product: { select: { specCardNo: true } },
        dispatches: { select: { createdAt: true }, orderBy: { createdAt: 'desc' }, take: 1 },
      },
    }).catch(() => []);
    const completedForOtd = filterCategory
      ? rawCompletedForOtd.filter((jc) => resolveEffectiveJobCategory(jc) === filterCategory)
      : rawCompletedForOtd;
    let onTimeCount = 0;
    for (const jc of completedForOtd) {
      if (!jc.targetDate) continue;
      const doneAt = jc.dispatches?.[0]?.createdAt || jc.completedAt || jc.updatedAt;
      const targetEnd = new Date(jc.targetDate);
      targetEnd.setUTCHours(23, 59, 59, 999);
      if (doneAt && new Date(doneAt).getTime() <= targetEnd.getTime()) {
        onTimeCount++;
      }
    }
    const onTimeDeliveryPercent =
      completedForOtd.length > 0
        ? `${((onTimeCount / completedForOtd.length) * 100).toFixed(1)}%`
        : '—';

    return {
      totalWipQty,
      totalWipSqm,
      totalProductionQty: totalProcessed,
      totalProductionSqm: Number(totalProcessedSqm.toFixed(2)),
      totalRejectedQty: totalRejected,
      totalRejectedSqm: Number(totalRejectedSqm.toFixed(2)),
      activeJobCardsCount: activeJobCards.length,
      launchedTodayCount: launchedToday,
      rejectionRatePercent: rejectionRate,
      onTimeDeliveryPercent,
      stageLoadSummary: stageLoadSummary.length > 0 ? stageLoadSummary : null,
      top3WipStages,
      top5RejectionCards,
      overdueCount,
      overduePcbQty,
      liveJobCards: formattedJobs,
      qualityData: qualityData.length > 0 ? qualityData : null,
      upcomingDispatches
    };
  }

  async getDailyMovementWipReport(dateStr?: string, overdelayedDaysParam = 3, category?: string) {
    const filterCategory =
      category && category.toUpperCase() !== 'ALL' ? normalizeCategory(category) : null;
    // Use IST (+05:30) day boundaries so overnight shop-floor entries match the right Indian date even on UTC servers
    const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
    const rawNow = new Date();
    const istNow = new Date(rawNow.getTime() + IST_OFFSET_MS);
    const defaultDateStr = `${istNow.getUTCFullYear()}-${String(istNow.getUTCMonth() + 1).padStart(2, '0')}-${String(istNow.getUTCDate()).padStart(2, '0')}`;
    const validDateStr = dateStr && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim()) ? dateStr.trim() : defaultDateStr;
    const [y, m, d] = validDateStr.split('-').map(Number);
    const startOfDay = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0) - IST_OFFSET_MS);
    const endOfDay = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999) - IST_OFFSET_MS);

    const today = new Date(
      Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), 0, 0, 0, 0) - IST_OFFSET_MS,
    );

    const overdelayedThreshold = new Date(today);
    const overdelayDays = Number(overdelayedDaysParam) || 3;
    overdelayedThreshold.setDate(overdelayedThreshold.getDate() - overdelayDays);

    // Section 1: Stage-Wise Job Status (Group active sub_job_cards by currentStage, scoped by category flow)
    const rawStages = await this.prisma.processStage.findMany({
      orderBy: { defaultOrder: 'asc' },
    });
    const stages = this.filterAndOrderStagesForCategory(rawStages, filterCategory);

    const rawActiveLots = await this.prisma.subJobCard.findMany({
      where: {
        status: { in: ['IN_STAGE', 'PENDING_LAUNCH', 'ON_HOLD'] },
      },
      include: {
        currentStage: true,
        jobCard: {
          select: {
            jobCardNo: true,
            category: true,
            rfePartCode: true,
            totalQty: true,
            totalPcbQty: true,
            custPnlQty: true,
            prodPnlQty: true,
            custPnlAreaSqm: true,
            prodPnlAreaSqm: true,
            processFlowMaster: { select: { name: true, category: true } },
            product: { select: { specCardNo: true } },
          },
        },
      },
    });
    const activeLots = filterCategory
      ? rawActiveLots.filter((l) => resolveEffectiveJobCategory(l.jobCard || {}) === filterCategory)
      : rawActiveLots;

    const stageStatusTable = stages.map((stage) => {
      const lotsAtStage = activeLots.filter((l) => l.currentStageId === stage.id);
      const totalJobs = new Set(lotsAtStage.map((l) => l.jobCardId)).size;
      const totalPcbQty = lotsAtStage.reduce((acc, l) => acc + Number(l.totalPcbQty || l.qty || 0), 0);
      const totalPnlQty = lotsAtStage.reduce((acc, l) => acc + (l.prodPnlQty || l.qty || 0), 0);
      const totalSqm = Number(
        lotsAtStage
          .reduce(
            (acc, l) =>
              acc +
              Number(
                l.custPnlAreaSqm ||
                  l.prodPnlAreaSqm ||
                  this.scaleQtyToSqm(l.jobCard, Number(l.totalPcbQty || l.qty || 0)),
              ),
            0,
          )
          .toFixed(2),
      );
      const currentWipSqm = totalSqm;

      return {
        stageId: stage.id,
        stageName: stage.name,
        totalJobs,
        totalPcbQty,
        totalPnlQty,
        totalSqm,
        currentWipSqm,
      };
    });

    // Section 2: Delay Monitoring
    const rawActiveJobCards = await this.prisma.jobCard.findMany({
      where: {
        status: { in: ['CREATED', 'NOT_LAUNCHED', 'IN_PROGRESS', 'LAUNCHED'] },
      },
      include: {
        subJobCards: { include: { currentStage: true } },
        product: true,
        processFlowMaster: { select: { name: true, category: true } },
        customerPO: { include: { customer: true } },
      },
    });
    const activeJobCards = filterCategory
      ? rawActiveJobCards.filter((jc) => resolveEffectiveJobCategory(jc) === filterCategory)
      : rawActiveJobCards;

    const overdueJobs = activeJobCards.filter((jc) => jc.targetDate && new Date(jc.targetDate) < today);
    const overdelayedJobs = activeJobCards.filter(
      (jc) => jc.targetDate && new Date(jc.targetDate) <= overdelayedThreshold,
    );

    const jobsExceedingTargetDate = overdueJobs.map((jc) => {
      const targetDateObj = new Date(jc.targetDate!);
      const diffMs = today.getTime() - targetDateObj.getTime();
      const daysOverdue = Math.max(1, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
      const jcCatOverdue = resolveEffectiveJobCategory(jc);
      const currentStage = jc.subJobCards?.[0]?.currentStage?.name || (jcCatOverdue === 'M' ? '1. IL SHEARING' : '1. SHEARING');

      return {
        id: jc.id,
        jobCardNo: jc.jobCardNo,
        customerPartNo: jc.customerPartNo || jc.product?.code || 'N/A',
        rfePartCode: jc.rfePartCode || jc.product?.specCardNo || 'N/A',
        customerCode: jc.customerCode || jc.customerPO?.customer?.code || 'N/A',
        stage: currentStage,
        targetDate: jc.targetDate ? new Date(jc.targetDate).toISOString().split('T')[0] : 'N/A',
        daysOverdue,
        priority: jc.priority || 'NORMAL',
        totalPcbQty: this.getCanonicalPcbQty(jc),
        prodPnlQty: jc.prodPnlQty || jc.totalQty || 0,
        prodPnlAreaSqm: this.getCanonicalAreaSqm(jc),
      };
    });

    // Section 3: Quality / Loss Monitoring for selected date
    const rawDateMovements = await this.prisma.stageMovementLog.findMany({
      where: {
        createdAt: {
          gte: startOfDay,
          lte: endOfDay,
        },
      },
      include: {
        stage: true,
        subJobCard: {
          select: {
            jobCard: {
              select: {
                category: true,
                rfePartCode: true,
                totalQty: true,
                totalPcbQty: true,
                custPnlQty: true,
                prodPnlQty: true,
                custPnlAreaSqm: true,
                prodPnlAreaSqm: true,
                processFlowMaster: { select: { name: true, category: true } },
                product: { select: { specCardNo: true } },
              },
            },
          },
        },
      },
    });
    const dateMovements = filterCategory
      ? rawDateMovements.filter(
        (m) => resolveEffectiveJobCategory(m.subJobCard?.jobCard || {}) === filterCategory,
      )
      : rawDateMovements;

    let totalReworkCount = 0;
    let totalReworkQty = 0;
    let totalReworkSqm = 0;
    let totalRejectionCount = 0;
    let totalRejectionQty = 0;
    let totalRejectionSqm = 0;
    let totalProcessIssueCount = 0;
    let totalOtherCount = 0;
    let totalProductionQty = 0;
    let totalProductionSqm = 0;

    for (const m of dateMovements) {
      const jc = m.subJobCard?.jobCard;
      const text = (m.remarks || '').toLowerCase();
      const isRejection = text.includes('rejection') || (m.qtyRejected || 0) > 0;
      const isRework = text.includes('rework') || m.isRework;
      const isProcessIssue = text.includes('process issue');
      const isLaunch = m.remarkType === 'INITIAL_LAUNCH' || m.remarkType === 'JOB_CREATED';

      if (!isLaunch && (m.qtyForwarded || m.qtyProcessed || 0) > 0) {
        const fwd = m.qtyForwarded || m.qtyProcessed || 0;
        totalProductionQty += fwd;
        totalProductionSqm += this.scaleQtyToSqm(jc, fwd);
      }

      if (isRejection) {
        const rejQty = m.qtyRejected || 0;
        totalRejectionCount += 1;
        totalRejectionQty += rejQty;
        totalRejectionSqm += this.scaleQtyToSqm(jc, rejQty);
      } else if (isRework) {
        const rwQty = m.qtyForwarded || m.qtyProcessed || 1;
        totalReworkCount += 1;
        totalReworkQty += rwQty;
        totalReworkSqm += this.scaleQtyToSqm(jc, rwQty);
      } else if (isProcessIssue) {
        totalProcessIssueCount += 1;
      } else {
        totalOtherCount += 1;
      }
    }

    const rawAllSummaryCards = await this.prisma.jobCard.findMany({
      select: {
        status: true,
        category: true,
        rfePartCode: true,
        totalQty: true,
        totalPcbQty: true,
        custPnlQty: true,
        prodPnlQty: true,
        custPnlAreaSqm: true,
        prodPnlAreaSqm: true,
        processFlowMaster: { select: { name: true, category: true } },
        product: { select: { specCardNo: true } },
      },
    }).catch(() => []);
    const allSummaryCards = filterCategory
      ? rawAllSummaryCards.filter((jc) => resolveEffectiveJobCategory(jc) === filterCategory)
      : rawAllSummaryCards;
    let pendingPcb = 0;
    let pendingSqm = 0;
    let wipPcb = 0;
    let wipSqm = 0;
    let completedPcb = 0;
    let completedSqm = 0;
    for (const jc of allSummaryCards) {
      const st = String(jc.status || '').toUpperCase();
      const pcb = this.getCanonicalPcbQty(jc);
      const sqm = this.getCanonicalAreaSqm(jc);
      if (['COMPLETED', 'READY_FOR_DISPATCH', 'DISPATCHED', 'DELIVERED'].includes(st)) {
        completedPcb += pcb;
        completedSqm += sqm;
      } else if (['CREATED', 'NOT_LAUNCHED', 'UNLAUNCHED', 'PENDING_LAUNCH'].includes(st)) {
        pendingPcb += pcb;
        pendingSqm += sqm;
      } else if (st !== 'CANCELLED') {
        wipPcb += pcb;
        wipSqm += sqm;
      }
    }

    return {
      selectedDate: startOfDay.toISOString().split('T')[0],
      overdelayDaysConfigured: overdelayDays,
      summary: {
        production: { pcb: totalProductionQty, sqm: Number(totalProductionSqm.toFixed(2)) },
        rejection: { pcb: totalRejectionQty, sqm: Number(totalRejectionSqm.toFixed(2)) },
        pending: { pcb: pendingPcb, sqm: Number(pendingSqm.toFixed(2)) },
        wip: { pcb: wipPcb, sqm: Number(wipSqm.toFixed(2)) },
        completed: { pcb: completedPcb, sqm: Number(completedSqm.toFixed(2)) },
      },
      section1_stageStatusTable: stageStatusTable,
      section2_delayMonitoring: {
        overdueJobsCount: overdueJobs.length,
        overdelayedJobsCount: overdelayedJobs.length,
        jobsExceedingTargetDate,
      },
      section3_qualityLossMonitoring: {
        totalReworkCount,
        totalReworkQty,
        totalReworkSqm: Number(totalReworkSqm.toFixed(2)),
        totalRejectionCount,
        totalRejectionQty,
        totalRejectionSqm: Number(totalRejectionSqm.toFixed(2)),
        totalProcessIssueCount,
        totalOtherCount,
        totalMovementsOnDate: dateMovements.length,
      },
    };
  }

  async getLiveProductionDashboard(shiftOverride?: string, category?: string, flowOverride?: string) {
    const filterCategory =
      category && category.toUpperCase() !== 'ALL' ? normalizeCategory(category) : null;
    const rawFlowOverride = String(flowOverride || '').trim().toUpperCase();
    const hasSFlowFilter =
      filterCategory === 'S' &&
      rawFlowOverride !== '' &&
      rawFlowOverride !== 'ALL';
    const selectedSFlowDef = hasSFlowFilter ? getSFlowDefinition(rawFlowOverride) : null;
    const selectedFlowName = selectedSFlowDef ? selectedSFlowDef.name : null;

    const matchesCategoryAndFlow = (jc: any): boolean => {
      if (filterCategory && resolveEffectiveJobCategory(jc || {}) !== filterCategory) {
        return false;
      }
      if (selectedFlowName) {
        const cardFlowName = normalizeSFlowName(jc?.processFlowMaster?.name || '').toUpperCase();
        const cardEffectiveFlow = getSFlowDefinition(cardFlowName).name;
        return cardEffectiveFlow === selectedFlowName;
      }
      return true;
    };
    // Use IST (UTC+05:30) day/month boundaries so "Today" & "This Month" match Indian shop floor time even on UTC servers
    const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
    const today = new Date();
    const istNow = new Date(today.getTime() + IST_OFFSET_MS);
    const startOfToday = new Date(
      Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), 0, 0, 0, 0) - IST_OFFSET_MS,
    );
    const endOfToday = new Date(
      Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), 23, 59, 59, 999) - IST_OFFSET_MS,
    );

    const startOfMonth = new Date(
      Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), 1, 0, 0, 0, 0) - IST_OFFSET_MS,
    );

    // Current shift calculation in IST (Shift A: 06-14, Shift B: 14-22, Shift C: 22-06)
    const currentHour = istNow.getUTCHours();
    let detectedShift = 'A Shift';
    if (currentHour >= 6 && currentHour < 14) {
      detectedShift = 'A Shift';
    } else if (currentHour >= 14 && currentHour < 22) {
      detectedShift = 'B Shift';
    } else {
      detectedShift = 'C Shift';
    }
    const activeShift = shiftOverride || detectedShift;

    // 1. Fetch Process Stages from DB
    let stages = await this.prisma.processStage.findMany({
      include: { department: true },
      orderBy: { defaultOrder: 'asc' },
    }).catch(() => []);

    // 11-12 Standard PCB Process Stages fallback if DB stages are empty
    const defaultStageTemplates = [
      { name: '1. SHEARING', code: 'SHEARING', color: '#3B82F6', target: 150 },
      { name: '2. DRILLING', code: 'DRILLING', color: '#10B981', target: 150 },
      { name: '4. DML', code: 'DML', color: '#6366F1', target: 150 },
      { name: '5. PIT', code: 'PIT', color: '#F59E0B', target: 150 },
      { name: '7. EPL', code: 'EPL', color: '#EC4899', target: 150 },
      { name: '8. SES', code: 'SES', color: '#8B5CF6', target: 150 },
      { name: '9. PISM', code: 'PISM', color: '#14B8A6', target: 150 },
      { name: '11. LP', code: 'LP', color: '#F97316', target: 150 },
      { name: '12. HASL', code: 'HASL', color: '#06B6D4', target: 150 },
      { name: '14. RT', code: 'RT', color: '#84CC16', target: 150 },
      { name: '15. BBT', code: 'BBT', color: '#E11D48', target: 150 },
    ];

    // 2. Fetch ALL Active JobCards and SubJobCards from DB
    const rawAllJobCards = await this.prisma.jobCard.findMany({
      include: {
        product: true,
        processFlowMaster: { select: { name: true, category: true } },
        customerPO: { include: { customer: true } },
        subJobCards: {
          include: {
            currentStage: true,
            movements: {
              take: 1,
              orderBy: { createdAt: 'desc' },
              include: { createdBy: true, stage: true }
            }
          }
        },
        dispatches: true,
      },
      orderBy: { createdAt: 'desc' },
    }).catch(() => []);
    const allJobCards = filterCategory
      ? rawAllJobCards.filter((jc: any) => matchesCategoryAndFlow(jc))
      : rawAllJobCards;

    const rawAllSubCards = await this.prisma.subJobCard.findMany({
      include: {
        currentStage: true,
        jobCard: {
          include: {
            product: true,
            processFlowMaster: { select: { name: true, category: true } },
            customerPO: { include: { customer: true } }
          }
        },
        movements: {
          take: 1,
          orderBy: { createdAt: 'desc' },
          include: { createdBy: true, stage: true }
        }
      }
    }).catch(() => []);
    const allSubCards = filterCategory
      ? rawAllSubCards.filter((s: any) => matchesCategoryAndFlow(s.jobCard))
      : rawAllSubCards;

    // 3. Month & Today Movements
    const rawMonthMovements = await this.prisma.stageMovementLog.findMany({
      where: { createdAt: { gte: startOfMonth } },
      include: {
        stage: true,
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
    }).catch(() => []);
    const monthMovements = filterCategory
      ? rawMonthMovements.filter((m: any) => matchesCategoryAndFlow(m.subJobCard?.jobCard))
      : rawMonthMovements;

    const rawTodayMovements = await this.prisma.stageMovementLog.findMany({
      where: { createdAt: { gte: startOfToday, lte: endOfToday } },
      include: {
        stage: true,
        createdBy: { select: { id: true, name: true } },
        subJobCard: {
          include: {
            jobCard: {
              include: {
                product: { select: { id: true, name: true, code: true, specCardNo: true } },
                processFlowMaster: { select: { name: true, category: true } },
                customerPO: { include: { customer: { select: { id: true, companyName: true, code: true } } } },
              }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    }).catch(() => []);
    const todayMovements = filterCategory
      ? rawTodayMovements.filter((m: any) => matchesCategoryAndFlow(m.subJobCard?.jobCard))
      : rawTodayMovements;

    // 4. Dispatches
    const rawMonthDispatches = await this.prisma.dispatch.findMany({
      where: { createdAt: { gte: startOfMonth } },
      include: {
        jobCard: {
          include: {
            product: { select: { specCardNo: true } },
            processFlowMaster: { select: { name: true, category: true } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    }).catch(() => []);
    const monthDispatches = filterCategory
      ? rawMonthDispatches.filter((d: any) => matchesCategoryAndFlow(d.jobCard))
      : rawMonthDispatches;

    const rawTodayDispatches = await this.prisma.dispatch.findMany({
      where: { createdAt: { gte: startOfToday, lte: endOfToday } },
      include: {
        jobCard: {
          include: {
            product: { select: { specCardNo: true } },
            processFlowMaster: { select: { name: true, category: true } },
          },
        },
      },
    }).catch(() => []);
    const todayDispatches = filterCategory
      ? rawTodayDispatches.filter((d: any) => matchesCategoryAndFlow(d.jobCard))
      : rawTodayDispatches;

    // Helper: calculate canonical Area Sqm for a JobCard (prefer custPnlAreaSqm entered on Job Card over +10% prodPnlAreaSqm)
    const getJobCardAreaSqm = (jc: any): number => {
      if (jc?.custPnlAreaSqm && Number(jc.custPnlAreaSqm) > 0) return Number(jc.custPnlAreaSqm);
      if (jc?.prodPnlAreaSqm && Number(jc.prodPnlAreaSqm) > 0) return Number(jc.prodPnlAreaSqm);
      if (jc?.prodPnlQty && Number(jc.prodPnlQty) > 0) return Number((Number(jc.prodPnlQty) * 0.25).toFixed(2));
      if (jc?.custPnlQty && Number(jc.custPnlQty) > 0) return Number((Number(jc.custPnlQty) * 0.15).toFixed(2));
      if (jc?.totalQty && Number(jc.totalQty) > 0) return Number((Number(jc.totalQty) * 0.05).toFixed(2));
      return 0;
    };

    const getMasterPcbQty = (jc: any, sub?: any): number => {
      if (jc?.totalPcbQty && Number(jc.totalPcbQty) > 0) return Number(jc.totalPcbQty);
      if (jc?.custPnlQty && Number(jc.custPnlQty) > 0) return Number(jc.custPnlQty);
      if (jc?.prodPnlQty && Number(jc.prodPnlQty) > 0) return Number(jc.prodPnlQty) * 4;
      if (jc?.totalQty && Number(jc.totalQty) > 0) return Number(jc.totalQty) * 4;
      if (sub?.totalPcbQty && Number(sub.totalPcbQty) > 0) return Number(sub.totalPcbQty);
      if (sub?.qty && Number(sub.qty) > 0) return Number(sub.qty);
      return 0;
    };

    // 5. Aggregate Active WIP & Stage Allocation
    let totalPendingWipSqm = 0;
    let totalPendingWipPcb = 0;
    const activeJobsList: any[] = [];
    const heldJobsList: any[] = [];
    const stageWipMap: Record<string, { running: number; waiting: number; hold: number; todaySqm: number }> = {};

    // Initialize stage maps
    stages.forEach(s => {
      stageWipMap[s.id] = { running: 0, waiting: 0, hold: 0, todaySqm: 0 };
      stageWipMap[s.name.toUpperCase()] = { running: 0, waiting: 0, hold: 0, todaySqm: 0 };
      if (s.code) stageWipMap[s.code.toUpperCase()] = { running: 0, waiting: 0, hold: 0, todaySqm: 0 };
    });
    defaultStageTemplates.forEach(t => {
      if (!stageWipMap[t.code]) {
        stageWipMap[t.code] = { running: 0, waiting: 0, hold: 0, todaySqm: 0 };
      }
      if (!stageWipMap[t.name]) {
        stageWipMap[t.name] = { running: 0, waiting: 0, hold: 0, todaySqm: 0 };
      }
    });

    const firstStageId = stages[0]?.id || 'STAGE_1';
    const NON_WIP_JOB_STATUSES = new Set(['CANCELLED', 'DELIVERED', 'COMPLETED', 'READY_FOR_DISPATCH', 'DISPATCHED']);
    const NON_WIP_SUB_STATUSES = new Set(['COMPLETED', 'REJECTED_SCRAP']);

    // Process only active WIP JobCards (exclude completed, dispatched, delivered, cancelled)
    for (const jc of allJobCards) {
      const jcStatus = String(jc.status || '').toUpperCase();
      if (NON_WIP_JOB_STATUSES.has(jcStatus)) continue;

      const cardArea = getJobCardAreaSqm(jc);
      const masterPcb = getMasterPcbQty(jc);

      // Check if job card has sub cards
      if (jc.subJobCards && jc.subJobCards.length > 0) {
        let jcActiveSubArea = 0;
        let jcActiveSubPcb = 0;
        jc.subJobCards.forEach((sub: any) => {
          const subStatus = String(sub.status || '').toUpperCase();
          if (NON_WIP_SUB_STATUSES.has(subStatus)) return;

          const subPcb = Number(sub.totalPcbQty || sub.qty || 0);
          jcActiveSubPcb += subPcb;
          const subArea = (cardArea > 0 && masterPcb > 0 && subPcb > 0)
            ? Math.min(cardArea, (subPcb / masterPcb) * cardArea)
            : Number(sub.custPnlAreaSqm || sub.prodPnlAreaSqm || (cardArea / (jc.subJobCards.length || 1)));
          jcActiveSubArea += subArea;

          const stageKey = sub.currentStageId || firstStageId;
          const jcCat = resolveEffectiveJobCategory(jc);
          const defaultFirstStageName = jcCat === 'M' ? '1. IL SHEARING' : (stages[0]?.name || '1. SHEARING');
          const stageName = sub.currentStage?.name || defaultFirstStageName;

          if (!stageWipMap[stageKey]) {
            stageWipMap[stageKey] = { running: 0, waiting: 0, hold: 0, todaySqm: 0 };
          }

          if (subStatus === 'ON_HOLD' || (sub.qtyHold && sub.qtyHold > 0) || jcStatus === 'ON_HOLD') {
            stageWipMap[stageKey].hold += 1;
            heldJobsList.push({
              jobCardNo: sub.subJobCardNo || jc.jobCardNo,
              customer: jc.customerPO?.customer?.companyName || jc.customerCode || 'Direct Customer',
              job: jc.product?.name || jc.customerPartNo || 'Custom PCB',
              qtyPnl: sub.prodPnlQty || sub.qtyHold || sub.qty || jc.prodPnlQty || 1,
              department: stageName.replace(/^\d+\.\s*/, ''),
              holdReason: sub.movements?.[0]?.remarks || sub.movements?.[0]?.rejectionReason || 'Under Inspection / Customer Approval',
              since: new Date(sub.movements?.[0]?.createdAt || sub.updatedAt || sub.createdAt).toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
              responsible: sub.movements?.[0]?.createdBy?.name || 'QC Lead',
              priority: (jc.priority || 'NORMAL').toUpperCase(),
            });
          } else if (subStatus === 'IN_STAGE') {
            stageWipMap[stageKey].running += 1;
          } else {
            stageWipMap[stageKey].waiting += 1;
          }

          activeJobsList.push(sub);
        });
        totalPendingWipSqm += jcActiveSubArea;
        totalPendingWipPcb += jcActiveSubPcb;
      } else {
        totalPendingWipSqm += cardArea;
        totalPendingWipPcb += masterPcb;
        // Single top-level JobCard mapped to First Stage
        const stageKey = firstStageId;
        if (!stageWipMap[stageKey]) {
          stageWipMap[stageKey] = { running: 0, waiting: 0, hold: 0, todaySqm: 0 };
        }

        if (jcStatus === 'ON_HOLD') {
          stageWipMap[stageKey].hold += 1;
          heldJobsList.push({
            jobCardNo: jc.jobCardNo,
            customer: jc.customerPO?.customer?.companyName || jc.customerCode || 'Direct Customer',
            job: jc.product?.name || jc.customerPartNo || 'Custom PCB',
            qtyPnl: jc.prodPnlQty || jc.totalQty || 1,
            department: stages[0]?.name?.replace(/^\d+\.\s*/, '') || 'Shearing',
            holdReason: 'Hold on Launch / Material Inspection',
            since: new Date(jc.updatedAt || jc.createdAt).toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
            responsible: 'Planning Lead',
            priority: (jc.priority || 'NORMAL').toUpperCase(),
          });
        } else if (jcStatus === 'IN_PROGRESS' || jcStatus === 'LAUNCHED') {
          stageWipMap[stageKey].running += 1;
        } else {
          stageWipMap[stageKey].waiting += 1;
        }

        activeJobsList.push(jc);
      }
    }

    // 6. Calculate Stage-Wise and Plant-Wide Output with Exact Physical Area
    const stageWiseSqmMap: Record<string, number> = {};
    const stageOutJobsMap: Record<string, any[]> = {};
    const stageJobForwardedQty = new Map<string, number>();

    todayMovements.forEach((m: any) => {
      // Skip initial floor release events — launching into Stage 1 is NOT Stage 1 completed output
      if (
        m.remarkType === 'INITIAL_LAUNCH' ||
        String(m.remarks || '').startsWith('Job Card released to shop floor')
      ) {
        return;
      }

      const jc = m.subJobCard?.jobCard;
      const sub = m.subJobCard;

      // Actual forwarded / OUT quantity from this stage (do NOT fall back to qtyProcessed when qtyForwarded is 0)
      const rawQtyOut = Number(m.qtyForwarded ?? 0);
      if (rawQtyOut <= 0) return;

      // Derive unit physical area from the immutable parent JobCard first (falling back to panel-qty estimate if area was unset)
      const jcArea = getJobCardAreaSqm(jc);
      const jcPcb = getMasterPcbQty(jc);
      const subArea = Number(sub?.custPnlAreaSqm || sub?.prodPnlAreaSqm || 0);
      const subPcb = Number(sub?.totalPcbQty || sub?.qty || sub?.custPnlQty || 0);

      const refArea = (jcArea > 0 && jcPcb > 0) ? jcArea : subArea;
      const refPcb = (jcArea > 0 && jcPcb > 0) ? jcPcb : subPcb;

      // Deduplicate/cap non-rework duplicate submissions for the same JobCard & Stage today
      const isReworkMovement = Boolean(m.isRework || m.remarkType === 'REWORK');
      let qtyOut = rawQtyOut;
      if (!isReworkMovement && refPcb > 0 && m.stageId) {
        const stageJobKey = `${jc?.id || m.subJobCardId}|${m.stageId}`;
        const prevForwarded = stageJobForwardedQty.get(stageJobKey) || 0;
        const remainingAllowed = Math.max(0, refPcb - prevForwarded);
        qtyOut = Math.min(rawQtyOut, remainingAllowed);
        if (qtyOut <= 0) return;
        stageJobForwardedQty.set(stageJobKey, prevForwarded + qtyOut);
      }

      // Calculate actual physical SQM: never multiply by pcbsPerPanel ratio
      let sqm = 0;
      if (refPcb > 0 && refArea > 0 && qtyOut > 0) {
        if (qtyOut >= refPcb) {
          sqm = refArea;
        } else {
          sqm = Number(((qtyOut / refPcb) * refArea).toFixed(3));
        }
      }

      const pcbsPerPnl = (jc?.totalPcbQty && jc?.prodPnlQty && jc.prodPnlQty > 0)
        ? (jc.totalPcbQty / jc.prodPnlQty)
        : 4;
      const pnlQty = pcbsPerPnl > 0 ? Math.round(qtyOut / pcbsPerPnl) : qtyOut;

      const jobDetail = {
        id: m.id,
        jobCardNo: jc?.jobCardNo || sub?.subJobCardNo || '—',
        subJobCardNo: sub?.subJobCardNo || jc?.jobCardNo || '—',
        productName: jc?.product?.name || jc?.customerPartNo || 'PCB',
        customerName: jc?.customerPO?.customer?.companyName || jc?.customerCode || 'Direct Customer',
        qtyPcb: qtyOut,
        qtyPnl: pnlQty,
        areaSqm: Number(sqm.toFixed(2)),
        time: new Date(m.createdAt).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }),
        operatorName: m.createdBy?.name || 'Operator',
        remarks: m.remarks || m.rejectionReason || '',
      };

      if (m.stageId) {
        if (!stageWiseSqmMap[m.stageId]) stageWiseSqmMap[m.stageId] = 0;
        stageWiseSqmMap[m.stageId] += sqm;
        if (stageWipMap[m.stageId]) {
          stageWipMap[m.stageId].todaySqm += sqm;
        }
        if (!stageOutJobsMap[m.stageId]) stageOutJobsMap[m.stageId] = [];
        stageOutJobsMap[m.stageId].push(jobDetail);
      }
      if (m.stage?.name) {
        const sName = m.stage.name.toUpperCase();
        if (!stageOutJobsMap[sName]) stageOutJobsMap[sName] = [];
        stageOutJobsMap[sName].push(jobDetail);
        if (stageWipMap[sName]) {
          stageWipMap[sName].todaySqm = (stageWipMap[sName].todaySqm || 0) + sqm;
        }
      }
      if (m.stage?.code) {
        const sCode = m.stage.code.toUpperCase();
        if (!stageOutJobsMap[sCode]) stageOutJobsMap[sCode] = [];
        stageOutJobsMap[sCode].push(jobDetail);
        if (stageWipMap[sCode]) {
          stageWipMap[sCode].todaySqm = (stageWipMap[sCode].todaySqm || 0) + sqm;
        }
      }
    });

    let monthProcessedQty = 0;
    let monthRejectedQty = 0;
    let monthRejectedSqm = 0;
    monthMovements.forEach((m: any) => {
      if (
        m.remarkType === 'INITIAL_LAUNCH' ||
        String(m.remarks || '').startsWith('Job Card released to shop floor')
      ) {
        return;
      }
      const processed = m.qtyProcessed || 0;
      const rejected = m.qtyRejected || 0;
      monthProcessedQty += processed;
      monthRejectedQty += rejected;
      if (rejected > 0) {
        monthRejectedSqm += this.scaleQtyToSqm(m.subJobCard?.jobCard, rejected);
      }
    });

    // Plant-wide daily production = peak stage output throughput today
    const maxStageThroughput = Math.max(0, ...Object.values(stageWiseSqmMap));
    const totalTodayProductionSqm = Number(maxStageThroughput.toFixed(1));
    const todayPeakStageEntry = Object.entries(stageWiseSqmMap).sort((a, b) => b[1] - a[1])[0];
    const totalTodayProductionPcb = todayPeakStageEntry
      ? (stageOutJobsMap[todayPeakStageEntry[0]] || []).reduce((sum, j) => sum + Number(j.qtyPcb || 0), 0)
      : 0;

    // Plant-wide monthly production = physical volume of active/completed JobCards created this month in PostgreSQL DB
    const monthLaunchedCards = allJobCards.filter((jc: any) =>
      String(jc.status || '').toUpperCase() !== 'CANCELLED' &&
      new Date(jc.createdAt) >= startOfMonth,
    );
    const monthLaunchedSqm = monthLaunchedCards.reduce((acc, jc) => acc + getJobCardAreaSqm(jc), 0);
    const totalMonthProductionSqm = Number(monthLaunchedSqm.toFixed(1));
    const totalMonthProductionPcb = monthLaunchedCards.reduce((acc, jc) => acc + getMasterPcbQty(jc), 0);

    // JobCard-level PCB & SQM breakdown for Pending Launch and Completed (WIP PCB matches active sub-lots above)
    let totalPendingLaunchPcb = 0;
    let totalPendingLaunchSqm = 0;
    let totalCompletedPcb = 0;
    let totalCompletedSqm = 0;
    for (const jc of allJobCards as any[]) {
      const st = String(jc.status || '').toUpperCase();
      if (st === 'CANCELLED') continue;
      const cardPcb = getMasterPcbQty(jc);
      const cardArea = getJobCardAreaSqm(jc);
      if (['COMPLETED', 'READY_FOR_DISPATCH', 'DISPATCHED', 'DELIVERED'].includes(st)) {
        totalCompletedPcb += cardPcb;
        totalCompletedSqm += cardArea;
      } else if (['CREATED', 'NOT_LAUNCHED', 'UNLAUNCHED', 'PENDING_LAUNCH'].includes(st)) {
        totalPendingLaunchPcb += cardPcb;
        totalPendingLaunchSqm += cardArea;
      }
    }
    const monthDispatchedPcb = (monthDispatches as any[]).reduce((acc, d) => acc + Number(d.dispatchedQty || 0), 0);

    // 7. Calculate Dispatches with exact PCB count divisor
    let monthDispatchedSqmCalc = 0;
    for (const d of monthDispatches as any[]) {
      if (!d.jobCard) continue;
      const cardSqm = getJobCardAreaSqm(d.jobCard);
      const totalQty = getMasterPcbQty(d.jobCard);
      if (cardSqm > 0 && totalQty > 0 && d.dispatchedQty > 0) {
        monthDispatchedSqmCalc += Math.min(cardSqm, d.dispatchedQty * (cardSqm / totalQty));
      }
    }
    const monthDispatchedSqm = Number(monthDispatchedSqmCalc.toFixed(1));

    // Average Job Dispatch Time (Current Month): Dispatch Date - Job Launch Date (in Days)
    const dispatchDaysByJobId = new Map<string, number>();
    for (const d of monthDispatches as any[]) {
      if (!d.jobCard || !d.jobCardId) continue;
      const launchRef = d.jobCard.launchedAt || d.jobCard.createdAt;
      if (!launchRef || !d.createdAt) continue;
      const diffMs = new Date(d.createdAt).getTime() - new Date(launchRef).getTime();
      const diffDays = Math.max(0, diffMs / (1000 * 60 * 60 * 24));
      dispatchDaysByJobId.set(d.jobCardId, diffDays);
    }
    const avgJobDispatchJobsCount = dispatchDaysByJobId.size;
    const avgJobDispatchDays =
      avgJobDispatchJobsCount > 0
        ? Number(
          (
            Array.from(dispatchDaysByJobId.values()).reduce((sum, v) => sum + v, 0) /
            avgJobDispatchJobsCount
          ).toFixed(1),
        )
        : 0;

    let todayDispatchedSqmCalc = 0;
    for (const d of todayDispatches as any[]) {
      if (!d.jobCard) continue;
      const cardSqm = getJobCardAreaSqm(d.jobCard);
      const totalQty = getMasterPcbQty(d.jobCard);
      if (cardSqm > 0 && totalQty > 0 && d.dispatchedQty > 0) {
        todayDispatchedSqmCalc += Math.min(cardSqm, d.dispatchedQty * (cardSqm / totalQty));
      }
    }
    const todayDispatchedSqm = Number(todayDispatchedSqmCalc.toFixed(1));

    const monthRejectionDenominator = Math.max(monthProcessedQty, monthRejectedQty);
    const monthRejectionRate = monthRejectionDenominator > 0
      ? Number(((monthRejectedQty / monthRejectionDenominator) * 100).toFixed(2))
      : 0.0;

    // 8. Build Department Production Table & Charts with Professional Stage Names
    const formatStageDisplayName = (rawName: string): string => {
      const clean = rawName.replace(/^\d+\.\s*/, '').trim();
      const upper = clean.toUpperCase();
      if (upper === 'SHEARING' || upper === 'SHR') return 'Shearing';
      if (upper === 'CIRCUIT PRINT' || upper === 'CIR-PRT') return 'Circuit Print';
      if (upper === 'CCD') return 'CCD';
      if (upper === 'AVI / QC' || upper === 'AVI-QC') return 'AVI / QC';
      if (upper === 'CIRCUIT PRINT & ETCH' || upper === 'CIR-ETC') return 'Circuit Print & Etch';
      if (upper === 'QC' || upper === 'S-QC') return 'QC';
      if (upper === 'MASKING PRINT' || upper === 'MSK-PRT') return 'Masking Print';
      if (upper === 'TOOL / ROUTING' || upper === 'TL-RTE') return 'Tool / Routing';
      if (upper === 'V-CUT' || upper === 'VCUT') return 'V-Cut';
      if (upper === 'OSP / LACQUER' || upper === 'OSP-LAC') return 'OSP / Lacquer';
      if (upper === 'DISPATCH' || upper === 'DSP') return 'Dispatch';
      if (upper === 'DRILLING' || upper === 'DRL') return 'Drilling';
      if (upper === 'DRL-QC') return 'Drill QC';
      if (upper === 'DML') return 'DML Line';
      if (upper === 'PIT') return 'Photo Image (PIT)';
      if (upper === 'PIT-QC') return 'PIT QC';
      if (upper === 'PLATING' || upper === 'PLT' || upper === 'EPL') return 'Plating';
      if (upper === 'ETCHING' || upper === 'ETC' || upper === 'SES') return 'Etching';
      if (upper === 'IL SHEARING' || upper === 'IL-SHR') return 'IL Shearing';
      if (upper === 'TOOLING HOLE DRILL' || upper === 'THD') return 'Tooling Hole Drill';
      if (upper === 'IL PIT' || upper === 'IL-PIT') return 'IL PIT';
      if (upper === 'IL ETCHING' || upper === 'IL-ETC') return 'IL Etching';
      if (upper === 'IL AOI' || upper === 'IL-AOI') return 'IL AOI';
      if (upper === 'IL BROWN OXIDE' || upper === 'IL-BO') return 'IL Brown Oxide';
      if (upper === 'MULTILAYER PRESS' || upper === 'ML-PRS') return 'Multilayer Press';
      if (upper === 'DESMEAR' || upper === 'DSM') return 'Desmear';
      if (upper === 'PREMASK-QC') return 'Premask QC';
      if (upper.includes('AOI') || upper.includes('PREMASK')) return 'AOI / Inspection';
      if (upper === 'PISM') return 'Solder Mask';
      if (upper === 'PISM-QC') return 'Mask QC';
      if (upper === 'HASL') return 'HASL Finish';
      if (upper === 'HASL-QC') return 'HASL QC';
      if (upper.includes('LEGEND') || upper === 'LGD' || upper === 'LP') return 'Legend Print';
      if (upper === 'ROUTING' || upper === 'RTE' || upper === 'RT') return 'CNC Routing';
      if (upper === 'VG' || upper === 'V-GROOVE') return 'V-Grooving';
      if (upper === 'BBT') return 'BBT Testing';
      if (upper.includes('FQC')) return 'Final QC';
      if (upper.includes('PDI')) return 'PDI Inspection';
      if (upper.includes('PACKING') || upper === 'PKG') return 'Packing';
      return clean;
    };

    const defaultStageTargets: Record<string, number> = {
      'SHEARING': 35,
      'SHR': 35,
      'DRILLING': 30,
      'DRL': 30,
      'DRL-QC': 25,
      'DML': 25,
      'DML LINE': 25,
      'PIT': 20,
      'PHOTO IMAGE (PIT)': 20,
      'PIT-QC': 20,
      'PLATING': 22,
      'PLT': 22,
      'EPL': 22,
      'ETCHING': 18,
      'ETC': 18,
      'SES': 18,
      'PM-QC': 20,
      'AOI': 20,
      'AOI / INSPECTION': 20,
      'PREMASK-QC/AOI': 20,
      'PISM': 15,
      'SOLDER MASK': 15,
      'PISM-QC': 15,
      'MASK QC': 15,
      'LEGEND PRINT': 35,
      'LGD': 35,
      'LP': 35,
      'HASL': 30,
      'HASL FINISH': 30,
      'HASL-QC': 25,
      'ROUTING': 25,
      'CNC ROUTING': 25,
      'RTE': 25,
      'RT': 25,
      'VG': 20,
      'V-GROOVING': 20,
      'BBT': 20,
      'BBT TESTING': 20,
      'FQC': 25,
      'FINAL QC': 25,
      'PDI': 25,
      'PDI INSPECTION': 25,
      'PACKING': 30,
      'PKG': 30,
      'CIRCUIT PRINT': 25,
      'CIR-PRT': 25,
      'CCD': 25,
      'AVI / QC': 20,
      'AVI-QC': 20,
      'CIRCUIT PRINT & ETCH': 20,
      'CIR-ETC': 20,
      'QC': 20,
      'S-QC': 20,
      'MASKING PRINT': 25,
      'MSK-PRT': 25,
      'TOOL / ROUTING': 25,
      'TL-RTE': 25,
      'V-CUT': 20,
      'VCUT': 20,
      'OSP / LACQUER': 20,
      'OSP-LAC': 20,
      'DISPATCH': 30,
      'DSP': 30,
      'IL SHEARING': 15,
      'IL-SHR': 15,
      'TOOLING HOLE DRILL': 15,
      'THD': 15,
      'IL PIT': 12,
      'IL-PIT': 12,
      'IL ETCHING': 12,
      'IL-ETC': 12,
      'IL AOI': 12,
      'IL-AOI': 12,
      'IL BROWN OXIDE': 12,
      'IL-BO': 12,
      'MULTILAYER PRESS': 10,
      'ML-PRS': 10,
      'DESMEAR': 12,
      'DSM': 12,
      'PREMASK-QC': 15,
      'PM-QC-M': 15,
      'PREMASK QC': 15,
    };

    const deptColors = ['#3B82F6', '#10B981', '#6366F1', '#F59E0B', '#EC4899', '#8B5CF6', '#14B8A6', '#F97316', '#06B6D4', '#84CC16', '#E11D48'];
    const cleanStageSlug = (raw: string) =>
      String(raw || '')
        .toLowerCase()
        .replace(/^\d+[\.\s\-]+/, '')
        .replace(/[^a-z0-9]/g, '')
        .trim();

    const baseStageList =
      stages.length > 0
        ? stages
        : defaultStageTemplates.map((t, i) => ({
          id: `STAGE_${i + 1}`,
          name: t.name,
          code: t.code,
          defaultOrder: i + 1,
        }));

    const hasStageActivity = (stage: any) => {
      const sNameUpper = (stage.name || '').toUpperCase().trim();
      const sCodeUpper = (stage.code || '').toUpperCase().trim();
      const stats = stageWipMap[stage.id] || stageWipMap[sNameUpper] || stageWipMap[sCodeUpper];
      if (!stats) return false;
      return (stats.todaySqm || 0) > 0 || (stats.running || 0) > 0 || (stats.waiting || 0) > 0 || (stats.hold || 0) > 0;
    };

    // Scope and order dashboard stage list to match the selected D / S (or S1 / S2) / M flow
    let activeStageList = baseStageList;
    if (filterCategory && CATEGORY_FLOW_DEFINITIONS[filterCategory]) {
      const targetFlowDefs = selectedSFlowDef
        ? [selectedSFlowDef]
        : CATEGORY_FLOW_DEFINITIONS[filterCategory];
      const flowOrderMap = new Map<string, number>();
      if (targetFlowDefs.length === 1) {
        const orderedNames = targetFlowDefs[0].stageNames;
        orderedNames.forEach((stName, idx) => {
          const slug = cleanStageSlug(stName);
          if (slug && !flowOrderMap.has(slug)) {
            flowOrderMap.set(slug, idx + 1);
          }
        });
        const matched = baseStageList.filter(
          (s: any) =>
            flowOrderMap.has(cleanStageSlug(s.name)) ||
            flowOrderMap.has(cleanStageSlug(s.code)) ||
            (filterCategory !== 'D' && hasStageActivity(s)),
        );
        // For S1/S2, guarantee every canonical stage appears even if DB process_stages row isn't seeded yet
        if (filterCategory === 'S') {
          const matchedSlugs = new Set<string>();
          matched.forEach((s: any) => {
            matchedSlugs.add(cleanStageSlug(s.name));
            matchedSlugs.add(cleanStageSlug(s.code));
          });
          const canonicalMissing = orderedNames
            .filter((stName) => !matchedSlugs.has(cleanStageSlug(stName)))
            .map((stName, idx) => {
              const cleanLabel = stName.replace(/^\d+[\.\s\-]+/, '').trim();
              return {
                id: `CANON_S_${cleanStageSlug(stName)}`,
                name: stName,
                code: cleanLabel.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase(),
                defaultOrder: 100 + idx,
              };
            });
          activeStageList = [...matched, ...canonicalMissing].sort((a: any, b: any) => {
            const ordA =
              flowOrderMap.get(cleanStageSlug(a.name)) ??
              flowOrderMap.get(cleanStageSlug(a.code)) ??
              1000 + (a.defaultOrder || 0);
            const ordB =
              flowOrderMap.get(cleanStageSlug(b.name)) ??
              flowOrderMap.get(cleanStageSlug(b.code)) ??
              1000 + (b.defaultOrder || 0);
            return ordA - ordB;
          });
        } else if (matched.length > 0) {
          activeStageList = [...matched].sort((a: any, b: any) => {
            const ordA =
              flowOrderMap.get(cleanStageSlug(a.name)) ??
              flowOrderMap.get(cleanStageSlug(a.code)) ??
              1000 + (a.defaultOrder || 0);
            const ordB =
              flowOrderMap.get(cleanStageSlug(b.name)) ??
              flowOrderMap.get(cleanStageSlug(b.code)) ??
              1000 + (b.defaultOrder || 0);
            return ordA - ordB;
          });
        }
      } else {
        // Combined S1 + S2 view: interleave flow-specific stages cleanly in sequence order
        const combinedRank = (stName: string) => {
          const slug = cleanStageSlug(stName);
          const s1Idx = CATEGORY_FLOW_DEFINITIONS.S[0].stageNames.findIndex((n) => cleanStageSlug(n) === slug);
          const s2Idx = CATEGORY_FLOW_DEFINITIONS.S[1].stageNames.findIndex((n) => cleanStageSlug(n) === slug);
          if (s1Idx >= 0 && s2Idx >= 0) return (s1Idx + s2Idx) / 2;
          if (s1Idx >= 0) return s1Idx;
          if (s2Idx >= 0) return s2Idx + 0.1;
          return 999;
        };
        const orderedUnique: string[] = [];
        const seen = new Set<string>();
        for (const flowDef of targetFlowDefs) {
          for (const stName of flowDef.stageNames) {
            const slug = cleanStageSlug(stName);
            if (slug && !seen.has(slug)) {
              seen.add(slug);
              orderedUnique.push(stName);
            }
          }
        }
        orderedUnique
          .sort((a, b) => combinedRank(a) - combinedRank(b))
          .forEach((stName, idx) => {
            flowOrderMap.set(cleanStageSlug(stName), idx + 1);
          });
        const matched = baseStageList.filter(
          (s: any) =>
            flowOrderMap.has(cleanStageSlug(s.name)) ||
            flowOrderMap.has(cleanStageSlug(s.code)) ||
            (filterCategory !== 'D' && hasStageActivity(s)),
        );
        const matchedSlugs = new Set<string>();
        matched.forEach((s: any) => {
          matchedSlugs.add(cleanStageSlug(s.name));
          matchedSlugs.add(cleanStageSlug(s.code));
        });
        const canonicalMissing = orderedUnique
          .filter((stName) => !matchedSlugs.has(cleanStageSlug(stName)))
          .map((stName, idx) => {
            const cleanLabel = stName.replace(/^\d+[\.\s\-]+/, '').trim();
            return {
              id: `CANON_S_${cleanStageSlug(stName)}`,
              name: stName,
              code: cleanLabel.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase(),
              defaultOrder: 100 + idx,
            };
          });
        activeStageList = [...matched, ...canonicalMissing].sort((a: any, b: any) => {
          const ordA =
            flowOrderMap.get(cleanStageSlug(a.name)) ??
            flowOrderMap.get(cleanStageSlug(a.code)) ??
            1000 + (a.defaultOrder || 0);
          const ordB =
            flowOrderMap.get(cleanStageSlug(b.name)) ??
            flowOrderMap.get(cleanStageSlug(b.code)) ??
            1000 + (b.defaultOrder || 0);
          return ordA - ordB;
        });
      }
    } else {
      const standardOnly = baseStageList.filter(
        (s: any) => (s.defaultOrder ?? 0) <= 20 || hasStageActivity(s),
      );
      if (standardOnly.length > 0) {
        activeStageList = [...standardOnly].sort(
          (a: any, b: any) => (a.defaultOrder ?? 999) - (b.defaultOrder ?? 999),
        );
      }
    }

    const orderedDeptProductionRows = activeStageList.map((stage: any, idx: number) => {
      const cleanName = formatStageDisplayName(stage.name);
      const stageCodeUpper = (stage.code || '').toUpperCase().trim();
      const stageNameUpper = (stage.name || '').toUpperCase().trim();
      const stageStats = stageWipMap[stage.id] || stageWipMap[stageNameUpper] || stageWipMap[stageCodeUpper] || { running: 0, waiting: 0, hold: 0, todaySqm: 0 };

      const stageCleanUpper = cleanName.toUpperCase().trim();
      const targetSqm =
        filterCategory === 'S'
          ? 150
          : defaultStageTargets[stageCleanUpper] || defaultStageTargets[stageCodeUpper] || 25;
      const todaySqm = Number((stageStats.todaySqm || 0).toFixed(1));
      const achievementPercent = targetSqm > 0 ? Math.round((todaySqm / targetSqm) * 100) : 0;
      const outJobs = stageOutJobsMap[stage.id] || stageOutJobsMap[stageNameUpper] || stageOutJobsMap[stageCodeUpper] || [];
      const todayPcb = outJobs.reduce((sum, j) => sum + Number(j.qtyPcb || 0), 0);

      return {
        rank: idx + 1,
        stageId: stage.id,
        department: cleanName,
        shortCode: stage.code || cleanName.substring(0, 8).toUpperCase(),
        color: deptColors[idx % deptColors.length],
        todayProductionSqm: todaySqm,
        todayProductionPcb: todayPcb,
        targetSqm: targetSqm,
        achievementPercent: achievementPercent,
        runningJobs: stageStats.running,
        waitingJobs: stageStats.waiting,
        holdJobs: stageStats.hold,
        outJobsCount: outJobs.length,
        outJobs: outJobs,
      };
    });

    const deptProductionTable = [...orderedDeptProductionRows].sort(
      (a, b) => b.todayProductionSqm - a.todayProductionSqm || b.runningJobs - a.runningJobs || b.waitingJobs - a.waitingJobs,
    );

    deptProductionTable.forEach((d, i) => {
      d.rank = i + 1;
    });

    // 9. Bottom Visual Movement Pipeline with readable stage names (avoid duplicate DISPATCH node for S1/S2/M1)
    const dispatchStageInList = activeStageList.find(
      (s: any) =>
        cleanStageSlug(s.name) === 'dispatch' ||
        String(s.code || '').toUpperCase().trim() === 'DSP',
    );
    const pipelineStages = activeStageList
      .filter(
        (s: any) =>
          !(
            cleanStageSlug(s.name) === 'dispatch' ||
            String(s.code || '').toUpperCase().trim() === 'DSP'
          ),
      )
      .map((stage: any, idx: number) => {
        const cleanName = formatStageDisplayName(stage.name);
        const stageCodeUpper = (stage.code || '').toUpperCase().trim();
        const stageNameUpper = (stage.name || '').toUpperCase().trim();
        const stageStats = stageWipMap[stage.id] || stageWipMap[stageNameUpper] || stageWipMap[stageCodeUpper] || { running: 0, waiting: 0, hold: 0, todaySqm: 0 };
        const todaySqm = Number((stageStats.todaySqm || 0).toFixed(1));
        const outJobs = stageOutJobsMap[stage.id] || stageOutJobsMap[stageNameUpper] || stageOutJobsMap[stageCodeUpper] || [];

        return {
          name: cleanName,
          shortCode: stage.code || cleanName.substring(0, 8).toUpperCase(),
          color: deptColors[idx % deptColors.length],
          todaySqm: todaySqm,
          running: stageStats.running,
          waiting: stageStats.waiting,
          hold: stageStats.hold,
          outJobsCount: outJobs.length,
          outJobs: outJobs,
          isDispatch: false,
        };
      });

    // Final Dispatch Node (merges real DISPATCH stage WIP counts if present in the active flow)
    const dispatchStageStats = dispatchStageInList
      ? stageWipMap[dispatchStageInList.id] ||
        stageWipMap[(dispatchStageInList.name || '').toUpperCase().trim()] ||
        stageWipMap[(dispatchStageInList.code || '').toUpperCase().trim()] ||
        { running: 0, waiting: 0, hold: 0, todaySqm: 0 }
      : { running: 0, waiting: 0, hold: 0, todaySqm: 0 };
    pipelineStages.push({
      name: 'Dispatch',
      shortCode: 'DSP',
      color: '#059669',
      todaySqm: todayDispatchedSqm,
      running: dispatchStageStats.running || 0,
      waiting: dispatchStageStats.waiting || 0,
      hold: dispatchStageStats.hold || 0,
      outJobsCount: todayDispatches.length,
      outJobs: [],
      isDispatch: true,
    });

    // 10. Machine Breakdowns (Live check, category-scoped)
    const rawBreakdownMovements = await this.prisma.stageMovementLog.findMany({
      where: {
        createdAt: { gte: startOfToday },
        OR: [
          { remarkType: 'MACHINE_BREAKDOWN' },
          { remarks: { contains: 'breakdown', mode: 'insensitive' } },
        ]
      },
      include: {
        stage: true,
        subJobCard: {
          select: {
            jobCard: {
              select: {
                category: true,
                rfePartCode: true,
                totalQty: true,
                totalPcbQty: true,
                custPnlQty: true,
                prodPnlQty: true,
                custPnlAreaSqm: true,
                prodPnlAreaSqm: true,
                processFlowMaster: { select: { name: true, category: true } },
                product: { select: { specCardNo: true } },
              },
            },
          },
        },
      }
    }).catch(() => []);
    const breakdownMovements = filterCategory
      ? rawBreakdownMovements.filter(
        (bm: any) => matchesCategoryAndFlow(bm.subJobCard?.jobCard),
      )
      : rawBreakdownMovements;

    const machineBreakdowns = breakdownMovements.map((bm: any, i: number) => {
      const durationHours = Math.max(1, Math.floor((new Date().getTime() - new Date(bm.createdAt).getTime()) / (1000 * 60 * 60)));
      return {
        id: `MB-${i + 1}`,
        machine: bm.remarks || `Stage Equipment (${bm.stage?.name || 'Floor'})`,
        department: bm.stage?.name?.replace(/^\d+\.\s*/, '') || 'Production Floor',
        breakdownSince: new Date(bm.createdAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }),
        duration: `${durationHours}h`,
        estimatedRunningTime: 'Under Service',
        status: 'BREAKDOWN' as const,
        severity: 'CRITICAL' as const,
      };
    });

    // 11. Real Management Alerts (PENDING_QC matches rejections.service & sub-job-cards.service)
    const belowTargetDepts = deptProductionTable.filter(d => d.todayProductionSqm < d.targetSqm && d.targetSqm > 0).length;
    let pendingQcReviews = 0;
    if (filterCategory) {
      const pendingLogs = await this.prisma.stageMovementLog.findMany({
        where: { qcReviewStatus: 'PENDING_QC' },
        select: {
          subJobCard: {
            select: {
              jobCard: {
                select: {
                  category: true,
                  rfePartCode: true,
                  processFlowMaster: { select: { name: true, category: true } },
                  product: { select: { specCardNo: true } },
                },
              },
            },
          },
        },
      }).catch(() => []);
      pendingQcReviews = pendingLogs.filter(
        (l: any) => matchesCategoryAndFlow(l.subJobCard?.jobCard),
      ).length;
    } else {
      pendingQcReviews = await this.prisma.stageMovementLog.count({
        where: { qcReviewStatus: 'PENDING_QC' }
      }).catch(() => 0);
    }

    const managementAlerts = [
      { type: 'BREAKDOWN', count: machineBreakdowns.length, label: 'Machine Breakdowns', severity: machineBreakdowns.length > 0 ? ('red' as const) : ('blue' as const), icon: 'AlertTriangle' },
      { type: 'JOB_HOLD', count: heldJobsList.length, label: 'Jobs on Hold', severity: heldJobsList.length > 0 ? ('red' as const) : ('blue' as const), icon: 'PauseCircle' },
      { type: 'BELOW_TARGET', count: belowTargetDepts, label: `Stages Below Target (${belowTargetDepts})`, severity: 'yellow' as const, icon: 'TrendingDown' },
      { type: 'QA_HOLD', count: pendingQcReviews, label: 'Quality Review Pending', severity: 'blue' as const, icon: 'ShieldAlert' },
    ];

    const todayTargetMin = filterCategory === 'S' ? 300 : filterCategory === 'M' ? 50 : 150;
    const todayTargetMax = filterCategory === 'S' ? 500 : filterCategory === 'M' ? 80 : 170;

    return {
      shift: activeShift,
      activeCategory: filterCategory || 'ALL',
      activeFlow: selectedFlowName || 'ALL',
      timestamp: new Date().toISOString(),
      kpis: {
        monthRejectionPercent: monthRejectionRate,
        monthRejectionTarget: 2.0,
        monthRejectionPcb: monthRejectedQty,
        monthRejectionSqm: Number(monthRejectedSqm.toFixed(2)),
        monthProductionSqm: totalMonthProductionSqm,
        monthProductionPcb: totalMonthProductionPcb,
        monthProductionTarget: 4000,
        monthDispatchedSqm: monthDispatchedSqm,
        monthDispatchedPcb: monthDispatchedPcb,
        monthPendingDispatchSqm: Math.max(0, Number((totalMonthProductionSqm - monthDispatchedSqm).toFixed(1))),
        monthPendingDispatchPcb: Math.max(0, totalMonthProductionPcb - monthDispatchedPcb),
        avgJobDispatchDays,
        avgJobDispatchJobsCount,
        todayProductionSqm: totalTodayProductionSqm,
        todayProductionPcb: totalTodayProductionPcb,
        todayTargetMin: todayTargetMin,
        todayTargetMax: todayTargetMax,
        totalPendingWipSqm: Number(totalPendingWipSqm.toFixed(1)),
        totalPendingWipPcb: totalPendingWipPcb,
        totalPendingWipJobs: activeJobsList.length,
        totalPendingLaunchPcb,
        totalPendingLaunchSqm: Number(totalPendingLaunchSqm.toFixed(1)),
        totalCompletedPcb,
        totalCompletedSqm: Number(totalCompletedSqm.toFixed(1)),
        jobsOnHoldCount: heldJobsList.length,
        machinesBreakdownCount: machineBreakdowns.length,
      },
      productionGauge: {
        currentSqm: totalTodayProductionSqm,
        targetSqm: todayTargetMin,
        progressPercent: todayTargetMin > 0 ? Math.min(100, Math.round((totalTodayProductionSqm / todayTargetMin) * 100)) : 0,
        minTarget: todayTargetMin,
        maxTarget: todayTargetMax,
        requiredToAchieve: Math.max(0, Number((todayTargetMin - totalTodayProductionSqm).toFixed(1))),
        estimatedEodProduction: Number((totalTodayProductionSqm * 1.35).toFixed(1)),
      },
      deptProductionBarChart: orderedDeptProductionRows.map(d => ({
        name: d.shortCode,
        fullName: d.department,
        sqm: d.todayProductionSqm,
        target: d.targetSqm,
        color: d.color,
      })),
      deptProductionTable,
      machineBreakdowns,
      jobHoldDetails: heldJobsList,
      managementAlerts,
      pipelineStages,
      todayDispatchedSqm,
    };
  }

  async getDepartmentProductionAndTimeAnalysis(query?: {
    date?: string;
    month?: string;
    department?: string;
    parentDepartment?: string;
    category?: string;
  }) {
    const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
    const toIstDateKey = (d: Date) =>
      new Date(d.getTime() + IST_OFFSET_MS).toISOString().split('T')[0];

    const istDayBoundsUtc = (dateKey: string) => {
      const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
      const start = new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0) - IST_OFFSET_MS);
      const end = new Date(Date.UTC(y, m - 1, d, 23, 59, 59, 999) - IST_OFFSET_MS);
      return { start, end };
    };

    const now = new Date();
    const todayKey = toIstDateKey(now);
    const yesterdayDate = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const yesterdayKey = toIstDateKey(yesterdayDate);

    const selectedDateKey =
      query?.date && /^\d{4}-\d{2}-\d{2}$/.test(query.date.trim())
        ? query.date.trim()
        : todayKey;

    const selectedMonth =
      query?.month && /^\d{4}-\d{2}$/.test(query.month.trim())
        ? query.month.trim()
        : todayKey.slice(0, 7);

    const [selYear, selMonthNum] = selectedMonth.split('-').map((n) => parseInt(n, 10));
    const daysInMonth = new Date(Date.UTC(selYear, selMonthNum, 0)).getUTCDate();
    const currentMonthKey = todayKey.slice(0, 7);
    const currentDayOfMonth = parseInt(todayKey.slice(8, 10), 10) || daysInMonth;
    const isFutureMonth = selectedMonth > currentMonthKey;
    const elapsedDaysInMonth = isFutureMonth
      ? 0
      : selectedMonth === currentMonthKey
        ? Math.max(1, Math.min(currentDayOfMonth, daysInMonth))
        : daysInMonth;

    const monthStartKey = `${selectedMonth}-01`;
    const monthEndKey = `${selectedMonth}-${String(daysInMonth).padStart(2, '0')}`;
    const { start: monthStartUtc } = istDayBoundsUtc(monthStartKey);
    const { end: monthEndUtc } = istDayBoundsUtc(monthEndKey);

    const { start: todayStartUtc, end: todayEndUtc } = istDayBoundsUtc(todayKey);
    const { start: yestStartUtc, end: yestEndUtc } = istDayBoundsUtc(yesterdayKey);
    const { start: selStartUtc, end: selEndUtc } = istDayBoundsUtc(selectedDateKey);

    const minTargetMs = Math.min(
      monthStartUtc.getTime(),
      todayStartUtc.getTime(),
      yestStartUtc.getTime(),
      selStartUtc.getTime(),
    );
    const maxTargetMs = Math.max(
      monthEndUtc.getTime(),
      todayEndUtc.getTime(),
      yestEndUtc.getTime(),
      selEndUtc.getTime(),
    );

    // Fetch 45 extra prior days so IN timestamps for jobs entering a stage before monthStartUtc are captured
    const historyLookbackUtc = new Date(minTargetMs - 45 * 24 * 60 * 60 * 1000);
    const rangeMaxUtc = new Date(maxTargetMs);

    const inferParentDepartment = (stageName: string, dbDept?: string | null): string => {
      if (dbDept && dbDept.trim()) return dbDept.trim();
      const s = stageName.toLowerCase();
      if (s.includes('qc') || s.includes('aoi') || s.includes('bbt') || s.includes('pdi')) {
        return 'Quality Assurance';
      }
      if (
        s.includes('pit') ||
        s.includes('dml') ||
        s.includes('plat') ||
        s.includes('etch') ||
        s.includes('pism') ||
        s.includes('hasl') ||
        s.includes('legend') ||
        s.includes('desmear') ||
        s.includes('oxide')
      ) {
        return 'Wet Processing';
      }
      if (s.includes('pack') || s.includes('dispatch')) {
        return 'Stores & Dispatch';
      }
      return 'Mechanical';
    };

    const [allStages, rawMovements] = await Promise.all([
      this.prisma.processStage.findMany({
        where: { isActive: true },
        include: { department: { select: { name: true } } },
        orderBy: { defaultOrder: 'asc' },
      }),
      this.prisma.stageMovementLog.findMany({
        where: {
          createdAt: {
            gte: historyLookbackUtc,
            lte: rangeMaxUtc,
          },
        },
        include: {
          stage: {
            include: { department: { select: { name: true } } },
          },
          createdBy: { select: { id: true, name: true } },
          subJobCard: {
            include: {
              jobCard: {
                include: {
                  product: { select: { specCardNo: true, name: true, code: true } },
                  processFlowMaster: { select: { name: true, category: true } },
                },
              },
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    const stageMetaMap = new Map<
      string,
      {
        stageId: string;
        stageName: string;
        departmentName: string;
        shortCode: string;
        parentDepartment: string;
        defaultOrder: number;
      }
    >();

    for (const s of allStages) {
      const deptName = s.name.replace(/^\d+[\.\s\-]+/, '').trim() || s.name;
      stageMetaMap.set(s.id, {
        stageId: s.id,
        stageName: s.name,
        departmentName: deptName,
        shortCode: s.code || deptName.slice(0, 6).toUpperCase(),
        parentDepartment: inferParentDepartment(s.name, s.department?.name),
        defaultOrder: s.defaultOrder ?? 999,
      });
    }

    const filterCategory =
      query?.category && query.category.toUpperCase() !== 'ALL'
        ? normalizeCategory(query.category)
        : null;
    const filterDept =
      query?.department && query.department.toUpperCase() !== 'ALL'
        ? query.department.trim().toLowerCase()
        : null;
    const filterParentDept =
      query?.parentDepartment && query.parentDepartment.toUpperCase() !== 'ALL'
        ? query.parentDepartment.trim().toLowerCase()
        : null;

    const cleanStageSlug = (name: string) =>
      String(name || '')
        .toLowerCase()
        .replace(/^\d+[\.\s\-]+/, '')
        .replace(/[^a-z0-9]/g, '')
        .trim();

    // Build set of canonical stage slugs belonging to the selected flow category (D / S / M)
    const categoryStageSlugs = new Set<string>();
    const categoryStageOrderMap = new Map<string, number>();
    if (filterCategory && CATEGORY_FLOW_DEFINITIONS[filterCategory]) {
      for (const flowDef of CATEGORY_FLOW_DEFINITIONS[filterCategory]) {
        flowDef.stageNames.forEach((stName, idx) => {
          const slug = cleanStageSlug(stName);
          if (slug) {
            categoryStageSlugs.add(slug);
            if (!categoryStageOrderMap.has(slug)) {
              categoryStageOrderMap.set(slug, idx + 1);
            }
          }
        });
      }
    }

    // Track stages that actually recorded movement activity under the current category filter
    const activeStageIdsForCategory = new Set<string>();

    const getCardAreaAndPcb = (jc: any, sub: any) => {
      const jcArea = Number(jc?.custPnlAreaSqm || jc?.prodPnlAreaSqm || 0);
      const jcPcb = Number(
        jc?.totalPcbQty ||
        (jc?.custPnlQty && jc.custPnlQty > 50 ? jc.custPnlQty : (jc?.prodPnlQty || 0) * 4) ||
        0,
      );
      const subArea = Number(sub?.custPnlAreaSqm || sub?.prodPnlAreaSqm || 0);
      const subPcb = Number(sub?.totalPcbQty || sub?.qty || sub?.custPnlQty || 0);
      const refArea = jcArea > 0 && jcPcb > 0 ? jcArea : subArea;
      const refPcb = jcArea > 0 && jcPcb > 0 ? jcPcb : subPcb;
      return { refArea, refPcb };
    };

    const matchesStageFilter = (meta: {
      stageId: string;
      stageName: string;
      departmentName: string;
      parentDepartment: string;
    }) => {
      if (filterDept) {
        const cleanDept = meta.departmentName.toLowerCase();
        const fullStage = meta.stageName.toLowerCase();
        if (
          meta.stageId.toLowerCase() !== filterDept &&
          cleanDept !== filterDept &&
          fullStage !== filterDept
        ) {
          return false;
        }
      }
      if (filterParentDept && meta.parentDepartment.toLowerCase() !== filterParentDept) {
        return false;
      }
      return true;
    };

    // Group logs chronologically per subJobCardId for accurate IN -> OUT processing time
    const logsBySubCard = new Map<string, any[]>();
    for (const m of rawMovements) {
      if (!m.subJobCardId) continue;
      const list = logsBySubCard.get(m.subJobCardId) || [];
      list.push(m);
      logsBySubCard.set(m.subJobCardId, list);
    }

    // Production aggregation structures
    type DeptProdBucket = {
      todaySqm: number;
      todayPcb: number;
      todayLots: Set<string>;
      yesterdaySqm: number;
      yesterdayPcb: number;
      yesterdayLots: Set<string>;
      selectedDateSqm: number;
      selectedDatePcb: number;
      selectedDateLots: Set<string>;
      monthlyTotalSqm: number;
      monthlyTotalPcb: number;
      monthlyLots: Set<string>;
      activeDays: Set<string>;
    };

    const createEmptyProdBucket = (): DeptProdBucket => ({
      todaySqm: 0,
      todayPcb: 0,
      todayLots: new Set<string>(),
      yesterdaySqm: 0,
      yesterdayPcb: 0,
      yesterdayLots: new Set<string>(),
      selectedDateSqm: 0,
      selectedDatePcb: 0,
      selectedDateLots: new Set<string>(),
      monthlyTotalSqm: 0,
      monthlyTotalPcb: 0,
      monthlyLots: new Set<string>(),
      activeDays: new Set<string>(),
    });

    const prodByStageId = new Map<string, DeptProdBucket>();
    for (const meta of stageMetaMap.values()) {
      prodByStageId.set(meta.stageId, createEmptyProdBucket());
    }

    // Month date-wise buckets (day 01 .. daysInMonth)
    const monthDaysList: string[] = [];
    const monthlyDateMap = new Map<
      string,
      {
        date: string;
        day: number;
        totalSqm: number;
        peakStageSqm: number;
        uniqueJobSqm: number;
        totalPcb: number;
        departments: Record<string, number>;
        departmentsByStageId: Record<string, number>;
      }
    >();
    const uniqueJobSqmByDay = new Map<string, Map<string, number>>();
    const monthlyUniqueJobSqmMap = new Map<string, number>();
    for (let day = 1; day <= daysInMonth; day++) {
      const dateKey = `${selectedMonth}-${String(day).padStart(2, '0')}`;
      monthDaysList.push(dateKey);
      monthlyDateMap.set(dateKey, {
        date: dateKey,
        day,
        totalSqm: 0,
        peakStageSqm: 0,
        uniqueJobSqm: 0,
        totalPcb: 0,
        departments: {},
        departmentsByStageId: {},
      });
      uniqueJobSqmByDay.set(dateKey, new Map<string, number>());
    }

    // Processing Time buckets (monthly IN -> OUT)
    type TimeSample = {
      jobCardNo: string;
      subJobCardNo: string;
      category: string;
      stageId: string;
      stageName: string;
      departmentName: string;
      parentDepartment: string;
      inTime: string;
      outTime: string;
      durationMinutes: number;
      qtyPcb: number;
      areaSqm: number;
      isEstimatedInTime?: boolean;
    };

    const timeSamplesByStageId = new Map<string, TimeSample[]>();
    const allMonthTimeLogs: TimeSample[] = [];
    const dedupDayJobStageQty = new Map<string, number>();

    for (const [subId, subLogs] of logsBySubCard.entries()) {
      const firstLog = subLogs[0];
      const sub = firstLog?.subJobCard;
      const jc = sub?.jobCard;
      const cardCat = resolveEffectiveJobCategory(jc);
      if (filterCategory && cardCat !== filterCategory) continue;

      const launchLog = subLogs.find(
        (l) =>
          l.remarkType === 'INITIAL_LAUNCH' ||
          String(l.remarks || '').startsWith('Job Card released to shop floor'),
      );

      let hasReliableLaunchAnchor = Boolean(launchLog?.createdAt || jc?.launchedAt);
      let prevStageEndTime: Date =
        (launchLog?.createdAt ? new Date(launchLog.createdAt) : null) ||
        (jc?.launchedAt ? new Date(jc.launchedAt) : null) ||
        (sub?.createdAt ? new Date(sub.createdAt) : null) ||
        (jc?.createdAt ? new Date(jc.createdAt) : new Date(firstLog.createdAt));

      // For split child sub-cards whose first movement occurs after parent split, resolve prior parent timestamp if available
      if (!launchLog && sub?.parentSubJobCardId && logsBySubCard.has(sub.parentSubJobCardId)) {
        const parentLogs = logsBySubCard.get(sub.parentSubJobCardId) || [];
        const firstRealSubLog = subLogs.find(
          (l) =>
            l.remarkType !== 'INITIAL_LAUNCH' &&
            !String(l.remarks || '').startsWith('Job Card released to shop floor'),
        );
        if (firstRealSubLog) {
          const priorParentLog = [...parentLogs]
            .reverse()
            .find((pl) => new Date(pl.createdAt).getTime() <= new Date(firstRealSubLog.createdAt).getTime());
          if (priorParentLog?.createdAt) {
            prevStageEndTime = new Date(priorParentLog.createdAt);
            hasReliableLaunchAnchor = true;
          }
        }
      }

      // Track last stage ID and per-stage entry timestamp so merged sibling logs at the same stage
      // share the true upstream exit time instead of producing fake 0m/1m interleaved durations.
      let lastStageId: string | null = null;
      const stageEntryTimeMap = new Map<string, { inTime: Date; isEstimated: boolean }>();
      let isFirstRealMove = true;

      for (const m of subLogs) {
        const isLaunchEvent =
          m.remarkType === 'INITIAL_LAUNCH' ||
          String(m.remarks || '').startsWith('Job Card released to shop floor');
        if (isLaunchEvent) {
          prevStageEndTime = new Date(m.createdAt);
          hasReliableLaunchAnchor = true;
          lastStageId = null;
          continue;
        }

        const outTime = new Date(m.createdAt);
        const isReworkMovement = Boolean(m.isRework || m.remarkType === 'REWORK');
        const isSameStageSibling =
          !isReworkMovement && lastStageId !== null && lastStageId === m.stageId;

        let inTime: Date;
        let isEstimatedInTime = false;

        if (isSameStageSibling && stageEntryTimeMap.has(m.stageId)) {
          const cached = stageEntryTimeMap.get(m.stageId)!;
          inTime = cached.inTime;
          isEstimatedInTime = cached.isEstimated;
        } else {
          inTime = prevStageEndTime;
          isEstimatedInTime = isFirstRealMove && !hasReliableLaunchAnchor;
          stageEntryTimeMap.set(m.stageId, { inTime, isEstimated: isEstimatedInTime });
        }

        isFirstRealMove = false;
        const rawQtyOut = Number(m.qtyForwarded ?? 0);
        if (rawQtyOut <= 0) {
          if (!isSameStageSibling) {
            prevStageEndTime = outTime;
            lastStageId = m.stageId;
          } else if (outTime.getTime() > prevStageEndTime.getTime()) {
            prevStageEndTime = outTime;
          }
          continue;
        }

        if (!isSameStageSibling || outTime.getTime() > prevStageEndTime.getTime()) {
          prevStageEndTime = outTime;
        }
        lastStageId = m.stageId;

        let meta = stageMetaMap.get(m.stageId);
        if (!meta && m.stage) {
          const deptName = m.stage.name.replace(/^\d+[\.\s\-]+/, '').trim() || m.stage.name;
          meta = {
            stageId: m.stageId,
            stageName: m.stage.name,
            departmentName: deptName,
            shortCode: m.stage.code || deptName.slice(0, 6).toUpperCase(),
            parentDepartment: inferParentDepartment(m.stage.name, m.stage.department?.name),
            defaultOrder: m.stage.defaultOrder ?? 999,
          };
          stageMetaMap.set(m.stageId, meta);
          prodByStageId.set(m.stageId, createEmptyProdBucket());
        }
        if (!meta) continue;
        activeStageIdsForCategory.add(meta.stageId);
        if (!matchesStageFilter(meta)) continue;

        const dateKey = toIstDateKey(outTime);
        const { refArea, refPcb } = getCardAreaAndPcb(jc, sub);
        let qtyOut = rawQtyOut;

        if (!isReworkMovement && refPcb > 0) {
          const dedupKey = `${dateKey}|${jc?.id || subId}|${m.stageId}`;
          const prevFwd = dedupDayJobStageQty.get(dedupKey) || 0;
          const remaining = Math.max(0, refPcb - prevFwd);
          qtyOut = Math.min(rawQtyOut, remaining);
          if (qtyOut <= 0) continue;
          dedupDayJobStageQty.set(dedupKey, prevFwd + qtyOut);
        }

        let sqm = 0;
        if (refPcb > 0 && refArea > 0 && qtyOut > 0) {
          sqm = qtyOut >= refPcb ? refArea : Number(((qtyOut / refPcb) * refArea).toFixed(3));
        }

        const lotKey = jc?.id || subId;
        const bucket = prodByStageId.get(meta.stageId)!;

        if (dateKey === todayKey) {
          bucket.todaySqm += sqm;
          bucket.todayPcb += qtyOut;
          bucket.todayLots.add(lotKey);
        }
        if (dateKey === yesterdayKey) {
          bucket.yesterdaySqm += sqm;
          bucket.yesterdayPcb += qtyOut;
          bucket.yesterdayLots.add(lotKey);
        }
        if (dateKey === selectedDateKey) {
          bucket.selectedDateSqm += sqm;
          bucket.selectedDatePcb += qtyOut;
          bucket.selectedDateLots.add(lotKey);
        }

        if (outTime >= monthStartUtc && outTime <= monthEndUtc) {
          bucket.monthlyTotalSqm += sqm;
          bucket.monthlyTotalPcb += qtyOut;
          bucket.monthlyLots.add(lotKey);
          bucket.activeDays.add(dateKey);

          const prevMonthJobSqm = monthlyUniqueJobSqmMap.get(lotKey) || 0;
          const jobRefSqm = refArea > 0 ? refArea : sqm;
          monthlyUniqueJobSqmMap.set(lotKey, Math.max(prevMonthJobSqm, jobRefSqm));

          const dayBucket = monthlyDateMap.get(dateKey);
          if (dayBucket) {
            dayBucket.totalSqm = Number((dayBucket.totalSqm + sqm).toFixed(2));
            dayBucket.totalPcb += qtyOut;
            dayBucket.departments[meta.departmentName] = Number(
              ((dayBucket.departments[meta.departmentName] || 0) + sqm).toFixed(2),
            );
            dayBucket.departmentsByStageId[meta.stageId] = Number(
              ((dayBucket.departmentsByStageId[meta.stageId] || 0) + sqm).toFixed(2),
            );
            const dayJobMap = uniqueJobSqmByDay.get(dateKey);
            if (dayJobMap) {
              const prevDayJob = dayJobMap.get(lotKey) || 0;
              dayJobMap.set(lotKey, Math.max(prevDayJob, sqm));
            }
          }

          // Monthly IN -> OUT Processing Time Sample
          const durationMinutes = Math.max(
            0,
            Number(((outTime.getTime() - inTime.getTime()) / 60000).toFixed(2)),
          );
          const sample: TimeSample = {
            jobCardNo: jc?.jobCardNo || sub?.subJobCardNo || '—',
            subJobCardNo: sub?.subJobCardNo || jc?.jobCardNo || '—',
            category: cardCat,
            stageId: meta.stageId,
            stageName: meta.stageName,
            departmentName: meta.departmentName,
            parentDepartment: meta.parentDepartment,
            inTime: inTime.toISOString(),
            outTime: outTime.toISOString(),
            durationMinutes,
            qtyPcb: qtyOut,
            areaSqm: Number(sqm.toFixed(2)),
            isEstimatedInTime,
          };
          const stageSamples = timeSamplesByStageId.get(meta.stageId) || [];
          stageSamples.push(sample);
          timeSamplesByStageId.set(meta.stageId, stageSamples);
          allMonthTimeLogs.push(sample);
        }
      }
    }

    // Finalize peakStageSqm and uniqueJobSqm for each day in the month
    for (const dateKey of monthDaysList) {
      const dayBucket = monthlyDateMap.get(dateKey);
      if (!dayBucket) continue;
      const stageVals = Object.values(dayBucket.departmentsByStageId);
      dayBucket.peakStageSqm = stageVals.length > 0 ? Number(Math.max(...stageVals).toFixed(2)) : 0;
      const dayJobMap = uniqueJobSqmByDay.get(dateKey);
      dayBucket.uniqueJobSqm = dayJobMap
        ? Number(Array.from(dayJobMap.values()).reduce((a, b) => a + b, 0).toFixed(2))
        : 0;
    }

    const matchesCategoryStageList = (meta: {
      stageId: string;
      stageName: string;
      departmentName: string;
    }) => {
      if (!filterCategory || categoryStageSlugs.size === 0) return true;
      if (activeStageIdsForCategory.has(meta.stageId)) return true;
      return (
        categoryStageSlugs.has(cleanStageSlug(meta.stageName)) ||
        categoryStageSlugs.has(cleanStageSlug(meta.departmentName))
      );
    };

    const sortStageMetas = (
      a: { stageName: string; departmentName: string; defaultOrder: number },
      b: { stageName: string; departmentName: string; defaultOrder: number },
    ) => {
      if (filterCategory && categoryStageOrderMap.size > 0) {
        const ordA =
          categoryStageOrderMap.get(cleanStageSlug(a.stageName)) ??
          categoryStageOrderMap.get(cleanStageSlug(a.departmentName)) ??
          1000 + a.defaultOrder;
        const ordB =
          categoryStageOrderMap.get(cleanStageSlug(b.stageName)) ??
          categoryStageOrderMap.get(cleanStageSlug(b.departmentName)) ??
          1000 + b.defaultOrder;
        return ordA - ordB;
      }
      return a.defaultOrder - b.defaultOrder;
    };

    const filteredMetas = Array.from(stageMetaMap.values())
      .filter((meta) => matchesCategoryStageList(meta) && matchesStageFilter(meta))
      .sort(sortStageMetas);

    const dailyDepartments = filteredMetas.map((meta) => {
      const b = prodByStageId.get(meta.stageId) || createEmptyProdBucket();
      const todaySqm = Number(b.todaySqm.toFixed(2));
      const yesterdaySqm = Number(b.yesterdaySqm.toFixed(2));
      const selectedDateSqm = Number(b.selectedDateSqm.toFixed(2));
      return {
        stageId: meta.stageId,
        stageName: meta.stageName,
        departmentName: meta.departmentName,
        shortCode: meta.shortCode,
        parentDepartment: meta.parentDepartment,
        todaySqm,
        todayPcb: b.todayPcb,
        todayLots: b.todayLots.size,
        yesterdaySqm,
        yesterdayPcb: b.yesterdayPcb,
        yesterdayLots: b.yesterdayLots.size,
        selectedDateSqm,
        selectedDatePcb: b.selectedDatePcb,
        selectedDateLots: b.selectedDateLots.size,
        varianceVsYesterdaySqm: Number((todaySqm - yesterdaySqm).toFixed(2)),
      };
    });

    const monthlyDepartments = filteredMetas.map((meta) => {
      const b = prodByStageId.get(meta.stageId) || createEmptyProdBucket();
      const monthlyTotalSqm = Number(b.monthlyTotalSqm.toFixed(2));
      const activeDaysCount = b.activeDays.size;
      const avgDailySqm =
        elapsedDaysInMonth > 0
          ? Number((monthlyTotalSqm / elapsedDaysInMonth).toFixed(2))
          : 0;
      const avgActiveDaySqm =
        activeDaysCount > 0 ? Number((monthlyTotalSqm / activeDaysCount).toFixed(2)) : 0;

      const samples = timeSamplesByStageId.get(meta.stageId) || [];
      const durations = samples.map((s) => s.durationMinutes);
      const minMinutes = durations.length > 0 ? Number(Math.min(...durations).toFixed(2)) : 0;
      const maxMinutes = durations.length > 0 ? Number(Math.max(...durations).toFixed(2)) : 0;
      const avgMinutes =
        durations.length > 0
          ? Number((durations.reduce((acc, v) => acc + v, 0) / durations.length).toFixed(2))
          : 0;

      return {
        stageId: meta.stageId,
        stageName: meta.stageName,
        departmentName: meta.departmentName,
        shortCode: meta.shortCode,
        parentDepartment: meta.parentDepartment,
        monthlyTotalSqm,
        monthlyTotalPcb: b.monthlyTotalPcb,
        monthlyLots: b.monthlyLots.size,
        activeDaysCount,
        avgDailySqm,
        avgActiveDaySqm,
        jobsProcessedCount: samples.length,
        minMinutes,
        maxMinutes,
        avgMinutes,
      };
    });

    const monthlyDateWise = monthDaysList.map((dateKey) => monthlyDateMap.get(dateKey)!);

    const todayTotalSqm = Number(
      dailyDepartments.reduce((acc, d) => acc + d.todaySqm, 0).toFixed(2),
    );
    const todayPeakStageSqm = Number(
      Math.max(0, ...dailyDepartments.map((d) => d.todaySqm)).toFixed(2),
    );
    const yesterdayTotalSqm = Number(
      dailyDepartments.reduce((acc, d) => acc + d.yesterdaySqm, 0).toFixed(2),
    );
    const yesterdayPeakStageSqm = Number(
      Math.max(0, ...dailyDepartments.map((d) => d.yesterdaySqm)).toFixed(2),
    );
    const selectedDateTotalSqm = Number(
      dailyDepartments.reduce((acc, d) => acc + d.selectedDateSqm, 0).toFixed(2),
    );
    const selectedDatePeakStageSqm = Number(
      Math.max(0, ...dailyDepartments.map((d) => d.selectedDateSqm)).toFixed(2),
    );
    const monthlyTotalSqm = Number(
      monthlyDepartments.reduce((acc, d) => acc + d.monthlyTotalSqm, 0).toFixed(2),
    );
    const monthlyUniqueJobSqm = Number(
      Array.from(monthlyUniqueJobSqmMap.values())
        .reduce((acc, v) => acc + v, 0)
        .toFixed(2),
    );
    const monthlyAvgDailySqm =
      elapsedDaysInMonth > 0
        ? Number((monthlyTotalSqm / elapsedDaysInMonth).toFixed(2))
        : 0;
    const monthlyUniqueAvgDailySqm =
      elapsedDaysInMonth > 0
        ? Number((monthlyUniqueJobSqm / elapsedDaysInMonth).toFixed(2))
        : 0;

    const deptsWithTime = monthlyDepartments.filter((d) => d.jobsProcessedCount > 0);
    const overallAvgMinutes =
      allMonthTimeLogs.length > 0
        ? Number(
          (
            allMonthTimeLogs.reduce((acc, s) => acc + s.durationMinutes, 0) /
            allMonthTimeLogs.length
          ).toFixed(2),
        )
        : 0;
    const fastestDept =
      deptsWithTime.length > 0
        ? [...deptsWithTime].sort((a, b) => a.avgMinutes - b.avgMinutes)[0]
        : null;
    const slowestDept =
      deptsWithTime.length > 0
        ? [...deptsWithTime].sort((a, b) => b.avgMinutes - a.avgMinutes)[0]
        : null;

    const allFilterStages = Array.from(stageMetaMap.values())
      .filter(matchesCategoryStageList)
      .sort(sortStageMetas);
    const parentDepartments = Array.from(
      new Set(allFilterStages.map((s) => s.parentDepartment)),
    );

    const MAX_RETURNED_TIME_LOGS = 2000;
    const sortedTimeLogs = [...allMonthTimeLogs].sort(
      (a, b) => new Date(b.outTime).getTime() - new Date(a.outTime).getTime(),
    );

    return {
      filtersApplied: {
        todayKey,
        yesterdayKey,
        selectedDateKey,
        selectedMonth,
        daysInMonth,
        elapsedDaysInMonth,
        isFutureMonth,
        department: query?.department || 'ALL',
        parentDepartment: query?.parentDepartment || 'ALL',
        category: filterCategory || 'ALL',
      },
      summaryKpis: {
        todayTotalSqm,
        todayPeakStageSqm,
        yesterdayTotalSqm,
        yesterdayPeakStageSqm,
        selectedDateTotalSqm,
        selectedDatePeakStageSqm,
        monthlyTotalSqm,
        monthlyUniqueJobSqm,
        monthlyAvgDailySqm,
        monthlyUniqueAvgDailySqm,
        overallAvgMinutes,
        totalTimeSamples: allMonthTimeLogs.length,
        fastestDepartment: fastestDept
          ? { departmentName: fastestDept.departmentName, avgMinutes: fastestDept.avgMinutes }
          : null,
        slowestDepartment: slowestDept
          ? { departmentName: slowestDept.departmentName, avgMinutes: slowestDept.avgMinutes }
          : null,
      },
      dailyDepartments,
      monthlyDepartments,
      monthlyDateWise,
      processingTimeByDepartment: monthlyDepartments,
      jobCardTimeLogs: sortedTimeLogs.slice(0, MAX_RETURNED_TIME_LOGS),
      totalTimeLogsCount: sortedTimeLogs.length,
      timeLogsTruncated: sortedTimeLogs.length > MAX_RETURNED_TIME_LOGS,
      filterOptions: {
        departments: allFilterStages.map((s) => ({
          stageId: s.stageId,
          stageName: s.stageName,
          departmentName: s.departmentName,
          parentDepartment: s.parentDepartment,
        })),
        parentDepartments,
      },
    };
  }
}


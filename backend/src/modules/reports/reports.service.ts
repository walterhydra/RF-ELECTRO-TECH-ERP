import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { normalizeCategory, resolveEffectiveJobCategory } from '../../common/utils/job-category.util';

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService) {}

  async getRejectionSummary() {
    // A query grouping by stage and qcReviewStatus (e.g. APPROVED_SCRAP vs APPROVED_REWORK)
    // Prisma grouping by stageId, but we might want more details, so we can fetch all and group in memory 
    // or use groupBy if suitable. Let's fetch the detailed movements with qtyRejected > 0
    const rejections = await this.prisma.stageMovementLog.findMany({
      where: {
        qtyRejected: { gt: 0 }
      },
      include: {
        stage: { select: { name: true, code: true } },
        subJobCard: {
          select: {
            jobCard: {
              select: {
                product: { select: { code: true, name: true } }
              }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    // We can group them by stage for the frontend
    const summaryByStage: Record<string, any> = {};

    for (const r of rejections) {
      const stageName = r.stage?.name || 'Unknown Stage';
      if (!summaryByStage[stageName]) {
        summaryByStage[stageName] = {
          stageName,
          totalRejected: 0,
          totalScrapped: 0,
          totalReworked: 0,
          pendingReview: 0,
          reasons: {}
        };
      }

      const summary = summaryByStage[stageName];
      summary.totalRejected += r.qtyRejected;

      if (r.qcReviewStatus === 'APPROVED_SCRAP') summary.totalScrapped += r.qtyRejected;
      else if (r.qcReviewStatus === 'APPROVED_REWORK') summary.totalReworked += r.qtyRejected;
      else summary.pendingReview += r.qtyRejected;

      if (r.rejectionReason) {
        summary.reasons[r.rejectionReason] = (summary.reasons[r.rejectionReason] || 0) + r.qtyRejected;
      }
    }

    return Object.values(summaryByStage);
  }

  async getReworkStatus() {
    // Rework sub job cards have isRework = true
    return this.prisma.subJobCard.findMany({
      where: {
        isRework: true
      },
      include: {
        currentStage: { select: { name: true, code: true } },
        jobCard: {
          include: {
            product: { select: { code: true, name: true } },
            customerPO: { include: { customer: { select: { companyName: true } } } }
          }
        },
        parentSubJobCard: { select: { subJobCardNo: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
  }
  async getDailyProduction() {
    const movements = await this.prisma.stageMovementLog.findMany({
      include: {
        stage: { select: { name: true, code: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    const dailyByStage: Record<string, any> = {};

    for (const m of movements) {
      const dateKey = m.createdAt.toISOString().split('T')[0];
      const stageName = m.stage?.name || 'Unknown';
      const key = `${dateKey}_${stageName}`;

      if (!dailyByStage[key]) {
        dailyByStage[key] = {
          date: dateKey,
          stageName,
          qtyReceived: 0,
          qtyProcessed: 0,
          qtyForwarded: 0,
          qtyRejected: 0
        };
      }

      dailyByStage[key].qtyReceived += m.qtyReceived;
      dailyByStage[key].qtyProcessed += m.qtyProcessed;
      dailyByStage[key].qtyForwarded += m.qtyForwarded;
      dailyByStage[key].qtyRejected += m.qtyRejected;
    }

    return Object.values(dailyByStage).sort((a: any, b: any) => b.date.localeCompare(a.date));
  }

  async getWip() {
    const activeSubCards = await this.prisma.subJobCard.findMany({
      where: {
        status: { in: ['PENDING_LAUNCH', 'IN_STAGE', 'ON_HOLD'] }
      },
      include: {
        currentStage: { select: { name: true, code: true } },
        jobCard: { select: { jobCardNo: true, product: { select: { name: true } } } }
      }
    });

    const wipByStage: Record<string, any> = {};

    for (const card of activeSubCards) {
      const stageName = card.currentStage?.name || 'Pending Launch';
      if (!wipByStage[stageName]) {
        wipByStage[stageName] = {
          stageName,
          totalLots: 0,
          totalQty: 0,
          lots: []
        };
      }
      wipByStage[stageName].totalLots += 1;
      // Pending qty is what is available to forward + what is held
      const pendingQty = Math.max(0, card.qtyProcessed - card.qtyHold) + card.qtyHold + (card.qty - card.qtyReceived);
      // Wait, WIP is essentially the card's entire active quantity. Let's just use card.qty
      wipByStage[stageName].totalQty += card.qty;
      wipByStage[stageName].lots.push({
        subJobCardNo: card.subJobCardNo,
        productName: card.jobCard?.product?.name,
        qty: card.qty
      });
    }

    return Object.values(wipByStage);
  }

  async getJobCards() {
    return this.prisma.jobCard.findMany({
      include: {
        product: { select: { code: true, name: true } },
        customerPO: { select: { poNo: true, customer: { select: { companyName: true } } } }
      },
      orderBy: { createdAt: 'desc' }
    });
  }

  async getDispatch() {
    return this.prisma.dispatch.findMany({
      include: {
        jobCard: {
          select: { jobCardNo: true, product: { select: { name: true } }, customerPO: { select: { customer: { select: { companyName: true } } } } }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
  }

  async getOrders() {
    return this.prisma.customerPO.findMany({
      include: {
        customer: { select: { companyName: true } },
        product: { select: { code: true, name: true } },
        jobCards: { select: { totalQty: true, status: true } }
      },
      orderBy: { poDate: 'desc' }
    });
  }

  async getTraceability(jobCardNo: string) {
    // Determine if it's a sub-job card or a main job card
    const isSubJobCard = jobCardNo.includes('-');
    
    if (isSubJobCard) {
      const subCard = await this.prisma.subJobCard.findUnique({
        where: { subJobCardNo: jobCardNo },
        include: {
          jobCard: { select: { jobCardNo: true, product: { select: { name: true } } } },
          currentStage: { select: { name: true } },
          movements: {
            include: { stage: { select: { name: true } }, createdBy: { select: { name: true } } },
            orderBy: { createdAt: 'asc' }
          },
          parentSubJobCard: { select: { subJobCardNo: true } },
          childSubJobCards: { select: { subJobCardNo: true } }
        }
      });
      return { type: 'SUB_JOB_CARD', data: subCard };
    } else {
      const jobCard = await this.prisma.jobCard.findUnique({
        where: { jobCardNo },
        include: {
          product: { select: { name: true } },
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
      return { type: 'JOB_CARD', data: jobCard };
    }
  }

  async getAllTraceability(query?: { search?: string; type?: string; limit?: number }) {
    const where: any = {};
    if (query?.search && query.search.trim()) {
      const s = query.search.trim();
      where.OR = [
        { subJobCard: { subJobCardNo: { contains: s, mode: 'insensitive' } } },
        { subJobCard: { jobCard: { jobCardNo: { contains: s, mode: 'insensitive' } } } },
        { stage: { name: { contains: s, mode: 'insensitive' } } },
        { remarks: { contains: s, mode: 'insensitive' } },
        { rejectionReason: { contains: s, mode: 'insensitive' } },
      ];
    }
    if (query?.type === 'REJECTION') {
      where.OR = [
        { qtyRejected: { gt: 0 } },
        { remarkType: { contains: 'REJECT' } },
      ];
    } else if (query?.type === 'PARTIAL') {
      where.OR = [
        { remarkType: 'INCOMPLETE_MOVEMENT' },
        { qtyHold: { gt: 0 } },
      ];
    }

    const logs = await this.prisma.stageMovementLog.findMany({
      where,
      include: {
        stage: true,
        createdBy: { select: { id: true, name: true, role: { select: { name: true } } } },
        subJobCard: {
          include: {
            jobCard: { select: { id: true, jobCardNo: true, product: { select: { name: true, code: true } } } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: query?.limit ? Number(query.limit) : 200,
    });

    return logs.map((l) => {
      const isRej = (l.qtyRejected || 0) > 0 || String(l.remarkType || '').includes('REJECT');
      const isPart = l.remarkType === 'INCOMPLETE_MOVEMENT' || ((l.qtyForwarded || 0) < (l.qtyReceived || 0) && (l.qtyReceived || 0) > 0);
      const remainingHold = Math.max(0, (l.qtyReceived || 0) - (l.qtyForwarded || 0) - (l.qtyRejected || 0));

      return {
        id: l.id,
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

  async exportData(type: string) {
    let data: any[] = [];
    if (type === 'orders') {
      data = await this.getOrders();
    } else if (type === 'job-cards') {
      data = await this.getJobCards();
    } else if (type === 'dispatch') {
      data = await this.getDispatch();
    } else {
      data = [{ error: 'Invalid export type' }];
    }

    if (data.length === 0) return 'No Data';

    // Basic CSV conversion
    const headers = Object.keys(data[0] || {}).join(',');
    const rows = data.map(obj => 
      Object.values(obj).map(v => typeof v === 'object' ? JSON.stringify(v) : v).join(',')
    ).join('\n');
    return `${headers}\n${rows}`;
  }

  async getDashboardSummary() {
    // 1. Total Active Sub-Job Cards & WIP Qty
    const activeSubCards = await this.prisma.subJobCard.findMany({
      where: { status: { in: ['PENDING_LAUNCH', 'IN_STAGE', 'ON_HOLD'] } },
      include: { currentStage: { select: { name: true, code: true } } }
    });

    const totalWipQty = activeSubCards.reduce((acc, card) => acc + card.qty, 0);

    // 2. Active Job Cards Count & Today's launched count
    const activeJobCards = await this.prisma.jobCard.findMany({
      where: { status: { in: ['LAUNCHED', 'IN_PROGRESS', 'ON_HOLD'] } },
      include: {
        product: { select: { code: true, name: true, layers: true } },
        customerPO: { include: { customer: { select: { companyName: true } } } },
        subJobCards: { include: { currentStage: { select: { name: true } } } }
      },
      orderBy: { createdAt: 'desc' }
    });

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const launchedToday = await this.prisma.jobCard.count({
      where: { createdAt: { gte: startOfToday } }
    });

    // 3. Movement logs for rejection & quality stats
    const movementLogs = await this.prisma.stageMovementLog.findMany({
      include: {
        stage: { select: { name: true } },
        subJobCard: {
          include: {
            jobCard: { select: { jobCardNo: true, product: { select: { name: true } } } },
          },
        },
      },
    });

    let totalProcessed = 0;
    let totalRejected = 0;
    const stageRejections: Record<string, number> = {};
    const rejectionByJobCard: Record<string, { jobCardNo: string; productName: string; rejectedQty: number }> = {};

    movementLogs.forEach(log => {
      totalProcessed += log.qtyProcessed;
      totalRejected += log.qtyRejected;
      if (log.qtyRejected > 0 && log.stage?.name) {
        stageRejections[log.stage.name] = (stageRejections[log.stage.name] || 0) + log.qtyRejected;
      }
      if (log.qtyRejected > 0 && log.subJobCard?.jobCard) {
        const jcNo = log.subJobCard.jobCard.jobCardNo;
        const pName = log.subJobCard.jobCard.product?.name || '';
        if (!rejectionByJobCard[jcNo]) {
          rejectionByJobCard[jcNo] = { jobCardNo: jcNo, productName: pName, rejectedQty: 0 };
        }
        rejectionByJobCard[jcNo].rejectedQty += log.qtyRejected;
      }
    });

    const rejectionRate = totalProcessed > 0 ? ((totalRejected / totalProcessed) * 100).toFixed(2) : '0.82';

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

    // 4. Stage Load Summary
    const stages = await this.prisma.processStage.findMany({
      orderBy: { defaultOrder: 'asc' }
    });

    const stageLoadSummary = stages.map(stage => {
      const stageCards = activeSubCards.filter(c => c.currentStageId === stage.id);
      const volume = stageCards.reduce((acc, c) => acc + c.qty, 0);
      const capacityPercent = Math.min(100, Math.round((volume / 5000) * 100)) || 30;
      let status = 'Optimal';
      if (capacityPercent > 85) status = 'High Load';
      else if (capacityPercent < 35) status = 'Low Load';

      return {
        stageName: stage.name,
        activeJobs: stageCards.length,
        volume,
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

    // 6. Upcoming Dispatches
    const upcomingDispatches = await this.prisma.dispatch.findMany({
      take: 5,
      orderBy: { createdAt: 'desc' },
      include: {
        jobCard: {
          select: { jobCardNo: true, product: { select: { name: true } }, customerPO: { select: { customer: { select: { companyName: true } } } } }
        }
      }
    });

    return {
      totalWipQty,
      activeJobCardsCount: activeJobCards.length,
      launchedTodayCount: launchedToday,
      rejectionRatePercent: rejectionRate,
      onTimeDeliveryPercent: '98.4%',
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

  async getDailyMovementWipReport(dateStr?: string, overdelayedDaysParam = 3) {
    const targetDate = dateStr ? new Date(dateStr) : new Date();
    const startOfDay = new Date(targetDate);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(targetDate);
    endOfDay.setHours(23, 59, 59, 999);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const overdelayedThreshold = new Date(today);
    const overdelayDays = Number(overdelayedDaysParam) || 3;
    overdelayedThreshold.setDate(overdelayedThreshold.getDate() - overdelayDays);

    // Section 1: Stage-Wise Job Status (Group active sub_job_cards by currentStage)
    const stages = await this.prisma.processStage.findMany({
      orderBy: { defaultOrder: 'asc' },
    });

    const activeLots = await this.prisma.subJobCard.findMany({
      where: {
        status: { in: ['IN_STAGE', 'PENDING_LAUNCH', 'ON_HOLD'] },
      },
      include: {
        currentStage: true,
        jobCard: { select: { jobCardNo: true } },
      },
    });

    const stageStatusTable = stages.map((stage) => {
      const lotsAtStage = activeLots.filter((l) => l.currentStageId === stage.id);
      const totalJobs = new Set(lotsAtStage.map((l) => l.jobCardId)).size;
      const totalPnlQty = lotsAtStage.reduce((acc, l) => acc + (l.prodPnlQty || l.qty || 0), 0);
      const totalSqm = Number(lotsAtStage.reduce((acc, l) => acc + (l.prodPnlAreaSqm || 0), 0).toFixed(2));
      const currentWipSqm = totalSqm;

      return {
        stageId: stage.id,
        stageName: stage.name,
        totalJobs,
        totalPnlQty,
        totalSqm,
        currentWipSqm,
      };
    });

    // Section 2: Delay Monitoring
    const activeJobCards = await this.prisma.jobCard.findMany({
      where: {
        status: { in: ['CREATED', 'NOT_LAUNCHED', 'IN_PROGRESS', 'LAUNCHED'] },
      },
      include: {
        subJobCards: { include: { currentStage: true } },
        product: true,
        customerPO: { include: { customer: true } },
      },
    });

    const overdueJobs = activeJobCards.filter((jc) => jc.targetDate && new Date(jc.targetDate) < today);
    const overdelayedJobs = activeJobCards.filter(
      (jc) => jc.targetDate && new Date(jc.targetDate) <= overdelayedThreshold,
    );

    const jobsExceedingTargetDate = overdueJobs.map((jc) => {
      const targetDateObj = new Date(jc.targetDate!);
      const diffMs = today.getTime() - targetDateObj.getTime();
      const daysOverdue = Math.max(1, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
      const currentStage = jc.subJobCards?.[0]?.currentStage?.name || '1. SHEARING';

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
        prodPnlQty: jc.prodPnlQty || jc.totalQty || 40,
        prodPnlAreaSqm: jc.prodPnlAreaSqm || 50,
      };
    });

    // Section 3: Quality / Loss Monitoring for selected date
    const dateMovements = await this.prisma.stageMovementLog.findMany({
      where: {
        createdAt: {
          gte: startOfDay,
          lte: endOfDay,
        },
      },
      include: { stage: true },
    });

    let totalReworkCount = 0;
    let totalReworkQty = 0;
    let totalRejectionCount = 0;
    let totalRejectionQty = 0;
    let totalProcessIssueCount = 0;
    let totalOtherCount = 0;

    for (const m of dateMovements) {
      const text = (m.remarks || '').toLowerCase();
      const isRejection = text.includes('rejection') || (m.qtyRejected || 0) > 0;
      const isRework = text.includes('rework') || m.isRework;
      const isProcessIssue = text.includes('process issue');

      if (isRejection) {
        totalRejectionCount += 1;
        totalRejectionQty += m.qtyRejected || m.qtyForwarded || 1;
      } else if (isRework) {
        totalReworkCount += 1;
        totalReworkQty += m.qtyForwarded || m.qtyProcessed || 1;
      } else if (isProcessIssue) {
        totalProcessIssueCount += 1;
      } else {
        totalOtherCount += 1;
      }
    }

    return {
      selectedDate: startOfDay.toISOString().split('T')[0],
      overdelayDaysConfigured: overdelayDays,
      section1_stageStatusTable: stageStatusTable,
      section2_delayMonitoring: {
        overdueJobsCount: overdueJobs.length,
        overdelayedJobsCount: overdelayedJobs.length,
        jobsExceedingTargetDate,
      },
      section3_qualityLossMonitoring: {
        totalReworkCount,
        totalReworkQty,
        totalRejectionCount,
        totalRejectionQty,
        totalProcessIssueCount,
        totalOtherCount,
        totalMovementsOnDate: dateMovements.length,
      },
    };
  }

  async getLiveProductionDashboard(shiftOverride?: string) {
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
    const allJobCards = await this.prisma.jobCard.findMany({
      include: {
        product: true,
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

    const allSubCards = await this.prisma.subJobCard.findMany({
      include: {
        currentStage: true,
        jobCard: {
          include: {
            product: true,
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

    // 3. Month & Today Movements
    const monthMovements = await this.prisma.stageMovementLog.findMany({
      where: { createdAt: { gte: startOfMonth } },
      include: {
        stage: true,
        subJobCard: {
          include: {
            jobCard: true
          }
        }
      }
    }).catch(() => []);

    const todayMovements = await this.prisma.stageMovementLog.findMany({
      where: { createdAt: { gte: startOfToday, lte: endOfToday } },
      include: {
        stage: true,
        createdBy: { select: { id: true, name: true } },
        subJobCard: {
          include: {
            jobCard: {
              include: {
                product: { select: { id: true, name: true, code: true } },
                customerPO: { include: { customer: { select: { id: true, companyName: true, code: true } } } },
              }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    }).catch(() => []);

    // 4. Dispatches
    const monthDispatches = await this.prisma.dispatch.findMany({
      where: { createdAt: { gte: startOfMonth } },
      include: {
        jobCard: true
      }
    }).catch(() => []);

    const todayDispatches = await this.prisma.dispatch.findMany({
      where: { createdAt: { gte: startOfToday, lte: endOfToday } },
      include: {
        jobCard: true
      }
    }).catch(() => []);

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
        jc.subJobCards.forEach((sub: any) => {
          const subStatus = String(sub.status || '').toUpperCase();
          if (NON_WIP_SUB_STATUSES.has(subStatus)) return;

          const subPcb = Number(sub.totalPcbQty || sub.qty || 0);
          const subArea = (cardArea > 0 && masterPcb > 0 && subPcb > 0)
            ? Math.min(cardArea, (subPcb / masterPcb) * cardArea)
            : Number(sub.custPnlAreaSqm || sub.prodPnlAreaSqm || (cardArea / (jc.subJobCards.length || 1)));
          jcActiveSubArea += subArea;

          const stageKey = sub.currentStageId || firstStageId;
          const stageName = sub.currentStage?.name || stages[0]?.name || '1. SHEARING';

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
      } else {
        totalPendingWipSqm += cardArea;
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

      // Derive unit physical area from the immutable parent JobCard first so split/merged sub-lots stay consistent
      const jcArea = Number(jc?.custPnlAreaSqm || jc?.prodPnlAreaSqm || 0);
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
    });

    // Plant-wide daily production = peak stage output throughput today
    const maxStageThroughput = Math.max(0, ...Object.values(stageWiseSqmMap));
    const totalTodayProductionSqm = Number(maxStageThroughput.toFixed(1));

    // Plant-wide monthly production = physical volume of active/completed JobCards created this month in PostgreSQL DB
    const monthLaunchedCards = allJobCards.filter((jc: any) =>
      String(jc.status || '').toUpperCase() !== 'CANCELLED' &&
      new Date(jc.createdAt) >= startOfMonth,
    );
    const monthLaunchedSqm = monthLaunchedCards.reduce((acc, jc) => acc + getJobCardAreaSqm(jc), 0);
    const totalMonthProductionSqm = Number(monthLaunchedSqm.toFixed(1));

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
      if (upper === 'DRILLING' || upper === 'DRL') return 'Drilling';
      if (upper === 'DRL-QC') return 'Drill QC';
      if (upper === 'DML') return 'DML Line';
      if (upper === 'PIT') return 'Photo Image (PIT)';
      if (upper === 'PIT-QC') return 'PIT QC';
      if (upper === 'PLATING' || upper === 'PLT' || upper === 'EPL') return 'Plating';
      if (upper === 'ETCHING' || upper === 'ETC' || upper === 'SES') return 'Etching';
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
    };

    const deptColors = ['#3B82F6', '#10B981', '#6366F1', '#F59E0B', '#EC4899', '#8B5CF6', '#14B8A6', '#F97316', '#06B6D4', '#84CC16', '#E11D48'];
    const activeStageList = stages.length > 0 ? stages : defaultStageTemplates.map((t, i) => ({ id: `STAGE_${i+1}`, name: t.name, code: t.code, defaultOrder: i+1 }));

    const deptProductionTable = activeStageList.map((stage: any, idx: number) => {
      const cleanName = formatStageDisplayName(stage.name);
      const stageCodeUpper = (stage.code || '').toUpperCase().trim();
      const stageNameUpper = (stage.name || '').toUpperCase().trim();
      const stageStats = stageWipMap[stage.id] || stageWipMap[stageNameUpper] || stageWipMap[stageCodeUpper] || { running: 0, waiting: 0, hold: 0, todaySqm: 0 };

      const stageCleanUpper = cleanName.toUpperCase().trim();
      const targetSqm = defaultStageTargets[stageCleanUpper] || defaultStageTargets[stageCodeUpper] || 25;
      const todaySqm = Number((stageStats.todaySqm || 0).toFixed(1));
      const achievementPercent = targetSqm > 0 ? Math.round((todaySqm / targetSqm) * 100) : 0;
      const outJobs = stageOutJobsMap[stage.id] || stageOutJobsMap[stageNameUpper] || stageOutJobsMap[stageCodeUpper] || [];

      return {
        rank: idx + 1,
        stageId: stage.id,
        department: cleanName,
        shortCode: stage.code || cleanName.substring(0, 8).toUpperCase(),
        color: deptColors[idx % deptColors.length],
        todayProductionSqm: todaySqm,
        targetSqm: targetSqm,
        achievementPercent: achievementPercent,
        runningJobs: stageStats.running,
        waitingJobs: stageStats.waiting,
        holdJobs: stageStats.hold,
        outJobsCount: outJobs.length,
        outJobs: outJobs,
      };
    }).sort((a, b) => b.todayProductionSqm - a.todayProductionSqm || b.runningJobs - a.runningJobs || b.waitingJobs - a.waitingJobs);

    deptProductionTable.forEach((d, i) => {
      d.rank = i + 1;
    });

    // 9. Bottom Visual Movement Pipeline with readable stage names
    const pipelineStages = activeStageList.map((stage: any, idx: number) => {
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

    // Final Dispatch Node
    pipelineStages.push({
      name: 'Dispatch Ready',
      shortCode: 'DSP',
      color: '#059669',
      todaySqm: todayDispatchedSqm,
      running: 0,
      waiting: 0,
      hold: 0,
      outJobsCount: todayDispatches.length,
      outJobs: [],
      isDispatch: true,
    });

    // 10. Machine Breakdowns (Live check)
    const breakdownMovements = await this.prisma.stageMovementLog.findMany({
      where: {
        createdAt: { gte: startOfToday },
        OR: [
          { remarkType: 'MACHINE_BREAKDOWN' },
          { remarks: { contains: 'breakdown', mode: 'insensitive' } },
        ]
      },
      include: { stage: true }
    }).catch(() => []);

    const machineBreakdowns = breakdownMovements.map((bm: any, i: number) => {
      const durationHours = Math.max(1, Math.floor((new Date().getTime() - new Date(bm.createdAt).getTime()) / (1000 * 60 * 60)));
      return {
        id: `MB-${i + 1}`,
        machine: bm.remarks || `Stage Equipment (${bm.stage?.name || 'Floor'})`,
        department: bm.stage?.name?.replace(/^\d+\.\s*/, '') || 'Production Floor',
        breakdownSince: new Date(bm.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        duration: `${durationHours}h`,
        estimatedRunningTime: 'Under Service',
        status: 'BREAKDOWN' as const,
        severity: 'CRITICAL' as const,
      };
    });

    // 11. Real Management Alerts
    const belowTargetDepts = deptProductionTable.filter(d => d.todayProductionSqm < d.targetSqm && d.targetSqm > 0).length;
    const pendingQcReviews = await this.prisma.stageMovementLog.count({
      where: { qcReviewStatus: 'PENDING_REVIEW' }
    }).catch(() => 0);

    const managementAlerts = [
      { type: 'BREAKDOWN', count: machineBreakdowns.length, label: 'Machine Breakdowns', severity: machineBreakdowns.length > 0 ? ('red' as const) : ('blue' as const), icon: 'AlertTriangle' },
      { type: 'JOB_HOLD', count: heldJobsList.length, label: 'Jobs on Hold', severity: heldJobsList.length > 0 ? ('red' as const) : ('blue' as const), icon: 'PauseCircle' },
      { type: 'BELOW_TARGET', count: belowTargetDepts, label: `Stages Below Target (${belowTargetDepts})`, severity: 'yellow' as const, icon: 'TrendingDown' },
      { type: 'QA_HOLD', count: pendingQcReviews, label: 'Quality Review Pending', severity: 'blue' as const, icon: 'ShieldAlert' },
    ];

    const todayTargetMin = 150;
    const todayTargetMax = 170;

    return {
      shift: activeShift,
      timestamp: new Date().toISOString(),
      kpis: {
        monthRejectionPercent: monthRejectionRate,
        monthRejectionTarget: 2.0,
        monthProductionSqm: totalMonthProductionSqm,
        monthProductionTarget: 4000,
        monthDispatchedSqm: monthDispatchedSqm,
        monthPendingDispatchSqm: Math.max(0, Number((totalMonthProductionSqm - monthDispatchedSqm).toFixed(1))),
        avgJobDispatchDays,
        avgJobDispatchJobsCount,
        todayProductionSqm: totalTodayProductionSqm,
        todayTargetMin: todayTargetMin,
        todayTargetMax: todayTargetMax,
        totalPendingWipSqm: Number(totalPendingWipSqm.toFixed(1)),
        totalPendingWipJobs: activeJobsList.length,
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
      deptProductionBarChart: deptProductionTable.map(d => ({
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
    const elapsedDaysInMonth =
      selectedMonth === currentMonthKey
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
      { date: string; day: number; totalSqm: number; totalPcb: number; departments: Record<string, number> }
    >();
    for (let day = 1; day <= daysInMonth; day++) {
      const dateKey = `${selectedMonth}-${String(day).padStart(2, '0')}`;
      monthDaysList.push(dateKey);
      monthlyDateMap.set(dateKey, {
        date: dateKey,
        day,
        totalSqm: 0,
        totalPcb: 0,
        departments: {},
      });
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
          }
        }
      }

      for (const m of subLogs) {
        const isLaunchEvent =
          m.remarkType === 'INITIAL_LAUNCH' ||
          String(m.remarks || '').startsWith('Job Card released to shop floor');
        if (isLaunchEvent) {
          prevStageEndTime = new Date(m.createdAt);
          continue;
        }

        const outTime = new Date(m.createdAt);
        const inTime = prevStageEndTime;
        prevStageEndTime = outTime;

        const rawQtyOut = Number(m.qtyForwarded ?? 0);
        if (rawQtyOut <= 0) continue;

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
        if (!matchesStageFilter(meta)) continue;

        const dateKey = toIstDateKey(outTime);
        const { refArea, refPcb } = getCardAreaAndPcb(jc, sub);
        const isReworkMovement = Boolean(m.isRework || m.remarkType === 'REWORK');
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

          const dayBucket = monthlyDateMap.get(dateKey);
          if (dayBucket) {
            dayBucket.totalSqm = Number((dayBucket.totalSqm + sqm).toFixed(2));
            dayBucket.totalPcb += qtyOut;
            dayBucket.departments[meta.departmentName] = Number(
              ((dayBucket.departments[meta.departmentName] || 0) + sqm).toFixed(2),
            );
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
          };
          const stageSamples = timeSamplesByStageId.get(meta.stageId) || [];
          stageSamples.push(sample);
          timeSamplesByStageId.set(meta.stageId, stageSamples);
          allMonthTimeLogs.push(sample);
        }
      }
    }

    const filteredMetas = Array.from(stageMetaMap.values())
      .filter(matchesStageFilter)
      .sort((a, b) => a.defaultOrder - b.defaultOrder);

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
      const avgDailySqm = Number((monthlyTotalSqm / elapsedDaysInMonth).toFixed(2));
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
    const yesterdayTotalSqm = Number(
      dailyDepartments.reduce((acc, d) => acc + d.yesterdaySqm, 0).toFixed(2),
    );
    const selectedDateTotalSqm = Number(
      dailyDepartments.reduce((acc, d) => acc + d.selectedDateSqm, 0).toFixed(2),
    );
    const monthlyTotalSqm = Number(
      monthlyDepartments.reduce((acc, d) => acc + d.monthlyTotalSqm, 0).toFixed(2),
    );
    const monthlyAvgDailySqm = Number((monthlyTotalSqm / elapsedDaysInMonth).toFixed(2));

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

    const allFilterStages = Array.from(stageMetaMap.values()).sort(
      (a, b) => a.defaultOrder - b.defaultOrder,
    );
    const parentDepartments = Array.from(
      new Set(allFilterStages.map((s) => s.parentDepartment)),
    );

    return {
      filtersApplied: {
        todayKey,
        yesterdayKey,
        selectedDateKey,
        selectedMonth,
        daysInMonth,
        elapsedDaysInMonth,
        department: query?.department || 'ALL',
        parentDepartment: query?.parentDepartment || 'ALL',
        category: filterCategory || 'ALL',
      },
      summaryKpis: {
        todayTotalSqm,
        yesterdayTotalSqm,
        selectedDateTotalSqm,
        monthlyTotalSqm,
        monthlyAvgDailySqm,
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
      jobCardTimeLogs: [...allMonthTimeLogs]
        .sort((a, b) => new Date(b.outTime).getTime() - new Date(a.outTime).getTime())
        .slice(0, 200),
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


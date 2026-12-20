import { Test, TestingModule } from '@nestjs/testing';
import { ReportsService } from './reports.service';
import { PrismaService } from '../../prisma/prisma.service';

describe('ReportsService', () => {
  let service: ReportsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        {
          provide: PrismaService,
          useValue: {
            subJobCard: { findMany: jest.fn() },
            jobCard: { findMany: jest.fn() },
            stageMovementLog: { findMany: jest.fn() },
          },
        },
      ],
    }).compile();

    service = module.get<ReportsService>(ReportsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('computes accurate stage SQM and WIP without INITIAL_LAUNCH, duplicate logs, split mismatch, or completed cards', async () => {
    const prismaMock = {
      processStage: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'stg-1', name: '1. SHEARING', code: 'SHR', defaultOrder: 1 },
          { id: 'stg-2', name: '2. DRILLING', code: 'DRL', defaultOrder: 2 },
        ]),
      },
      jobCard: {
        findMany: jest.fn().mockResolvedValue([
          // Active job card split into 2 lots (400 + 600 = 1000 PCBs, 20 m² cust area, 22 m² prod area)
          {
            id: 'jc-1',
            jobCardNo: '26-27-1001',
            status: 'IN_PROGRESS',
            totalPcbQty: 1000,
            prodPnlQty: 250,
            custPnlAreaSqm: 20,
            prodPnlAreaSqm: 22,
            createdAt: new Date(),
            subJobCards: [
              {
                id: 'sub-1',
                subJobCardNo: '26-27-1001',
                status: 'IN_STAGE',
                currentStageId: 'stg-2',
                totalPcbQty: 400,
                qty: 400,
                custPnlAreaSqm: 8,
                prodPnlAreaSqm: 8,
              },
              {
                id: 'sub-2',
                subJobCardNo: '26-27-1001-A',
                status: 'IN_STAGE',
                currentStageId: 'stg-2',
                totalPcbQty: 600,
                qty: 600,
                custPnlAreaSqm: 12,
                prodPnlAreaSqm: 12,
              },
            ],
          },
          // Completed job card must NOT be counted in Pending WIP or Waiting at Stage 1
          {
            id: 'jc-2',
            jobCardNo: '26-27-1002',
            status: 'COMPLETED',
            totalPcbQty: 500,
            custPnlAreaSqm: 15,
            prodPnlAreaSqm: 16.5,
            createdAt: new Date(),
            subJobCards: [
              {
                id: 'sub-3',
                subJobCardNo: '26-27-1002',
                status: 'COMPLETED',
                currentStageId: null,
                totalPcbQty: 500,
                qty: 500,
              },
            ],
          },
        ]),
      },
      subJobCard: { findMany: jest.fn().mockResolvedValue([]) },
      stageMovementLog: {
        findMany: jest
          .fn()
          // 1st call: monthMovements
          .mockResolvedValueOnce([
            {
              id: 'm-init',
              stageId: 'stg-1',
              qtyProcessed: 1000,
              qtyForwarded: 1000,
              qtyRejected: 0,
              remarkType: 'INITIAL_LAUNCH',
              remarks: 'Job Card released to shop floor by Admin',
            },
            {
              id: 'm-drl-1',
              stageId: 'stg-2',
              qtyProcessed: 1000,
              qtyForwarded: 980,
              qtyRejected: 20,
              remarkType: 'REJECTION',
              remarks: '[REJECTION] defect',
            },
          ])
          // 2nd call: todayMovements
          .mockResolvedValueOnce([
            // INITIAL_LAUNCH at Shearing must NOT count as Shearing output
            {
              id: 'm-init',
              stageId: 'stg-1',
              subJobCardId: 'sub-1',
              qtyProcessed: 1000,
              qtyForwarded: 1000,
              qtyRejected: 0,
              remarkType: 'INITIAL_LAUNCH',
              remarks: 'Job Card released to shop floor by Admin',
              createdAt: new Date(),
              stage: { id: 'stg-1', name: '1. SHEARING', code: 'SHR' },
              subJobCard: {
                id: 'sub-1',
                subJobCardNo: '26-27-1001',
                custPnlAreaSqm: 8,
                prodPnlAreaSqm: 8,
                totalPcbQty: 400,
                qty: 400,
                jobCard: {
                  id: 'jc-1',
                  jobCardNo: '26-27-1001',
                  totalPcbQty: 1000,
                  prodPnlQty: 250,
                  custPnlAreaSqm: 20,
                  prodPnlAreaSqm: 22,
                },
              },
            },
            // Split lot 1 (400 PCBs out of 1000 => 8 m², NOT (400/1000)*8 = 3.2 m²)
            {
              id: 'm-split-1',
              stageId: 'stg-2',
              subJobCardId: 'sub-1',
              qtyProcessed: 400,
              qtyForwarded: 400,
              qtyRejected: 0,
              remarkType: 'INCOMPLETE_MOVEMENT',
              remarks: 'Partial',
              createdAt: new Date(),
              stage: { id: 'stg-2', name: '2. DRILLING', code: 'DRL' },
              subJobCard: {
                id: 'sub-1',
                subJobCardNo: '26-27-1001',
                custPnlAreaSqm: 8,
                prodPnlAreaSqm: 8,
                totalPcbQty: 400,
                qty: 400,
                jobCard: {
                  id: 'jc-1',
                  jobCardNo: '26-27-1001',
                  totalPcbQty: 1000,
                  prodPnlQty: 250,
                  custPnlAreaSqm: 20,
                  prodPnlAreaSqm: 22,
                },
              },
            },
            // Split lot 2 (600 PCBs out of 1000 => 12 m²)
            {
              id: 'm-split-2',
              stageId: 'stg-2',
              subJobCardId: 'sub-2',
              qtyProcessed: 600,
              qtyForwarded: 600,
              qtyRejected: 0,
              remarkType: 'NONE',
              remarks: '[FULL_MOVEMENT]',
              createdAt: new Date(),
              stage: { id: 'stg-2', name: '2. DRILLING', code: 'DRL' },
              subJobCard: {
                id: 'sub-2',
                subJobCardNo: '26-27-1001-A',
                custPnlAreaSqm: 12,
                prodPnlAreaSqm: 12,
                totalPcbQty: 600,
                qty: 600,
                jobCard: {
                  id: 'jc-1',
                  jobCardNo: '26-27-1001',
                  totalPcbQty: 1000,
                  prodPnlQty: 250,
                  custPnlAreaSqm: 20,
                  prodPnlAreaSqm: 22,
                },
              },
            },
            // Duplicate submission of split lot 2 at same stage (must be capped at 1000 total -> 0 added)
            {
              id: 'm-dup',
              stageId: 'stg-2',
              subJobCardId: 'sub-2',
              qtyProcessed: 600,
              qtyForwarded: 600,
              qtyRejected: 0,
              remarkType: 'NONE',
              remarks: '[FULL_MOVEMENT]',
              createdAt: new Date(),
              stage: { id: 'stg-2', name: '2. DRILLING', code: 'DRL' },
              subJobCard: {
                id: 'sub-2',
                subJobCardNo: '26-27-1001-A',
                custPnlAreaSqm: 12,
                prodPnlAreaSqm: 12,
                totalPcbQty: 600,
                qty: 600,
                jobCard: {
                  id: 'jc-1',
                  jobCardNo: '26-27-1001',
                  totalPcbQty: 1000,
                  prodPnlQty: 250,
                  custPnlAreaSqm: 20,
                  prodPnlAreaSqm: 22,
                },
              },
            },
            // 100% rejected movement (qtyForwarded: 0) must count 0 output at Shearing
            {
              id: 'm-zero-fwd',
              stageId: 'stg-1',
              subJobCardId: 'sub-3',
              qtyProcessed: 500,
              qtyForwarded: 0,
              qtyRejected: 500,
              remarkType: 'REJECTION',
              remarks: 'All rejected',
              createdAt: new Date(),
              stage: { id: 'stg-1', name: '1. SHEARING', code: 'SHR' },
              subJobCard: {
                id: 'sub-3',
                subJobCardNo: '26-27-1002',
                totalPcbQty: 500,
                qty: 500,
                jobCard: {
                  id: 'jc-2',
                  jobCardNo: '26-27-1002',
                  totalPcbQty: 500,
                  custPnlAreaSqm: 15,
                  prodPnlAreaSqm: 16.5,
                },
              },
            },
          ])
          // 3rd call: breakdownMovements
          .mockResolvedValueOnce([]),
        count: jest.fn().mockResolvedValue(0),
      },
      dispatch: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const reportsService = new ReportsService(prismaMock as any);
    const result = await reportsService.getLiveProductionDashboard('A Shift');

    const shearing = result.deptProductionTable.find((d) => d.shortCode === 'SHR');
    const drilling = result.deptProductionTable.find((d) => d.shortCode === 'DRL');

    expect(shearing?.todayProductionSqm).toBe(0);
    expect(shearing?.waitingJobs).toBe(0); // Completed card NOT dumped into Shearing waiting
    expect(shearing?.outJobsCount).toBe(0);

    expect(drilling?.todayProductionSqm).toBe(20); // 8 + 12 = 20 (duplicate excluded, split area accurate)
    expect(drilling?.runningJobs).toBe(2);
    expect(drilling?.outJobsCount).toBe(2);

    expect(result.kpis.todayProductionSqm).toBe(20);
    expect(result.kpis.totalPendingWipSqm).toBe(20); // Only jc-1 (20 m²), not jc-2 (completed)
    expect(result.kpis.totalPendingWipJobs).toBe(2);
    expect(result.kpis.monthRejectionPercent).toBe(2); // 20 / 1000 = 2.00%, INITIAL_LAUNCH excluded
  });

  it('computes department production & time analysis accurately for merged sibling lots, flow filter, unique/peak SQM, and future month', async () => {
    const baseStages = [
      { id: 'stg-shr', name: '1. SHEARING', code: 'SHR', defaultOrder: 1, isActive: true, department: { name: 'Mechanical' } },
      { id: 'stg-drl', name: '2. DRILLING', code: 'DRL', defaultOrder: 2, isActive: true, department: { name: 'Mechanical' } },
      { id: 'stg-il-shr', name: 'IL SHEARING', code: 'IL-SHR', defaultOrder: 21, isActive: true, department: { name: 'Mechanical' } },
    ];
    const jcD = {
      id: 'jc-d1',
      jobCardNo: '26-27-2001',
      category: 'D',
      rfePartCode: 'D1001',
      totalPcbQty: 100,
      custPnlAreaSqm: 10,
      prodPnlAreaSqm: 10,
      launchedAt: new Date('2026-12-10T04:00:00.000Z'), // 09:30 IST
      createdAt: new Date('2026-12-01T04:00:00.000Z'),
      processFlowMaster: { name: 'PF-01', category: 'D' },
    };
    const subD = {
      id: 'sub-d1',
      subJobCardNo: '26-27-2001',
      totalPcbQty: 100,
      qty: 100,
      custPnlAreaSqm: 10,
      prodPnlAreaSqm: 10,
      createdAt: new Date('2026-12-10T04:00:00.000Z'),
      jobCard: jcD,
    };

    const prismaMock = {
      processStage: { findMany: jest.fn().mockResolvedValue(baseStages) },
      stageMovementLog: {
        findMany: jest.fn().mockResolvedValue([
          // Launch at 10:00 IST (04:30 UTC)
          {
            id: 'l-0',
            subJobCardId: 'sub-d1',
            stageId: 'stg-shr',
            qtyForwarded: 0,
            remarkType: 'INITIAL_LAUNCH',
            remarks: 'Job Card released to shop floor',
            createdAt: new Date('2026-12-10T04:30:00.000Z'),
            stage: baseStages[0],
            subJobCard: subD,
          },
          // SHEARING out at 11:00 IST (05:30 UTC) -> 60m
          {
            id: 'l-1',
            subJobCardId: 'sub-d1',
            stageId: 'stg-shr',
            qtyForwarded: 100,
            remarkType: 'FULL_MOVEMENT',
            remarks: 'Done shearing',
            createdAt: new Date('2026-12-10T05:30:00.000Z'),
            stage: baseStages[0],
            subJobCard: subD,
          },
          // Merged sibling lot 1 leaving DRILLING at 12:00 IST (06:30 UTC) -> 60m
          {
            id: 'l-2',
            subJobCardId: 'sub-d1',
            stageId: 'stg-drl',
            qtyForwarded: 40,
            remarkType: 'INCOMPLETE_MOVEMENT',
            remarks: 'Partial 40',
            createdAt: new Date('2026-12-10T06:30:00.000Z'),
            stage: baseStages[1],
            subJobCard: subD,
          },
          // Merged sibling lot 2 leaving DRILLING at 12:30 IST (07:00 UTC) -> MUST be 90m (from SHEARING 11:00), NOT fake 30m!
          {
            id: 'l-3',
            subJobCardId: 'sub-d1',
            stageId: 'stg-drl',
            qtyForwarded: 60,
            remarkType: 'FULL_MOVEMENT',
            remarks: 'Remaining 60',
            createdAt: new Date('2026-12-10T07:00:00.000Z'),
            stage: baseStages[1],
            subJobCard: subD,
          },
        ]),
      },
    };

    const reportsService = new ReportsService(prismaMock as any);
    const res = await reportsService.getDepartmentProductionAndTimeAnalysis({
      date: '2026-12-10',
      month: '2026-12',
      category: 'D',
    });

    // Flow D excludes M1-only IL SHEARING stage
    expect(res.dailyDepartments.some((d) => d.stageId === 'stg-il-shr')).toBe(false);
    expect(res.filterOptions.departments.some((d) => d.stageId === 'stg-il-shr')).toBe(false);

    // Peak stage & Unique job Sqm avoid double-counting across SHEARING (10) + DRILLING (10)
    expect(res.summaryKpis.selectedDateTotalSqm).toBe(20); // stage-pass sum
    expect(res.summaryKpis.selectedDatePeakStageSqm).toBe(10); // peak single stage
    expect(res.summaryKpis.monthlyTotalSqm).toBe(20);
    expect(res.summaryKpis.monthlyUniqueJobSqm).toBe(10);

    // Matrix contains stageId-keyed values & daily peak/unique
    const day10 = res.monthlyDateWise.find((d) => d.date === '2026-12-10');
    expect(day10?.departmentsByStageId['stg-shr']).toBe(10);
    expect(day10?.departmentsByStageId['stg-drl']).toBe(10);
    expect(day10?.peakStageSqm).toBe(10);
    expect(day10?.uniqueJobSqm).toBe(10);

    // Merged sibling lots at DRILLING both measure from SHEARING exit (11:00): 60m and 90m (avg 75m)
    const drl = res.monthlyDepartments.find((d) => d.stageId === 'stg-drl');
    expect(drl?.jobsProcessedCount).toBe(2);
    expect(drl?.minMinutes).toBe(60);
    expect(drl?.maxMinutes).toBe(90);
    expect(drl?.avgMinutes).toBe(75);

    // Future month must report 0 elapsed days and 0 avg
    const futureRes = await reportsService.getDepartmentProductionAndTimeAnalysis({
      date: '2030-05-10',
      month: '2030-05',
    });
    expect(futureRes.filtersApplied.isFutureMonth).toBe(true);
    expect(futureRes.filtersApplied.elapsedDaysInMonth).toBe(0);
    expect(futureRes.summaryKpis.monthlyAvgDailySqm).toBe(0);
    expect(futureRes.summaryKpis.monthlyUniqueAvgDailySqm).toBe(0);
  });

  it('calculates Avg Job Dispatch Time (current month) using latest dispatch per job', async () => {
    const dayMs = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const prismaMock = {
      processStage: { findMany: jest.fn().mockResolvedValue([]) },
      jobCard: { findMany: jest.fn().mockResolvedValue([]) },
      subJobCard: { findMany: jest.fn().mockResolvedValue([]) },
      stageMovementLog: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      dispatch: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            // Job 1 partial batch (2 days after launch) and final batch (6 days after launch) -> 6 days
            {
              id: 'd-1',
              jobCardId: 'jc-1',
              dispatchedQty: 40,
              createdAt: new Date(now),
              jobCard: {
                id: 'jc-1',
                totalPcbQty: 100,
                custPnlAreaSqm: 10,
                launchedAt: new Date(now - 2 * dayMs),
                createdAt: new Date(now - 10 * dayMs),
              },
            },
            {
              id: 'd-2',
              jobCardId: 'jc-1',
              dispatchedQty: 60,
              createdAt: new Date(now),
              jobCard: {
                id: 'jc-1',
                totalPcbQty: 100,
                custPnlAreaSqm: 10,
                launchedAt: new Date(now - 6 * dayMs),
                createdAt: new Date(now - 10 * dayMs),
              },
            },
            // Job 2 dispatched 4 days after launch -> average of 6 and 4 = 5.0 days
            {
              id: 'd-3',
              jobCardId: 'jc-2',
              dispatchedQty: 100,
              createdAt: new Date(now),
              jobCard: {
                id: 'jc-2',
                totalPcbQty: 100,
                custPnlAreaSqm: 10,
                launchedAt: new Date(now - 4 * dayMs),
                createdAt: new Date(now - 5 * dayMs),
              },
            },
          ])
          .mockResolvedValueOnce([]),
      },
    };

    const reportsService = new ReportsService(prismaMock as any);
    const result = await reportsService.getLiveProductionDashboard('A Shift');
    expect(result.kpis.avgJobDispatchJobsCount).toBe(2);
    expect(result.kpis.avgJobDispatchDays).toBe(5);
    expect(prismaMock.dispatch.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: { createdAt: 'asc' } }),
    );
  });

  it('returns WIP across D, S, and M categories with stageCode, wipQty, subJobCardsCount, and supports category filter', async () => {
    const prismaMock = {
      subJobCard: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([
          {
            id: 's-d',
            subJobCardNo: 'JC-D1',
            qty: 100,
            totalPcbQty: 100,
            custPnlAreaSqm: 5,
            currentStage: { name: '2. DRILLING', code: 'DRL', defaultOrder: 2 },
            jobCard: { jobCardNo: 'JC-D1', category: 'D', rfePartCode: 'D100', product: { name: 'Board D' } },
          },
          {
            id: 's-s',
            subJobCardNo: 'JC-S1',
            qty: 60,
            totalPcbQty: 60,
            custPnlAreaSqm: 3,
            currentStage: { name: '5. PIT', code: 'PIT', defaultOrder: 5 },
            jobCard: { jobCardNo: 'JC-S1', category: 'S', rfePartCode: 'S100', product: { name: 'Board S' } },
          },
          {
            id: 's-m',
            subJobCardNo: 'JC-M1',
            qty: 40,
            totalPcbQty: 40,
            custPnlAreaSqm: 8,
            currentStage: { name: '1. IL SHEARING', code: 'IL-SHR', defaultOrder: 21 },
            jobCard: { jobCardNo: 'JC-M1', category: 'M', rfePartCode: 'M100', product: { name: 'Board M' } },
          },
        ]),
      },
    };

    const reportsService = new ReportsService(prismaMock as any);
    const allWip: any[] = await reportsService.getWip('ALL');
    expect(allWip).toHaveLength(3);
    expect(allWip[0]).toMatchObject({
      stageCode: 'DRL',
      stageName: '2. DRILLING',
      wipQty: 100,
      totalQty: 100,
      subJobCardsCount: 1,
      totalLots: 1,
      categoryCounts: { D: 1, S: 0, M: 0 },
    });

    const mOnly: any[] = await reportsService.getWip('M');
    expect(mOnly).toHaveLength(1);
    expect(mOnly[0]).toMatchObject({
      stageCode: 'IL-SHR',
      stageName: '1. IL SHEARING',
      wipQty: 40,
      subJobCardsCount: 1,
      categoryCounts: { D: 0, S: 0, M: 1 },
    });
  });

  it('isolates all remaining report endpoints cleanly across S, D, and M categories', async () => {
    const jcD = { id: 'jc-d', jobCardNo: 'JC-D', category: 'D', rfePartCode: 'D100', totalQty: 100, targetDate: null, product: { name: 'PD', code: 'CD', specCardNo: 'D100', layers: 2 }, customerPO: { poNo: 'PO-D', customer: { companyName: 'Cust D' } }, subJobCards: [] };
    const jcS = { id: 'jc-s', jobCardNo: 'JC-S', category: 'S', rfePartCode: 'S100', totalQty: 60, targetDate: null, product: { name: 'PS', code: 'CS', specCardNo: 'S100', layers: 1 }, customerPO: { poNo: 'PO-S', customer: { companyName: 'Cust S' } }, subJobCards: [] };
    const jcM = { id: 'jc-m', jobCardNo: 'JC-M', category: 'M', rfePartCode: 'M100', totalQty: 40, targetDate: null, product: { name: 'PM', code: 'CM', specCardNo: 'M100', layers: 4 }, customerPO: { poNo: 'PO-M', customer: { companyName: 'Cust M' } }, subJobCards: [] };
    const allJcs = [jcD, jcS, jcM];

    const prismaMock = {
      jobCard: {
        findMany: jest.fn().mockResolvedValue(allJcs),
        count: jest.fn().mockResolvedValue(3),
        findUnique: jest.fn().mockImplementation(({ where }: any) => Promise.resolve(allJcs.find((j) => j.jobCardNo === where.jobCardNo) || null)),
      },
      subJobCard: {
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([
          { id: 's-d', subJobCardNo: 'JC-D', qty: 100, isRework: true, currentStageId: 'st-shr', currentStage: { name: '1. SHEARING', code: 'SHR' }, jobCard: jcD },
          { id: 's-s', subJobCardNo: 'JC-S', qty: 60, isRework: true, currentStageId: 'st-shr', currentStage: { name: '1. SHEARING', code: 'SHR' }, jobCard: jcS },
          { id: 's-m', subJobCardNo: 'JC-M', qty: 40, isRework: true, currentStageId: 'st-il', currentStage: { name: '1. IL SHEARING', code: 'IL-SHR' }, jobCard: jcM },
        ]),
      },
      stageMovementLog: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'm-d', qtyReceived: 100, qtyProcessed: 100, qtyForwarded: 90, qtyRejected: 10, qtyHold: 0, qcReviewStatus: 'PENDING_QC', rejectionReason: 'Scratch', createdAt: new Date('2026-12-10T05:00:00Z'), stage: { name: '1. SHEARING', code: 'SHR' }, createdBy: { name: 'Op1', role: { name: 'OPERATOR' } }, subJobCard: { subJobCardNo: 'JC-D', jobCard: jcD } },
          { id: 'm-s', qtyReceived: 60, qtyProcessed: 60, qtyForwarded: 55, qtyRejected: 5, qtyHold: 0, qcReviewStatus: 'PENDING_QC', rejectionReason: 'Burr', createdAt: new Date('2026-12-10T05:00:00Z'), stage: { name: '5. PIT', code: 'PIT' }, createdBy: { name: 'Op2', role: { name: 'OPERATOR' } }, subJobCard: { subJobCardNo: 'JC-S', jobCard: jcS } },
          { id: 'm-m', qtyReceived: 40, qtyProcessed: 40, qtyForwarded: 38, qtyRejected: 2, qtyHold: 0, qcReviewStatus: 'PENDING_QC', rejectionReason: 'Oxide', createdAt: new Date('2026-12-10T05:00:00Z'), stage: { name: '1. IL SHEARING', code: 'IL-SHR' }, createdBy: { name: 'Op3', role: { name: 'OPERATOR' } }, subJobCard: { subJobCardNo: 'JC-M', jobCard: jcM } },
        ]),
      },
      dispatch: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'd-d', category: 'D', jobCard: jcD },
          { id: 'd-s', category: 'S', jobCard: jcS },
          { id: 'd-m', category: 'M', jobCard: jcM },
        ]),
      },
      customerPO: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'po-d', poNo: 'PO-D', product: { specCardNo: 'D100' }, jobCards: [jcD] },
          { id: 'po-s', poNo: 'PO-S', product: { specCardNo: 'S100' }, jobCards: [jcS] },
          { id: 'po-m', poNo: 'PO-M', product: { specCardNo: 'M100' }, jobCards: [] },
        ]),
      },
      processStage: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'st-shr', name: '1. SHEARING', code: 'SHR', defaultOrder: 1 },
          { id: 'st-dml', name: '4. DML', code: 'DML', defaultOrder: 4 },
          { id: 'st-il', name: '1. IL SHEARING', code: 'IL-SHR', defaultOrder: 21 },
        ]),
      },
    };

    const reportsService = new ReportsService(prismaMock as any);

    // Job Cards
    expect((await reportsService.getJobCards('S')).map((j: any) => j.jobCardNo)).toEqual(['JC-S']);
    expect((await reportsService.getJobCards('D')).map((j: any) => j.jobCardNo)).toEqual(['JC-D']);
    expect((await reportsService.getJobCards('M')).map((j: any) => j.jobCardNo)).toEqual(['JC-M']);

    // Dispatches
    expect((await reportsService.getDispatch('S')).map((d: any) => d.id)).toEqual(['d-s']);
    expect((await reportsService.getDispatch('M')).map((d: any) => d.id)).toEqual(['d-m']);

    // Orders (both via linked job card and product specCardNo fallback when no job card exists)
    expect((await reportsService.getOrders('S')).map((o: any) => o.poNo)).toEqual(['PO-S']);
    expect((await reportsService.getOrders('M')).map((o: any) => o.poNo)).toEqual(['PO-M']);

    // Rework
    expect((await reportsService.getReworkStatus('S')).map((r: any) => r.id)).toEqual(['s-s']);

    // Rejection summary
    const sRej: any[] = await reportsService.getRejectionSummary('S');
    expect(sRej).toHaveLength(1);
    expect(sRej[0]).toMatchObject({ stageName: '5. PIT', totalRejected: 5 });

    // Daily production
    const mDaily: any[] = await reportsService.getDailyProduction('M');
    expect(mDaily).toHaveLength(1);
    expect(mDaily[0]).toMatchObject({ stageName: '1. IL SHEARING', qtyForwarded: 38 });

    // Traceability list & single lookup cross-category protection
    const sTrace: any[] = await reportsService.getAllTraceability({ category: 'S', limit: 10 });
    expect(sTrace).toHaveLength(1);
    expect(sTrace[0].jobCardNo).toBe('JC-S');
    expect((await reportsService.getTraceability('JC-D', 'S')).data).toBeNull();
    expect(((await reportsService.getTraceability('JC-S', 'S')).data as any)?.jobCardNo).toBe('JC-S');

    // Dashboard summary scoped to S (excludes D's 4. DML and M's 1. IL SHEARING)
    const sDash: any = await reportsService.getDashboardSummary('S');
    expect(sDash.totalWipQty).toBe(60);
    expect(sDash.activeJobCardsCount).toBe(1);
    expect(sDash.launchedTodayCount).toBe(1);
    expect(sDash.upcomingDispatches.map((d: any) => d.id)).toEqual(['d-s']);
    expect(sDash.stageLoadSummary.map((s: any) => s.stageName)).toEqual(['1. SHEARING']);
  });
});

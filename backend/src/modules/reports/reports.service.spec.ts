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
});

import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { RejectionsService } from './rejections.service';
import { PrismaService } from '../../prisma/prisma.service';
import { DispositionAction } from './rejections.dto';

describe('RejectionsService', () => {
  let service: RejectionsService;
  let prismaMock: any;

  beforeEach(async () => {
    prismaMock = {
      stageMovementLog: {
        findMany: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RejectionsService,
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
      ],
    }).compile();

    service = module.get<RejectionsService>(RejectionsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('filters pending rejections by category (S / D / M)', async () => {
    prismaMock.stageMovementLog.findMany.mockResolvedValue([
      { id: 'r-d', subJobCard: { jobCard: { category: 'D', rfePartCode: 'D100' } } },
      { id: 'r-s', subJobCard: { jobCard: { category: 'S', rfePartCode: 'S100' } } },
      { id: 'r-m', subJobCard: { jobCard: { category: 'M', rfePartCode: 'M100' } } },
    ]);

    expect((await service.getPendingRejections('S')).map((r: any) => r.id)).toEqual(['r-s']);
    expect((await service.getPendingRejections('D')).map((r: any) => r.id)).toEqual(['r-d']);
    expect((await service.getPendingRejections('M')).map((r: any) => r.id)).toEqual(['r-m']);
    expect((await service.getPendingRejections()).map((r: any) => r.id)).toEqual(['r-d', 'r-s', 'r-m']);
  });

  it('blocks rejection disposition when expectedCategory mismatches job card category', async () => {
    prismaMock.stageMovementLog.findUnique.mockResolvedValue({
      id: 'r-d',
      qcReviewStatus: 'PENDING_QC',
      subJobCard: { jobCard: { category: 'D', rfePartCode: 'D100' } },
    });

    await expect(
      service.setDisposition(
        'r-d',
        { action: DispositionAction.SCRAP, qcRemarks: 'Test' },
        { id: 'u-1', role: 'SUPER_ADMIN' },
        'S',
      ),
    ).rejects.toThrow(BadRequestException);
  });
});

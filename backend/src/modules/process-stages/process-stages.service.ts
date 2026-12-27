import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CATEGORY_FLOW_DEFINITIONS,
  doesFlowStepsMatchDefinition,
  JobCategory,
  M_FLOW_EXTRA_STAGES,
  S_FLOW_EXTRA_STAGES,
} from '../../common/utils/job-category.util';

@Injectable()
export class ProcessStagesService {
  constructor(private prisma: PrismaService) {}

  async create(dto: {
    name: string;
    code?: string;
    description?: string;
    defaultOrder?: number;
    departmentId?: string;
  }) {
    if (!dto.name) {
      throw new BadRequestException('Process stage name is required');
    }

    const existingName = await this.prisma.processStage.findUnique({
      where: { name: dto.name },
    });
    if (existingName) {
      throw new ConflictException(`Process stage "${dto.name}" already exists`);
    }

    if (dto.code) {
      const existingCode = await this.prisma.processStage.findUnique({
        where: { code: dto.code },
      });
      if (existingCode) {
        throw new ConflictException(`Process code "${dto.code}" is already in use`);
      }
    }

    return this.prisma.processStage.create({
      data: {
        name: dto.name,
        code: dto.code || null,
        description: dto.description || null,
        defaultOrder: dto.defaultOrder ?? 0,
        departmentId: dto.departmentId || null,
        isActive: true,
      },
      include: {
        department: true,
        _count: { select: { assignedUsers: true } },
      },
    });
  }

  async findAll(query?: { isActive?: string; departmentId?: string; search?: string }) {
    const where: any = {};
    if (query?.isActive !== undefined) {
      where.isActive = query.isActive === 'true';
    }
    if (query?.departmentId) {
      where.departmentId = query.departmentId;
    }
    if (query?.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { code: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    return this.prisma.processStage.findMany({
      where,
      include: {
        department: true,
        _count: { select: { assignedUsers: true } },
      },
      orderBy: { defaultOrder: 'asc' },
    });
  }

  async findOne(id: string) {
    const stage = await this.prisma.processStage.findUnique({
      where: { id },
      include: {
        department: true,
        assignedUsers: {
          select: { id: true, name: true, email: true, phone: true, isActive: true },
        },
      },
    });
    if (!stage) {
      throw new NotFoundException('Process stage not found');
    }
    return stage;
  }

  async update(id: string, dto: {
    name?: string;
    code?: string;
    description?: string;
    defaultOrder?: number;
    departmentId?: string;
    isActive?: boolean;
  }) {
    const stage = await this.prisma.processStage.findUnique({ where: { id } });
    if (!stage) {
      throw new NotFoundException('Process stage not found');
    }

    const data: any = {};
    if (dto.name !== undefined && dto.name !== stage.name) {
      const existing = await this.prisma.processStage.findUnique({ where: { name: dto.name } });
      if (existing) throw new ConflictException('Process name already exists');
      data.name = dto.name;
    }
    if (dto.code !== undefined && dto.code !== stage.code) {
      if (dto.code) {
        const existingCode = await this.prisma.processStage.findUnique({ where: { code: dto.code } });
        if (existingCode) throw new ConflictException('Process code already in use');
      }
      data.code = dto.code || null;
    }
    if (dto.description !== undefined) data.description = dto.description || null;
    if (dto.defaultOrder !== undefined) data.defaultOrder = dto.defaultOrder;
    if (dto.departmentId !== undefined) data.departmentId = dto.departmentId || null;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;

    return this.prisma.processStage.update({
      where: { id },
      data,
      include: {
        department: true,
        _count: { select: { assignedUsers: true } },
      },
    });
  }

  async toggleStatus(id: string) {
    const stage = await this.prisma.processStage.findUnique({ where: { id } });
    if (!stage) {
      throw new NotFoundException('Process stage not found');
    }
    return this.prisma.processStage.update({
      where: { id },
      data: { isActive: !stage.isActive },
      include: {
        department: true,
        _count: { select: { assignedUsers: true } },
      },
    });
  }

  // --- Process Flow Configuration Support ---
  private async ensureCategoryFlowsExist() {
    try {
      const existingFlows = await this.prisma.processFlowMaster.findMany({
        include: {
          steps: {
            include: { stage: true },
            orderBy: { stepOrder: 'asc' },
          },
          _count: { select: { steps: true } },
        },
      });
      const existingNames = new Set(existingFlows.map((f) => f.name.toUpperCase()));
      const mf01Flow = existingFlows.find((f) => f.name.toUpperCase() === 'MF-01');
      const expectedMF01Count = CATEGORY_FLOW_DEFINITIONS.M[0].stageNames.length;
      const sf01Flow = existingFlows.find((f) => f.name.toUpperCase() === 'SF-01');
      const sf02Flow = existingFlows.find((f) => f.name.toUpperCase() === 'SF-02');
      const sf01Outdated = Boolean(
        sf01Flow && !doesFlowStepsMatchDefinition(sf01Flow.steps, CATEGORY_FLOW_DEFINITIONS.S[0].stageNames),
      );
      const sf02Outdated = Boolean(
        sf02Flow && !doesFlowStepsMatchDefinition(sf02Flow.steps, CATEGORY_FLOW_DEFINITIONS.S[1].stageNames),
      );
      const pf01Flow = existingFlows.find((f) => f.name.toUpperCase() === 'PF-01');
      const pf01Outdated = Boolean(
        pf01Flow && !doesFlowStepsMatchDefinition(pf01Flow.steps, CATEGORY_FLOW_DEFINITIONS.D[0].stageNames),
      );
      const needsAny =
        !existingNames.has('SF-01') ||
        !existingNames.has('SF-02') ||
        !existingNames.has('MF-01') ||
        pf01Outdated ||
        sf01Outdated ||
        sf02Outdated ||
        (mf01Flow && mf01Flow._count.steps !== expectedMF01Count) ||
        existingFlows.some((f) => f._count.steps === 0);

      if (!needsAny) return;

      let stages = await this.prisma.processStage.findMany({ orderBy: { defaultOrder: 'asc' } });
      if (stages.length === 0) return;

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
          await this.prisma.processStage.create({
            data: {
              code: extraItem.code,
              name: extraItem.name,
              defaultOrder: extraItem.order,
              description: extraItem.description,
            },
          }).catch(() => {});
        }
      }
      stages = await this.prisma.processStage.findMany({ orderBy: { defaultOrder: 'asc' } });

      const defaultUser = await this.prisma.user.findFirst({ select: { id: true } });
      if (!defaultUser) return;

      for (const cat of ['D', 'S', 'M'] as JobCategory[]) {
        for (const flowDef of CATEGORY_FLOW_DEFINITIONS[cat]) {
          let flow = await this.prisma.processFlowMaster.findFirst({
            where: { name: flowDef.name },
            include: {
              steps: {
                include: { stage: true },
                orderBy: { stepOrder: 'asc' },
              },
              _count: { select: { steps: true } },
            },
          });
          if (!flow && cat !== 'D') {
            flow = await this.prisma.processFlowMaster.create({
              data: {
                name: flowDef.name,
                category: cat,
                totalSteps: flowDef.stageNames.length,
                isActive: true,
                createdById: defaultUser.id,
              },
              include: {
                steps: {
                  include: { stage: true },
                  orderBy: { stepOrder: 'asc' },
                },
                _count: { select: { steps: true } },
              },
            });
          } else if (flow && flow.category !== cat) {
            await this.prisma.processFlowMaster.update({
              where: { id: flow.id },
              data: { category: cat },
            }).catch(() => {});
          }

          const needsDSync =
            cat === 'D' &&
            Boolean(flow && !doesFlowStepsMatchDefinition(flow.steps, flowDef.stageNames));
          const needsMSync =
            cat === 'M' &&
            Boolean(flow && flow._count.steps !== flowDef.stageNames.length);
          const needsSSync =
            cat === 'S' &&
            Boolean(flow && !doesFlowStepsMatchDefinition(flow.steps, flowDef.stageNames));
          const needsEmptySync = Boolean(flow && flow._count.steps === 0);

          if (flow && (needsDSync || needsMSync || needsSSync || needsEmptySync)) {
            if (needsDSync || needsMSync || needsSSync) {
              await this.prisma.processFlowStep.deleteMany({
                where: { processFlowMasterId: flow.id },
              }).catch(() => {});
            }
            let order = 1;
            for (const targetStageName of flowDef.stageNames) {
              const matched = stages.find(
                (s) =>
                  s.name.toLowerCase() === targetStageName.toLowerCase() ||
                  s.name.replace(/^\d+\.\s*/, '').toLowerCase() === targetStageName.replace(/^\d+\.\s*/, '').toLowerCase(),
              );
              if (matched) {
                await this.prisma.processFlowStep.create({
                  data: {
                    processFlowMasterId: flow.id,
                    stageId: matched.id,
                    stepOrder: order++,
                  },
                }).catch(() => {});
              }
            }
            await this.prisma.processFlowMaster.update({
              where: { id: flow.id },
              data: { totalSteps: order - 1 },
            }).catch(() => {});
          }
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  async findAllFlows(category?: string) {
    await this.ensureCategoryFlowsExist();
    const where: any = {};
    if (category && ['D', 'S', 'M'].includes(category.toUpperCase())) {
      where.category = category.toUpperCase();
    }
    return this.prisma.processFlowMaster.findMany({
      where,
      include: {
        steps: {
          include: { stage: true },
          orderBy: { stepOrder: 'asc' },
        },
        _count: { select: { products: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  async findFlowById(id: string) {
    const flow = await this.prisma.processFlowMaster.findUnique({
      where: { id },
      include: {
        steps: {
          include: { stage: true },
          orderBy: { stepOrder: 'asc' },
        },
        _count: { select: { products: true } },
        createdBy: { select: { id: true, name: true, email: true } },
      },
    });
    if (!flow) {
      throw new NotFoundException('Process Flow not found');
    }
    return flow;
  }

  async createFlow(dto: { name: string; category?: string; stageIds: string[]; createdById: string }) {
    if (!dto.name || !dto.stageIds || !dto.stageIds.length || !dto.createdById) {
      throw new BadRequestException('Flow name, at least one stageId, and createdById are required');
    }

    const existing = await this.prisma.processFlowMaster.findUnique({
      where: { name: dto.name },
    });
    if (existing) {
      throw new ConflictException(`Process flow "${dto.name}" already exists`);
    }

    const uniqueStageIds = new Set(dto.stageIds);
    if (uniqueStageIds.size !== dto.stageIds.length) {
      throw new BadRequestException('Duplicate stageIds are not allowed in a process flow.');
    }
    if (dto.category && !['D', 'S', 'M'].includes(dto.category.toUpperCase())) {
      throw new BadRequestException('Invalid flow category. Allowed values: D, S, M.');
    }
    const normalizedCat = dto.category ? dto.category.toUpperCase() : 'D';

    if (dto.category !== undefined && !['D', 'S', 'M'].includes(dto.category.toUpperCase())) {
      throw new BadRequestException('Invalid flow category. Allowed values: D, S, M.');
    }
    if (dto.stageIds !== undefined && new Set(dto.stageIds).size !== dto.stageIds.length) {
      throw new BadRequestException('Duplicate stageIds are not allowed in a process flow.');
    }

    return this.prisma.$transaction(async (tx) => {
      const flow = await tx.processFlowMaster.create({
        data: {
          name: dto.name,
          category: normalizedCat,
          totalSteps: dto.stageIds.length,
          isActive: true,
          createdById: dto.createdById,
        },
      });

      for (let i = 0; i < dto.stageIds.length; i++) {
        await tx.processFlowStep.create({
          data: {
            processFlowMasterId: flow.id,
            stageId: dto.stageIds[i],
            stepOrder: i + 1,
          },
        });
      }

      return tx.processFlowMaster.findUnique({
        where: { id: flow.id },
        include: {
          steps: {
            include: { stage: true },
            orderBy: { stepOrder: 'asc' },
          },
        },
      });
    });
  }

  async updateFlow(id: string, dto: { name?: string; category?: string; stageIds?: string[]; isActive?: boolean }) {
    const flow = await this.prisma.processFlowMaster.findUnique({ where: { id } });
    if (!flow) {
      throw new NotFoundException('Process flow not found');
    }

    if (dto.name && dto.name !== flow.name) {
      const existing = await this.prisma.processFlowMaster.findUnique({ where: { name: dto.name } });
      if (existing) throw new ConflictException(`Process flow "${dto.name}" already exists`);
    }

    if (dto.category !== undefined && !['D', 'S', 'M'].includes(dto.category.toUpperCase())) {
      throw new BadRequestException('Invalid flow category. Allowed values: D, S, M.');
    }
    if (dto.stageIds !== undefined && new Set(dto.stageIds).size !== dto.stageIds.length) {
      throw new BadRequestException('Duplicate stageIds are not allowed in a process flow.');
    }

    return this.prisma.$transaction(async (tx) => {
      const data: any = {};
      if (dto.name !== undefined) data.name = dto.name;
      if (dto.category !== undefined && ['D', 'S', 'M'].includes(dto.category.toUpperCase())) {
        data.category = dto.category.toUpperCase();
      }
      if (dto.isActive !== undefined) data.isActive = dto.isActive;
      if (dto.stageIds !== undefined) data.totalSteps = dto.stageIds.length;

      await tx.processFlowMaster.update({
        where: { id },
        data,
      });

      if (dto.stageIds !== undefined) {
        await tx.processFlowStep.deleteMany({ where: { processFlowMasterId: id } });
        for (let i = 0; i < dto.stageIds.length; i++) {
          await tx.processFlowStep.create({
            data: {
              processFlowMasterId: id,
              stageId: dto.stageIds[i],
              stepOrder: i + 1,
            },
          });
        }
      }

      return tx.processFlowMaster.findUnique({
        where: { id },
        include: {
          steps: {
            include: { stage: true },
            orderBy: { stepOrder: 'asc' },
          },
        },
      });
    });
  }
}

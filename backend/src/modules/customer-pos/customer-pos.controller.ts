import { Controller, Get, Post, Body, Patch, Param, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { CustomerPosService } from './customer-pos.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../common/guards/rbac.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { POStatus } from '@prisma/client';
import { JobCardsService } from '../job-cards/job-cards.service';
import { assertCategoryMatches, detectCategoryFromPartCode, resolveRequestCategory } from '../../common/utils/job-category.util';

@ApiTags('Customer Purchase Orders')
@Controller('customer-pos')
@UseGuards(JwtAuthGuard, RbacGuard)
@ApiBearerAuth()
export class CustomerPosController {
  constructor(
    private readonly customerPosService: CustomerPosService,
    private readonly jobCardsService: JobCardsService
  ) {}

  @Post()
  @RequirePermissions('pos.manage', 'sales.manage')
  @ApiOperation({ summary: 'Create a new Customer Purchase Order' })
  @ApiResponse({ status: 201, description: 'PO created successfully' })
  async create(@Body() createDto: any, @Req() req: any) {
    const reqCategory = resolveRequestCategory(createDto?.category, req);
    return this.customerPosService.create(createDto, req.user.sub || req.user.id, reqCategory || undefined);
  }

  @Get()
  @ApiOperation({ summary: 'List all Customer POs with filters' })
  async findAll(@Query() query: any, @Req() req: any) {
    const reqCategory = resolveRequestCategory(query?.category, req);
    return this.customerPosService.findAll(
      reqCategory ? { ...query, category: reqCategory } : query,
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get single Customer PO details by ID' })
  async findOne(@Param('id') id: string, @Query('category') category?: string, @Req() req?: any) {
    const po = await this.customerPosService.findOne(id);
    const reqCategory = resolveRequestCategory(category, req);
    if (reqCategory && po) {
      const jc = po.jobCards?.[0];
      if (jc) {
        assertCategoryMatches(reqCategory, {
          category: (jc as any).category,
          rfePartCode: (jc as any).rfePartCode,
          product: po.product,
        });
      } else {
        const prodCat = detectCategoryFromPartCode(po.product?.specCardNo);
        if (prodCat) {
          assertCategoryMatches(reqCategory, { category: prodCat, rfePartCode: po.product?.specCardNo });
        }
      }
    }
    return po;
  }

  @Patch(':id')
  @RequirePermissions('pos.manage', 'sales.manage')
  @ApiOperation({ summary: 'Update Customer PO details' })
  async update(@Param('id') id: string, @Body() updateDto: any, @Req() req: any) {
    const reqCategory = resolveRequestCategory(updateDto?.category, req);
    if (reqCategory) {
      const po = await this.customerPosService.findOne(id);
      const prodCat = po ? detectCategoryFromPartCode(po.product?.specCardNo) : null;
      if (prodCat) assertCategoryMatches(reqCategory, { category: prodCat, rfePartCode: po?.product?.specCardNo });
    }
    return this.customerPosService.update(id, updateDto);
  }

  @Patch(':id/status')
  @RequirePermissions('pos.manage', 'sales.manage')
  @ApiOperation({ summary: 'Update Customer PO status' })
  async updateStatus(@Param('id') id: string, @Body('status') status: POStatus, @Req() req: any) {
    const reqCategory = resolveRequestCategory(undefined, req);
    if (reqCategory) {
      const po = await this.customerPosService.findOne(id);
      const prodCat = po ? detectCategoryFromPartCode(po.product?.specCardNo) : null;
      if (prodCat) assertCategoryMatches(reqCategory, { category: prodCat, rfePartCode: po?.product?.specCardNo });
    }
    return this.customerPosService.updateStatus(id, status);
  }

  @Post(':id/generate-job-card')
  @RequirePermissions('job_cards.manage', 'production.manage', 'sales.po.manage')
  @ApiOperation({ summary: 'Generate Job Card from Customer Purchase Order' })
  @ApiResponse({ status: 201, description: 'Job Card generated successfully' })
  async generateJobCard(@Param('id') id: string, @Req() req: any) {
    const createdById = req.user?.sub || req.user?.id || req.user?.userId;
    const reqCategory = resolveRequestCategory(req?.body?.expectedCategory || req?.body?.category, req);
    return this.jobCardsService.generateFromPo(id, createdById, reqCategory || undefined);
  }
}

import { Controller, Get, Post, Body, Patch, Param, Query, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { ProductMasterService } from './product-master.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../common/guards/rbac.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { assertCategoryMatches, detectCategoryFromFlowName, detectCategoryFromPartCode, normalizeCategory, resolveRequestCategory } from '../../common/utils/job-category.util';

@ApiTags('Product Master')
@Controller('products')
@UseGuards(JwtAuthGuard, RbacGuard)
@ApiBearerAuth()
export class ProductMasterController {
  constructor(private readonly productMasterService: ProductMasterService) {}

  @Post()
  @RequirePermissions('master_data.manage', 'sales.po.manage')
  @ApiOperation({ summary: 'Create a new PCB product specification card' })
  @ApiResponse({ status: 201, description: 'Product specification created successfully' })
  async create(@Body() createDto: any, @Request() req: any) {
    const createdById = req.user?.userId || req.user?.id || req.user?.sub;
    const reqCategory = resolveRequestCategory(createDto?.category, req);
    if (reqCategory && createDto?.specCardNo) {
      const partCat = detectCategoryFromPartCode(createDto.specCardNo);
      if (partCat) assertCategoryMatches(reqCategory, { category: partCat, rfePartCode: createDto.specCardNo });
    }
    return this.productMasterService.create({ ...createDto, createdById });
  }

  @Get()
  @ApiOperation({ summary: 'List all PCB products with optional customer filter and search' })
  async findAll(@Query() query: any, @Request() req: any) {
    const reqCategory = resolveRequestCategory(query?.category, req);
    return this.productMasterService.findAll(
      reqCategory ? { ...query, category: reqCategory } : query,
    );
  }

  @Get('options')
  @ApiOperation({ summary: 'Get standard PCB specification options (layers, copper, finishes, materials)' })
  getOptions() {
    return this.productMasterService.getSpecificationOptions();
  }

  @Post(':id/revisions')
  @RequirePermissions('master_data.manage', 'sales.po.manage')
  @ApiOperation({ summary: 'Create a new revision of an existing PCB Product Specification Card' })
  async createRevision(@Param('id') id: string, @Body() createDto: any, @Request() req: any) {
    const createdById = req.user?.userId || req.user?.id || req.user?.sub;
    const reqCategory = resolveRequestCategory(createDto?.category, req);
    if (reqCategory) {
      const existing = await this.productMasterService.findOne(id);
      if (existing) {
        const prodCat = detectCategoryFromPartCode(existing.specCardNo) || normalizeCategory(existing.processFlow?.category) || detectCategoryFromFlowName(existing.processFlow?.name) || 'D';
        assertCategoryMatches(reqCategory, { category: prodCat, rfePartCode: existing.specCardNo });
      }
    }
    return this.productMasterService.createRevision(id, { ...createDto, createdById });
  }

  @Get(':id/revisions')
  @ApiOperation({ summary: 'Get full revision history of a PCB Product Specification Card' })
  async getRevisions(@Param('id') id: string, @Query('category') category?: string, @Request() req?: any) {
    const revisions = await this.productMasterService.getRevisions(id);
    const reqCategory = resolveRequestCategory(category, req);
    if (reqCategory && revisions.length > 0) {
      const prod = revisions[0];
      const prodCat =
        detectCategoryFromPartCode(prod.specCardNo) ||
        normalizeCategory(prod.processFlow?.category) ||
        detectCategoryFromFlowName(prod.processFlow?.name) ||
        'D';
      assertCategoryMatches(reqCategory, { category: prodCat, rfePartCode: prod.specCardNo });
    }
    return revisions;
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get single PCB product specification details' })
  async findOne(@Param('id') id: string, @Query('category') category?: string, @Request() req?: any) {
    const product = await this.productMasterService.findOne(id);
    const reqCategory = resolveRequestCategory(category, req);
    if (reqCategory && product) {
      const prodCat =
        detectCategoryFromPartCode(product.specCardNo) ||
        normalizeCategory(product.processFlow?.category) ||
        detectCategoryFromFlowName(product.processFlow?.name) ||
        'D';
      assertCategoryMatches(reqCategory, { category: prodCat, rfePartCode: product.specCardNo });
    }
    return product;
  }

  @Patch(':id')
  @RequirePermissions('master_data.manage', 'sales.po.manage')
  @ApiOperation({ summary: 'Update PCB product specification details' })
  async update(@Param('id') id: string, @Body() updateDto: any, @Request() req: any) {
    const reqCategory = resolveRequestCategory(updateDto?.category, req);
    if (reqCategory) {
      const existing = await this.productMasterService.findOne(id);
      if (existing) {
        const prodCat = detectCategoryFromPartCode(existing.specCardNo) || normalizeCategory(existing.processFlow?.category) || detectCategoryFromFlowName(existing.processFlow?.name) || 'D';
        assertCategoryMatches(reqCategory, { category: prodCat, rfePartCode: existing.specCardNo });
      }
    }
    return this.productMasterService.update(id, updateDto);
  }

  @Patch(':id/status')
  @RequirePermissions('master_data.manage', 'sales.po.manage')
  @ApiOperation({ summary: 'Toggle PCB product active status' })
  async toggleStatus(@Param('id') id: string, @Request() req: any) {
    const reqCategory = resolveRequestCategory(undefined, req);
    if (reqCategory) {
      const existing = await this.productMasterService.findOne(id);
      if (existing) {
        const prodCat = detectCategoryFromPartCode(existing.specCardNo) || normalizeCategory(existing.processFlow?.category) || detectCategoryFromFlowName(existing.processFlow?.name) || 'D';
        assertCategoryMatches(reqCategory, { category: prodCat, rfePartCode: existing.specCardNo });
      }
    }
    return this.productMasterService.toggleStatus(id);
  }
}

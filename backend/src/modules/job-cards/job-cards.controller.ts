import { Controller, Get, Post, Put, Patch, Delete, Param, Body, Query, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { JobCardsService } from './job-cards.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../common/guards/rbac.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { JobCardStatus } from '@prisma/client';
import { assertCategoryMatches, resolveRequestCategory } from '../../common/utils/job-category.util';

@ApiTags('Job Cards')
@Controller('job-cards')
@UseGuards(JwtAuthGuard, RbacGuard)
@ApiBearerAuth()
export class JobCardsController {
  constructor(private readonly jobCardsService: JobCardsService) {}

  private resolveUser(req: any, body?: any): any {
    let user = req?.user;
    if (!user && req?.headers?.authorization?.startsWith('Bearer ')) {
      try {
        const token = req.headers.authorization.split(' ')[1];
        if (token && token.includes('.')) {
          const payloadBase64 = token.split('.')[1];
          if (payloadBase64) {
            let jsonStr = '';
            try {
              jsonStr = Buffer.from(payloadBase64, 'base64url').toString('utf8');
            } catch {
              jsonStr = Buffer.from(payloadBase64, 'base64').toString('utf8');
            }
            const decoded = JSON.parse(jsonStr);
            if (decoded && (decoded.sub || decoded.id || decoded.email)) {
              user = {
                id: decoded.sub || decoded.id,
                sub: decoded.sub || decoded.id,
                email: decoded.email,
                name: decoded.name || decoded.email?.split('@')[0],
                role: decoded.role,
                roleName: decoded.role,
                roleId: decoded.roleId,
                departmentId: decoded.departmentId,
                departmentName: decoded.departmentName,
                assignedStageId: decoded.assignedStageId,
                assignedStageName: decoded.assignedStageName,
                permissions: decoded.permissions || [],
              };
              req.user = user;
            }
          }
        }
      } catch (e) {
        // Ignore token parse error
      }
    }
    if (!user && (body?.userId || body?.userEmail)) {
      user = {
        id: body.userId,
        sub: body.userId,
        email: body.userEmail,
        name: body.userName,
      };
      req.user = user;
    }
    return user;
  }

  @Get()
  @Public()
  @ApiOperation({ summary: 'List all Job Cards with optional status and search filters' })
  async findAll(@Query() query: any, @Req() req: any) {
    const user = this.resolveUser(req);
    const reqCategory = resolveRequestCategory(query?.category, req);
    return this.jobCardsService.findAll(
      reqCategory ? { ...query, category: reqCategory } : query,
      user,
    );
  }

  @Post('create')
  @Public()
  @ApiOperation({ summary: 'Create a new Job Card (alias endpoint)' })
  async createJobCardAlias(@Body() body: any, @Req() req: any) {
    return this.createJobCard(body, req);
  }

  @Post()
  @Public()
  @ApiOperation({ summary: 'Create a new Job Card with full 13 PDF metadata fields & pre-launch split options' })
  @ApiResponse({ status: 201, description: 'Job Card created successfully' })
  async createJobCard(@Body() body: any, @Req() req: any) {
    console.log('--- ROUTE HIT: POST /job-cards/create ---', body?.jobCardNo, 'Body keys:', Object.keys(body || {}));
    try {
      const user = this.resolveUser(req, body);
      const createdById = user?.sub || user?.id || user?.userId;
      const reqCategory = resolveRequestCategory(body?.expectedCategory || body?.category, req);
      const payload = reqCategory
        ? { ...body, expectedCategory: body?.expectedCategory || reqCategory, category: body?.category || reqCategory }
        : body;
      const res = await this.jobCardsService.createJobCard(payload, createdById);
      console.log('--- SUCCESS IN CONTROLLER createJobCard ---', res?.jobCardNo || res?.id);
      return res;
    } catch (err: any) {
      console.error('--- ERROR IN CONTROLLER createJobCard ---', err?.message, err?.stack || err);
      throw err;
    }
  }

  @Post('generate')
  @Public()
  @ApiOperation({ summary: 'Generate Job Card from Customer Purchase Order' })
  @ApiResponse({ status: 201, description: 'Job Card generated successfully' })
  async generateFromPo(@Body() body: { customerPoId: string; expectedCategory?: string; category?: string }, @Req() req: any) {
    console.log('--- ROUTE HIT: POST /job-cards/generate ---');
    const user = this.resolveUser(req, body);
    const createdById = user?.sub || user?.id || user?.userId;
    const reqCategory = resolveRequestCategory(body?.expectedCategory || body?.category, req);
    return this.jobCardsService.generateFromPo(body.customerPoId, createdById, reqCategory || undefined);
  }

  @Get('seed-cloud-db')
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Explicitly seed cloud database with default production Job Cards' })
  async seedCloudDb() {
    console.log('--- ROUTE HIT: GET /job-cards/seed-cloud-db ---');
    return this.jobCardsService.seedCloudDb();
  }

  @Get(':id')
  @Public()
  @ApiOperation({ summary: 'Get single Job Card details with full hierarchy and stages' })
  async findOne(@Param('id') id: string, @Query('category') category?: string, @Req() req?: any) {
    console.log('--- ROUTE HIT: GET /job-cards/:id ---', id);
    const card = await this.jobCardsService.findOne(id);
    const reqCategory = resolveRequestCategory(category, req);
    if (reqCategory && card) {
      assertCategoryMatches(reqCategory, card);
    }
    return card;
  }

  @Put(':id')
  @Public()
  @ApiOperation({ summary: 'Update an existing Job Card (PUT)' })
  async updateJobCardPut(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    return this.updateJobCard(id, body, req);
  }

  @Patch(':id')
  @Public()
  @ApiOperation({ summary: 'Update an existing Job Card' })
  async updateJobCard(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    console.log('--- ROUTE HIT: PUT/PATCH /job-cards/:id ---', id);
    const reqCategory = resolveRequestCategory(body?.expectedCategory || body?.category, req);
    const payload = reqCategory ? { ...body, expectedCategory: body?.expectedCategory || reqCategory } : body;
    return this.jobCardsService.updateJobCard(id, payload);
  }

  @Post(':id/split')
  @Public()
  @ApiOperation({ summary: 'Split a Job Card into multiple Sub-Job Cards before launch' })
  @ApiResponse({ status: 201, description: 'Job Card split successfully' })
  async splitJobCard(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    const user = this.resolveUser(req, body);
    const createdById = user?.sub || user?.id || user?.userId;
    const reqCategory = resolveRequestCategory(body?.expectedCategory || body?.category, req);
    if (reqCategory) {
      const card = await this.jobCardsService.findOne(id);
      if (card) assertCategoryMatches(reqCategory, card);
    }
    return this.jobCardsService.splitJobCard(id, body, createdById);
  }

  @Post('launch')
  @Public()
  @ApiOperation({ summary: 'Launch Job Card and assign initial Sub-Job Cards to Stage 1 (Root route)' })
  @ApiResponse({ status: 201, description: 'Job Card launched successfully' })
  async launchJobCardRoot(@Body() body: any, @Req() req: any) {
    const user = this.resolveUser(req, body);
    const targetId = body?.id || body?.cardId || body?.jobCardNo || body?.subJobCardNo || '';
    const reqCategory = resolveRequestCategory(body?.expectedCategory || body?.category, req);
    const payload = reqCategory ? { ...body, expectedCategory: body?.expectedCategory || reqCategory } : body;
    return this.jobCardsService.launchJobCard(targetId, user, payload);
  }

  @Post(':id/launch')
  @Public()
  @ApiOperation({ summary: 'Launch Job Card and assign initial Sub-Job Cards to Stage 1' })
  @ApiResponse({ status: 201, description: 'Job Card launched successfully' })
  async launchJobCard(@Param('id') id: string, @Body() body: any, @Req() req: any) {
    const user = this.resolveUser(req, body);
    const targetId = id || body?.id || body?.cardId || body?.jobCardNo || body?.subJobCardNo || '';
    const reqCategory = resolveRequestCategory(body?.expectedCategory || body?.category, req);
    const payload = reqCategory ? { ...body, expectedCategory: body?.expectedCategory || reqCategory } : body;
    return this.jobCardsService.launchJobCard(targetId, user, payload);
  }

  @Patch(':id/status')
  @Public()
  @ApiOperation({ summary: 'Update Job Card status' })
  async updateStatus(
    @Param('id') id: string,
    @Body() body: { status: JobCardStatus; expectedCategory?: string; category?: string },
    @Req() req: any,
  ) {
    const reqCategory = resolveRequestCategory(body?.expectedCategory || body?.category, req);
    if (reqCategory) {
      const card = await this.jobCardsService.findOne(id);
      if (card) assertCategoryMatches(reqCategory, card);
    }
    return this.jobCardsService.updateStatus(id, body.status);
  }

  @Get(':id/qr')
  @Public()
  @ApiOperation({ summary: 'Get high-resolution PNG QR Code data URL for Job Card sticker printing' })
  async getQrCodeImage(@Param('id') id: string, @Query('category') category?: string, @Req() req?: any) {
    const reqCategory = resolveRequestCategory(category, req);
    if (reqCategory) {
      const card = await this.jobCardsService.findOne(id);
      if (card) assertCategoryMatches(reqCategory, card);
    }
    return this.jobCardsService.getQrCodeImage(id);
  }

  @Get(':id/history')
  @Public()
  @ApiOperation({ summary: 'Get full chronological traceability timeline for Job Card and all its Sub Job Cards' })
  async getTraceabilityHistory(@Param('id') id: string, @Query('category') category?: string, @Req() req?: any) {
    const user = this.resolveUser(req);
    const reqCategory = resolveRequestCategory(category, req);
    if (reqCategory) {
      const card = await this.jobCardsService.findOne(id);
      if (card) assertCategoryMatches(reqCategory, card);
    }
    return this.jobCardsService.getTraceabilityHistory(id, user);
  }

  @Post('move-stage')
  @Public()
  @ApiOperation({ summary: 'Execute Full Job Movement to next process stage (Root route)' })
  async moveStageRoot(@Body() body: any, @Req() req: any) {
    return this.moveFull('', body, req);
  }

  @Post('move-full')
  @Public()
  @ApiOperation({ summary: 'Execute Full Job Movement to next process stage (Alias root route)' })
  async moveFullRoot(@Body() body: any, @Req() req: any) {
    return this.moveFull('', body, req);
  }

  @Post(':id/move-stage')
  @Public()
  @ApiOperation({ summary: 'Execute Full Job Movement to next process stage by ID' })
  async moveStageParam(@Param('id') pathId: string, @Body() body: any, @Req() req: any) {
    return this.moveFull(pathId, body, req);
  }

  @Post(':id/move-full')
  @Public()
  @ApiOperation({ summary: 'Execute Full Job Movement to next process stage' })
  async moveFull(
    @Param('id') pathId: string,
    @Body() body: { id?: string; cardId?: string; jobId?: string; jobCardNo?: string; rejectPcbQty?: number; rejectQty?: number; remark?: string; remarkType?: string; status?: string; expectedCategory?: string; category?: string },
    @Req() req: any,
  ) {
    const user = this.resolveUser(req, body);
    const targetId = pathId || body?.id || body?.cardId || body?.jobId || body?.jobCardNo || '';
    const reqCategory = resolveRequestCategory(body?.expectedCategory || body?.category, req);
    const payload = reqCategory ? { ...body, expectedCategory: body?.expectedCategory || reqCategory } : body;
    return this.jobCardsService.moveFull(targetId, payload, user);
  }

  @Post(':id/move-partial')
  @Public()
  @ApiOperation({ summary: 'Execute Uncompleted / Partial Job Movement to next process stage' })
  async movePartial(
    @Param('id') pathId: string,
    @Body() body: any,
    @Req() req: any,
  ) {
    const user = this.resolveUser(req, body);
    const targetId = pathId || body?.id || body?.cardId || body?.subJobCardId || body?.subJobCardNo || body?.jobCardNo || '';
    const reqCategory = resolveRequestCategory(body?.expectedCategory || body?.category, req);
    const payload = reqCategory ? { ...body, expectedCategory: body?.expectedCategory || reqCategory } : body;
    return this.jobCardsService.movePartial(targetId, payload, user);
  }

  @Post('move-partial')
  @Public()
  @ApiOperation({ summary: 'Execute Uncompleted / Partial Job Movement to next process stage (root)' })
  async movePartialRoot(@Body() body: any, @Req() req: any) {
    const user = this.resolveUser(req, body);
    const targetId = body?.id || body?.cardId || body?.subJobCardId || body?.subJobCardNo || body?.jobCardNo || '';
    const reqCategory = resolveRequestCategory(body?.expectedCategory || body?.category, req);
    const payload = reqCategory ? { ...body, expectedCategory: body?.expectedCategory || reqCategory } : body;
    return this.jobCardsService.movePartial(targetId, payload, user);
  }

  @Delete('clear-all/all')
  @RequirePermissions('settings.manage')
  @ApiOperation({ summary: 'Clear all Job Cards permanently (Admin only)' })
  async clearAllJobCards() {
    return this.jobCardsService.clearAllJobCards();
  }

  @Delete(':id')
  @RequirePermissions('job_cards.manage', 'production.manage')
  @ApiOperation({ summary: 'Delete Job Card (Master role restricted)' })
  async deleteJobCard(@Param('id') id: string, @Query('category') category?: string, @Req() req?: any) {
    const user = this.resolveUser(req);
    const reqCategory = resolveRequestCategory(category, req);
    if (reqCategory) {
      const card = await this.jobCardsService.findOne(id);
      if (card) assertCategoryMatches(reqCategory, card);
    }
    return this.jobCardsService.deleteJobCard(id, user);
  }
}

import { Controller, Get, Post, Body, Param, Query, UseGuards, Request } from '@nestjs/common';
import { RejectionsService } from './rejections.service';
import { DispositionDto } from './rejections.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../common/guards/rbac.guard';
import { resolveRequestCategory } from '../../common/utils/job-category.util';

@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('rejections')
export class RejectionsController {
  constructor(private readonly rejectionsService: RejectionsService) {}

  @Get('pending')
  getPendingRejections(@Query('category') category?: string, @Request() req?: any) {
    const reqCategory = resolveRequestCategory(category, req);
    return this.rejectionsService.getPendingRejections(reqCategory || undefined);
  }

  @Post(':id/disposition')
  setDisposition(
    @Param('id') id: string,
    @Body() dto: DispositionDto,
    @Request() req: any
  ) {
    const reqCategory = resolveRequestCategory((dto as any)?.expectedCategory || (dto as any)?.category, req);
    return this.rejectionsService.setDisposition(id, dto, req.user, reqCategory || undefined);
  }
}

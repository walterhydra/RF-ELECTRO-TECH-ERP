import { Controller, Get, UseGuards, Param, Query, Res, Req } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../common/guards/rbac.guard';
import { resolveRequestCategory } from '../../common/utils/job-category.util';

@UseGuards(JwtAuthGuard, RbacGuard)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('dashboard-summary')
  getDashboardSummary(@Query('category') category?: string, @Req() req?: any) {
    return this.reportsService.getDashboardSummary(resolveRequestCategory(category, req) || undefined);
  }

  @Get('live-production-dashboard')
  getLiveProductionDashboard(
    @Query('shift') shift?: string,
    @Query('category') category?: string,
    @Query('flow') flow?: string,
    @Req() req?: any,
  ) {
    return this.reportsService.getLiveProductionDashboard(
      shift,
      resolveRequestCategory(category, req) || undefined,
      flow,
    );
  }

  @Get('rejection-summary')
  getRejectionSummary(@Query('category') category?: string, @Req() req?: any) {
    return this.reportsService.getRejectionSummary(resolveRequestCategory(category, req) || undefined);
  }

  @Get('rejections')
  getRejectionsAlias(@Query('category') category?: string, @Req() req?: any) {
    return this.reportsService.getRejectionSummary(resolveRequestCategory(category, req) || undefined);
  }

  @Get('rework-status')
  getReworkStatus(@Query('category') category?: string, @Req() req?: any) {
    return this.reportsService.getReworkStatus(resolveRequestCategory(category, req) || undefined);
  }

  @Get('rework')
  getReworkAlias(@Query('category') category?: string, @Req() req?: any) {
    return this.reportsService.getReworkStatus(resolveRequestCategory(category, req) || undefined);
  }

  @Get('daily-production')
  getDailyProduction(@Query('category') category?: string, @Req() req?: any) {
    return this.reportsService.getDailyProduction(resolveRequestCategory(category, req) || undefined);
  }

  @Get('department-production-time')
  getDepartmentProductionAndTimeAnalysis(
    @Query('date') date?: string,
    @Query('month') month?: string,
    @Query('department') department?: string,
    @Query('parentDepartment') parentDepartment?: string,
    @Query('category') category?: string,
    @Req() req?: any,
  ) {
    return this.reportsService.getDepartmentProductionAndTimeAnalysis({
      date,
      month,
      department,
      parentDepartment,
      category: resolveRequestCategory(category, req) || category,
    });
  }

  @Get('wip')
  getWip(@Query('category') category?: string, @Req() req?: any) {
    return this.reportsService.getWip(resolveRequestCategory(category, req) || undefined);
  }

  @Get('job-cards')
  getJobCards(@Query('category') category?: string, @Req() req?: any) {
    return this.reportsService.getJobCards(resolveRequestCategory(category, req) || undefined);
  }

  @Get('dispatch')
  getDispatch(@Query('category') category?: string, @Req() req?: any) {
    return this.reportsService.getDispatch(resolveRequestCategory(category, req) || undefined);
  }

  @Get('orders')
  getOrders(@Query('category') category?: string, @Req() req?: any) {
    return this.reportsService.getOrders(resolveRequestCategory(category, req) || undefined);
  }

  @Get('traceability')
  getAllTraceability(
    @Query('search') search?: string,
    @Query('type') type?: string,
    @Query('limit') limit?: number,
    @Query('category') category?: string,
    @Req() req?: any,
  ) {
    return this.reportsService.getAllTraceability({
      search,
      type,
      limit,
      category: resolveRequestCategory(category, req) || undefined,
    });
  }

  @Get('traceability/:jobCardNo')
  getTraceability(
    @Param('jobCardNo') jobCardNo: string,
    @Query('category') category?: string,
    @Req() req?: any,
  ) {
    return this.reportsService.getTraceability(
      jobCardNo,
      resolveRequestCategory(category, req) || undefined,
    );
  }

  @Get('daily-movement-wip')
  getDailyMovementWipReport(
    @Query('date') date?: string,
    @Query('overdelayDays') overdelayDays?: number,
    @Query('category') category?: string,
    @Req() req?: any,
  ) {
    return this.reportsService.getDailyMovementWipReport(
      date,
      overdelayDays,
      resolveRequestCategory(category, req) || undefined,
    );
  }

  @Get('export')
  async exportData(
    @Query('type') type: string,
    @Query('category') category: string | undefined,
    @Res() res: any,
    @Req() req?: any,
  ) {
    const data = await this.reportsService.exportData(
      type,
      resolveRequestCategory(category, req) || undefined,
    );
    const safeType = String(type || 'report').replace(/[^a-zA-Z0-9\-_]/g, '');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeType}-export.csv"`);
    return res.send(data);
  }
}

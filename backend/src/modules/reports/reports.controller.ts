import { Controller, Get, UseGuards, Param, Query, Res } from '@nestjs/common';
import { ReportsService } from './reports.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';

@UseGuards(JwtAuthGuard)
@Controller('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('dashboard-summary')
  getDashboardSummary() {
    return this.reportsService.getDashboardSummary();
  }

  @Get('live-production-dashboard')
  getLiveProductionDashboard(@Query('shift') shift?: string) {
    return this.reportsService.getLiveProductionDashboard(shift);
  }

  @Get('rejection-summary')
  getRejectionSummary() {
    return this.reportsService.getRejectionSummary();
  }

  @Get('rejections')
  getRejectionsAlias() {
    return this.reportsService.getRejectionSummary();
  }

  @Get('rework-status')
  getReworkStatus() {
    return this.reportsService.getReworkStatus();
  }

  @Get('rework')
  getReworkAlias() {
    return this.reportsService.getReworkStatus();
  }

  @Get('daily-production')
  getDailyProduction() {
    return this.reportsService.getDailyProduction();
  }

  @Get('department-production-time')
  getDepartmentProductionAndTimeAnalysis(
    @Query('date') date?: string,
    @Query('month') month?: string,
    @Query('department') department?: string,
    @Query('parentDepartment') parentDepartment?: string,
    @Query('category') category?: string,
  ) {
    return this.reportsService.getDepartmentProductionAndTimeAnalysis({
      date,
      month,
      department,
      parentDepartment,
      category,
    });
  }

  @Get('wip')
  getWip() {
    return this.reportsService.getWip();
  }

  @Get('job-cards')
  getJobCards() {
    return this.reportsService.getJobCards();
  }

  @Get('dispatch')
  getDispatch() {
    return this.reportsService.getDispatch();
  }

  @Get('orders')
  getOrders() {
    return this.reportsService.getOrders();
  }

  @Get('traceability')
  getAllTraceability(
    @Query('search') search?: string,
    @Query('type') type?: string,
    @Query('limit') limit?: number,
  ) {
    return this.reportsService.getAllTraceability({ search, type, limit });
  }

  @Get('traceability/:jobCardNo')
  getTraceability(@Param('jobCardNo') jobCardNo: string) {
    return this.reportsService.getTraceability(jobCardNo);
  }

  @Get('daily-movement-wip')
  getDailyMovementWipReport(
    @Query('date') date?: string,
    @Query('overdelayDays') overdelayDays?: number,
  ) {
    return this.reportsService.getDailyMovementWipReport(date, overdelayDays);
  }

  @Get('export')
  async exportData(@Query('type') type: string, @Res() res: any) {
    const data = await this.reportsService.exportData(type);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=${type}-export.csv`);
    return res.send(data);
  }
}

import { Controller, Get, Patch, Post, Body, Param, UseGuards, Req } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { NotificationsService } from './notifications.service';
import { EmailAlertService, KpiLimitOverrides } from './email-alert.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../common/guards/rbac.guard';

@ApiTags('Notifications')
@Controller('notifications')
@UseGuards(JwtAuthGuard, RbacGuard)
@ApiBearerAuth()
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly emailAlertService: EmailAlertService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get all notifications for logged-in user' })
  async getNotifications(@Req() req: any) {
    const userId = req.user?.sub || req.user?.id || req.user?.userId;
    return this.notificationsService.getNotifications(userId);
  }

  @Get('kpi-check')
  @ApiOperation({ summary: 'Evaluate regular KPI metrics against default alert limits' })
  async checkKpis() {
    return this.emailAlertService.evaluateKpis();
  }

  @Post('kpi-alert/send')
  @ApiOperation({ summary: 'Evaluate KPIs and send SMTP email alert to admin recipients' })
  async sendKpiAlert(
    @Body() body: { sendEvenIfOk?: boolean; limits?: KpiLimitOverrides } = {},
    @Req() req: any,
  ) {
    const userId = req.user?.sub || req.user?.id || req.user?.userId;
    return this.emailAlertService.sendKpiAlertEmail({
      sendEvenIfOk: Boolean(body?.sendEvenIfOk),
      overrides: body?.limits || {},
      userId,
    });
  }

  @Patch('read-all')
  @ApiOperation({ summary: 'Mark all notifications as read' })
  async markAllAsRead(@Req() req: any) {
    const userId = req.user?.sub || req.user?.id || req.user?.userId;
    return this.notificationsService.markAllAsRead(userId);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark notification as read' })
  async markAsRead(@Param('id') id: string, @Req() req: any) {
    const userId = req.user?.sub || req.user?.id || req.user?.userId;
    return this.notificationsService.markAsRead(id, userId);
  }
}

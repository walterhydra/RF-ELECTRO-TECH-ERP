import { Module } from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { NotificationsController } from './notifications.controller';
import { EmailAlertService } from './email-alert.service';
import { PrismaModule } from '../../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  providers: [NotificationsService, EmailAlertService],
  controllers: [NotificationsController],
  exports: [EmailAlertService],
})
export class NotificationsModule {}

import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RmStoreController } from './rm-store.controller';
import { RmStorePublicController } from './rm-store-public.controller';
import { RmStoreService } from './rm-store.service';
import { RmStoreExtService } from './rm-store-ext.service';

@Module({
  imports: [PrismaModule, NotificationsModule],
  controllers: [RmStoreController, RmStorePublicController],
  providers: [RmStoreService, RmStoreExtService],
  exports: [RmStoreService, RmStoreExtService],
})
export class RmStoreModule {}

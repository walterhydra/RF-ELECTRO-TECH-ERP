import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { RmStoreController } from './rm-store.controller';
import { RmStoreService } from './rm-store.service';

@Module({
  imports: [PrismaModule],
  controllers: [RmStoreController],
  providers: [RmStoreService],
  exports: [RmStoreService],
})
export class RmStoreModule {}

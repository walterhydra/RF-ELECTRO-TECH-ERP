import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards, Request, UseInterceptors, UploadedFile, BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { DispatchesService } from './dispatches.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RbacGuard } from '../../common/guards/rbac.guard';
import { RequirePermissions } from '../../common/decorators/require-permissions.decorator';
import { diskStorage } from 'multer';
import { extname } from 'path';
import * as fs from 'fs';
import { Public } from '../../common/decorators/public.decorator';
import { resolveRequestCategory } from '../../common/utils/job-category.util';

@Controller('dispatches')
@UseGuards(JwtAuthGuard, RbacGuard)
export class DispatchesController {
  constructor(private readonly dispatchesService: DispatchesService) {}

  @Post()
  @RequirePermissions('production.manage', 'sales.po.manage')
  createDispatch(@Body() data: any, @Request() req) {
    const createdById = req.user?.sub || req.user?.id || req.user?.userId;
    const reqCategory = resolveRequestCategory(data?.expectedCategory || data?.category, req);
    const payload = reqCategory ? { ...data, expectedCategory: data?.expectedCategory || reqCategory } : data;
    return this.dispatchesService.createDispatch(payload, createdById);
  }

  @Patch([':id/confirm-delivery', ':id/delivery'])
  @RequirePermissions('production.manage', 'sales.po.manage')
  @UseInterceptors(FileInterceptor('deliveryPhoto', {
    storage: diskStorage({
      destination: (req, file, cb) => {
        const dest = './uploads/deliveries';
        if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
        cb(null, dest);
      },
      filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        const safeExt = (extname(file.originalname || '').toLowerCase().match(/^\.(jpe?g|png|webp|gif)$/)?.[0]) || '.jpg';
        cb(null, file.fieldname + '-' + uniqueSuffix + safeExt);
      }
    }),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
      const mimeOk = /^image\/(jpeg|jpg|png|webp|gif)$/i.test(file.mimetype || '');
      const extOk = /^\.(jpe?g|png|webp|gif)$/i.test(extname(file.originalname || ''));
      if (!mimeOk || !extOk) {
        cb(new BadRequestException('Only image files (JPEG, PNG, WEBP, GIF) are allowed for delivery proof.'), false);
        return;
      }
      cb(null, true);
    },
  }))
  updateDeliveryStatus(
    @Param('id') id: string,
    @Body() data: any,
    @Request() req: any,
    @UploadedFile() file?: Express.Multer.File
  ) {
    if (file) {
      data.deliveryPhotoUrl = `/uploads/deliveries/${file.filename}`;
    } else if (data?.deliveryPhotoUrl && typeof data.deliveryPhotoUrl === 'string') {
      const trimmedUrl = data.deliveryPhotoUrl.trim();
      const isSafeUrl =
        trimmedUrl === '' ||
        /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(trimmedUrl) ||
        /^\/uploads\/deliveries\//i.test(trimmedUrl) ||
        /^https?:\/\//i.test(trimmedUrl);
      if (!isSafeUrl) {
        throw new BadRequestException('Invalid delivery photo URL format.');
      }
      data.deliveryPhotoUrl = trimmedUrl;
    }
    const reqCategory = resolveRequestCategory(data?.expectedCategory || data?.category, req);
    return this.dispatchesService.updateDeliveryStatus(id, data, reqCategory || undefined);
  }

  @Get()
  @RequirePermissions('production.view', 'sales.po.view')
  getAllDispatches(@Query('category') category?: string, @Request() req?: any) {
    const reqCategory = resolveRequestCategory(category, req);
    return this.dispatchesService.getAllDispatches(reqCategory || undefined);
  }

  @Get(':id')
  @RequirePermissions('production.view', 'sales.po.view')
  getDispatchById(@Param('id') id: string, @Query('category') category?: string, @Request() req?: any) {
    const reqCategory = resolveRequestCategory(category, req);
    return this.dispatchesService.getDispatchById(id, reqCategory || undefined);
  }

  @Delete(':id')
  @RequirePermissions('production.manage', 'sales.po.manage')
  deleteDispatch(@Param('id') id: string, @Query('category') category?: string, @Request() req?: any) {
    const reqCategory = resolveRequestCategory(category, req);
    return this.dispatchesService.deleteDispatch(id, req?.user, reqCategory || undefined);
  }
}

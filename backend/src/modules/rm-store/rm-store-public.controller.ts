import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RmStoreExtService } from './rm-store-ext.service';

@ApiTags('RM Store Public Supplier CAPA')
@Controller('rm-store/public')
export class RmStorePublicController {
  constructor(private readonly extService: RmStoreExtService) {}

  @Get('supplier-response/:token')
  @ApiOperation({ summary: 'Public link for supplier to view In-Process Rejection details (no ERP login required)' })
  getResponseForm(@Param('token') token: string) {
    return this.extService.getPublicSupplierResponse(token);
  }

  @Post('supplier-response/:token')
  @ApiOperation({ summary: 'Public submission endpoint for supplier CAPA response' })
  submitResponse(@Param('token') token: string, @Body() body: any) {
    return this.extService.submitPublicSupplierResponse(token, body);
  }
}

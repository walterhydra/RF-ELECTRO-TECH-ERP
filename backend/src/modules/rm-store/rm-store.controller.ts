import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RmStoreService } from './rm-store.service';

@ApiTags('RM Store')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('rm-store')
export class RmStoreController {
  constructor(private readonly service: RmStoreService) {}

  @Get('categories')
  @ApiOperation({ summary: 'List predefined RM Store main categories (RFMS1-RFMS10)' })
  listCategories() {
    return this.service.listCategories();
  }

  @Get('lookups')
  @ApiOperation({ summary: 'Get combined dropdown lookups for RM Store forms' })
  getLookups() {
    return this.service.getLookups();
  }

  @Get('dashboard')
  @ApiOperation({ summary: 'Get 11 real-time clickable RM Store dashboard metrics' })
  getDashboard(
    @Query('categoryId') categoryId?: string,
    @Query('month') month?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Request() req?: any,
  ) {
    return this.service.getDashboard({ categoryId, month, dateFrom, dateTo }, req?.user?.id);
  }

  // Suppliers (B)
  @Get('suppliers')
  listSuppliers(@Query('search') search?: string) {
    return this.service.listSuppliers(search);
  }

  @Get('suppliers/:id')
  getSupplierDetail(@Param('id') id: string) {
    return this.service.getSupplierDetail(id);
  }

  @Post('suppliers')
  createSupplier(@Body() body: any, @Request() req: any) {
    return this.service.createSupplier(body, req.user);
  }

  @Patch('suppliers/:id')
  updateSupplier(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.service.updateSupplier(id, body, req.user);
  }

  // Items (A)
  @Get('items/taxonomy')
  @ApiOperation({ summary: 'Get RFMS Sub Category 1 & 2 taxonomy for structured item codes' })
  getItemTaxonomy() {
    return this.service.getItemTaxonomy();
  }

  @Get('items/next-code')
  @ApiOperation({ summary: 'Auto-generate next sequential RFMS Material Code' })
  getNextItemCode(
    @Query('categoryId') categoryId?: string,
    @Query('subCategory1') subCategory1?: string,
    @Query('subCategory2') subCategory2?: string,
  ) {
    return this.service.getNextItemCode({ categoryId, subCategory1, subCategory2 });
  }

  @Get('items/check-duplicate')
  @ApiOperation({ summary: 'Check existing RM items with matching/similar name' })
  checkDuplicateItemName(
    @Query('name') name?: string,
    @Query('excludeId') excludeId?: string,
  ) {
    return this.service.checkDuplicateItemName(name, excludeId);
  }

  @Post('items/bulk-upsert')
  @ApiOperation({ summary: 'Bulk create or update RM Items from CSV/Excel template' })
  bulkUpsertItems(@Body() body: any, @Request() req: any) {
    return this.service.bulkUpsertItems(body, req.user);
  }

  @Get('items/:id/qr')
  @ApiOperation({ summary: 'Generate printable QR sticker payload for an RM Item' })
  getItemQr(@Param('id') id: string, @Query('origin') origin?: string) {
    return this.service.getItemQr(id, origin);
  }

  @Get('items')
  listItems(
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
    @Query('stockStatus') stockStatus?: string,
  ) {
    return this.service.listItems({ search, categoryId, stockStatus });
  }

  @Get('items/:id')
  getItemDetail(@Param('id') id: string) {
    return this.service.getItemDetail(id);
  }

  @Post('items')
  createItem(@Body() body: any, @Request() req: any) {
    return this.service.createItem(body, req.user);
  }

  @Patch('items/:id')
  updateItem(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.service.updateItem(id, body, req.user);
  }

  @Delete('items/:id')
  @ApiOperation({ summary: 'Delete unused RM Item (Admin only; blocked if history exists)' })
  deleteItem(@Param('id') id: string, @Request() req: any) {
    return this.service.deleteItem(id, req.user);
  }

  // SOP / TDS / MSDS Documents (C)
  @Get('documents')
  listDocuments(
    @Query('itemId') itemId?: string,
    @Query('docType') docType?: string,
    @Query('latestOnly') latestOnly?: string,
  ) {
    return this.service.listDocuments({ itemId, docType, latestOnly });
  }

  @Post('documents')
  uploadDocument(@Body() body: any, @Request() req: any) {
    return this.service.uploadDocument(body, req.user);
  }

  // Gate Entry, Store Verification, Purchase Approval & Unified History (2)
  @Get('gate-entries')
  listGateEntries(
    @Query('date') date?: string,
    @Query('month') month?: string,
    @Query('year') year?: string,
    @Query('itemId') itemId?: string,
    @Query('categoryId') categoryId?: string,
    @Query('overallStatus') overallStatus?: string,
    @Query('routingType') routingType?: string,
    @Query('purchaseApprovalStatus') purchaseApprovalStatus?: string,
    @Query('storeStatus') storeStatus?: string,
    @Query('iqcStatus') iqcStatus?: string,
  ) {
    return this.service.listGateEntries({
      date,
      month,
      year,
      itemId,
      categoryId,
      overallStatus,
      routingType,
      purchaseApprovalStatus,
      storeStatus,
      iqcStatus,
    });
  }

  @Get('gate-entries/:id')
  getGateEntryDetail(@Param('id') id: string) {
    return this.service.getGateEntryDetail(id);
  }

  @Post('gate-entries')
  createGateEntry(@Body() body: any, @Request() req: any) {
    return this.service.createGateEntry(body, req.user);
  }

  @Patch('gate-entries/:id/store-verify')
  verifyStoreReceipt(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.service.verifyStoreReceipt(id, body, req.user);
  }

  @Patch('gate-entry-items/:itemId/store-verify')
  verifyStoreReceiptItem(@Param('itemId') itemId: string, @Body() body: any, @Request() req: any) {
    return this.service.verifyStoreReceiptItem(itemId, body, req.user);
  }

  @Patch('gate-entry-items/:itemId/purchase-approval')
  submitPurchaseApproval(@Param('itemId') itemId: string, @Body() body: any, @Request() req: any) {
    return this.service.submitPurchaseApproval(itemId, body, req.user);
  }

  @Delete('gate-entries/:id')
  deleteGateEntry(@Param('id') id: string, @Request() req: any) {
    return this.service.deleteGateEntry(id, req.user);
  }

  // IQC (3)
  @Get('iqc')
  listIqcQueue(
    @Query('status') status?: string,
    @Query('date') date?: string,
    @Query('month') month?: string,
    @Query('year') year?: string,
    @Query('itemId') itemId?: string,
    @Query('categoryId') categoryId?: string,
  ) {
    return this.service.listIqcQueue({ status, date, month, year, itemId, categoryId });
  }

  @Post('iqc/:gateEntryId/inspect')
  submitIqcInspection(@Param('gateEntryId') gateEntryId: string, @Body() body: any, @Request() req: any) {
    return this.service.submitIqcInspection(gateEntryId, body, req.user);
  }

  @Patch('batches/:batchId/release-hold')
  releaseHoldBatch(@Param('batchId') batchId: string, @Body() body: any, @Request() req: any) {
    return this.service.releaseHoldBatch(batchId, body, req.user);
  }

  // Inventory & Ledger (4)
  @Get('inventory')
  getInventoryOverview(
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
    @Query('bucket') bucket?: string,
    @Request() req?: any,
  ) {
    return this.service.getInventoryOverview({ search, categoryId, bucket }, req?.user?.id);
  }

  @Get('transactions')
  getTransactions(
    @Query('itemId') itemId?: string,
    @Query('bucket') bucket?: string,
    @Query('txType') txType?: string,
    @Query('date') date?: string,
    @Query('month') month?: string,
    @Query('year') year?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
  ) {
    return this.service.getTransactions({ itemId, bucket, txType, date, month, year, dateFrom, dateTo });
  }

  // Issue & Return (5)
  @Get('issues')
  listIssues(
    @Query('itemId') itemId?: string,
    @Query('departmentId') departmentId?: string,
    @Query('jobCardId') jobCardId?: string,
    @Query('date') date?: string,
    @Query('month') month?: string,
  ) {
    return this.service.listIssues({ itemId, departmentId, jobCardId, date, month });
  }

  @Post('issues')
  createIssue(@Body() body: any, @Request() req: any) {
    return this.service.createIssue(body, req.user);
  }

  @Get('returns')
  listReturns(
    @Query('itemId') itemId?: string,
    @Query('departmentId') departmentId?: string,
    @Query('date') date?: string,
    @Query('month') month?: string,
  ) {
    return this.service.listReturns({ itemId, departmentId, date, month });
  }

  @Post('returns')
  createReturn(@Body() body: any, @Request() req: any) {
    return this.service.createReturn(body, req.user);
  }

  // Shelf Life (6)
  @Get('shelf-life')
  getShelfLifeOverview(@Query('categoryId') categoryId?: string, @Request() req?: any) {
    return this.service.getShelfLifeOverview({ categoryId }, req?.user?.id);
  }

  // Scrap (7)
  @Get('scraps')
  listScraps(
    @Query('status') status?: string,
    @Query('departmentId') departmentId?: string,
    @Query('month') month?: string,
  ) {
    return this.service.listScraps({ status, departmentId, month });
  }

  @Post('scraps')
  createScrap(@Body() body: any, @Request() req: any) {
    return this.service.createScrap(body, req.user);
  }

  @Patch('scraps/:id/status')
  updateScrapStatus(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.service.updateScrapStatus(id, body, req.user);
  }

  // Purchase Requests (E)
  @Get('purchase-requests')
  listPurchaseRequests(
    @Query('status') status?: string,
    @Query('departmentId') departmentId?: string,
    @Query('itemId') itemId?: string,
  ) {
    return this.service.listPurchaseRequests({ status, departmentId, itemId });
  }

  @Post('purchase-requests')
  createPurchaseRequest(@Body() body: any, @Request() req: any) {
    return this.service.createPurchaseRequest(body, req.user);
  }

  @Patch('purchase-requests/:id/status')
  updatePurchaseRequestStatus(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.service.updatePurchaseRequestStatus(id, body, req.user);
  }

  // Consumption Monitoring (D)
  @Get('consumption')
  getConsumptionReport(
    @Query('date') date?: string,
    @Query('month') month?: string,
    @Query('year') year?: string,
    @Query('departmentId') departmentId?: string,
    @Query('jobCardId') jobCardId?: string,
    @Query('itemId') itemId?: string,
  ) {
    return this.service.getConsumptionReport({ date, month, year, departmentId, jobCardId, itemId });
  }

  // 12 Reports (F)
  @Get('reports/:reportType')
  getReport(@Param('reportType') reportType: string, @Query() query: Record<string, string>, @Request() req: any) {
    return this.service.getReport(reportType, query, req?.user?.id);
  }
}

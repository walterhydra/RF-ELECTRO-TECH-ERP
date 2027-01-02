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
import { RmStoreExtService } from './rm-store-ext.service';
import { assertUuid } from './rm-store.helpers';

@ApiTags('RM Store')
@ApiBearerAuth('access-token')
@UseGuards(JwtAuthGuard)
@Controller('rm-store')
export class RmStoreController {
  constructor(
    private readonly service: RmStoreService,
    private readonly extService: RmStoreExtService,
  ) {}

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

  // Suppliers (B / Module 9)
  @Get('suppliers/score-config')
  getScoreConfigs() {
    return this.extService.getScoreConfigs();
  }

  @Patch('suppliers/score-config')
  updateScoreConfigs(@Body() body: any, @Request() req: any) {
    return this.extService.updateScoreConfigs(body, req.user);
  }

  @Post('suppliers/performance-reports/generate')
  generateMonthlySupplierReport(@Body() body: any, @Request() req: any) {
    return this.extService.generateMonthlySupplierReport(body?.reportMonth, req.user);
  }

  @Get('suppliers/performance-reports')
  listSupplierPerformanceReports(@Query('reportMonth') reportMonth?: string, @Query('supplierId') supplierId?: string) {
    return this.extService.listSupplierPerformanceReports(reportMonth, supplierId);
  }

  @Post('suppliers/register')
  registerSupplier(@Body() body: any, @Request() req: any) {
    return this.extService.registerSupplier(body, req.user);
  }

  @Patch('suppliers/:id/approve')
  approveSupplier(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.extService.approveSupplier(assertUuid(id, 'Supplier'), body, req.user);
  }

  @Patch('suppliers/:id/block')
  blockSupplier(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.extService.blockSupplier(assertUuid(id, 'Supplier'), body, req.user);
  }

  @Patch('suppliers/:id/unblock')
  unblockSupplier(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.extService.unblockSupplier(assertUuid(id, 'Supplier'), body, req.user);
  }

  @Get('suppliers')
  listSuppliers(@Query('search') search?: string) {
    return this.service.listSuppliers(search);
  }

  @Get('suppliers/:id')
  getSupplierDetail(@Param('id') id: string) {
    return this.service.getSupplierDetail(assertUuid(id, 'Supplier'));
  }

  @Post('suppliers')
  createSupplier(@Body() body: any, @Request() req: any) {
    return this.service.createSupplier(body, req.user);
  }

  @Patch('suppliers/:id')
  updateSupplier(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.service.updateSupplier(assertUuid(id, 'Supplier'), body, req.user);
  }

  @Delete('suppliers/:id')
  @ApiOperation({ summary: 'Delete unused RM Supplier (Admin only; blocked if history exists)' })
  deleteSupplier(@Param('id') id: string, @Request() req: any) {
    return this.extService.deleteSupplier(assertUuid(id, 'Supplier'), req.user);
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
    return this.service.getItemQr(assertUuid(id, 'Item'), origin);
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
    return this.service.getItemDetail(assertUuid(id, 'Item'));
  }

  @Post('items')
  createItem(@Body() body: any, @Request() req: any) {
    return this.service.createItem(body, req.user);
  }

  @Patch('items/:id')
  updateItem(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.service.updateItem(assertUuid(id, 'Item'), body, req.user);
  }

  @Delete('items/:id')
  @ApiOperation({ summary: 'Delete unused RM Item (Admin only; blocked if history exists)' })
  deleteItem(@Param('id') id: string, @Request() req: any) {
    return this.service.deleteItem(assertUuid(id, 'Item'), req.user);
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

  @Delete('documents/:id')
  @ApiOperation({ summary: 'Delete SOP/TDS/MSDS document version (Admin only)' })
  deleteDocument(@Param('id') id: string, @Request() req: any) {
    return this.extService.deleteDocument(assertUuid(id, 'Document'), req.user);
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
    return this.service.getGateEntryDetail(assertUuid(id, 'Gate Entry'));
  }

  @Post('gate-entries')
  createGateEntry(@Body() body: any, @Request() req: any) {
    return this.service.createGateEntry(body, req.user);
  }

  @Patch('gate-entries/:id/store-verify')
  verifyStoreReceipt(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.service.verifyStoreReceipt(assertUuid(id, 'Gate Entry'), body, req.user);
  }

  @Patch('gate-entry-items/:itemId/store-verify')
  verifyStoreReceiptItem(@Param('itemId') itemId: string, @Body() body: any, @Request() req: any) {
    return this.service.verifyStoreReceiptItem(assertUuid(itemId, 'Gate Entry Item'), body, req.user);
  }

  @Patch('gate-entry-items/:itemId/purchase-approval')
  submitPurchaseApproval(@Param('itemId') itemId: string, @Body() body: any, @Request() req: any) {
    return this.service.submitPurchaseApproval(assertUuid(itemId, 'Gate Entry Item'), body, req.user);
  }

  @Delete('gate-entries/:id')
  deleteGateEntry(@Param('id') id: string, @Request() req: any) {
    return this.service.deleteGateEntry(assertUuid(id, 'Gate Entry'), req.user);
  }

  // IQC (3 / Module 2 & 8)
  @Get('iqc/audit-logs')
  getIqcAuditLogs(@Query('gateEntryItemId') gateEntryItemId?: string) {
    return this.extService.getIqcAuditLogs(gateEntryItemId ? assertUuid(gateEntryItemId, 'Gate Entry Item') : undefined);
  }

  @Patch('iqc/:itemId/admin-edit')
  adminEditIqcRecord(@Param('itemId') itemId: string, @Body() body: any, @Request() req: any) {
    return this.extService.adminEditIqcRecord(assertUuid(itemId, 'IQC Item'), body, req.user);
  }

  @Delete('iqc/:itemId/admin-delete')
  adminDeleteIqcRecord(@Param('itemId') itemId: string, @Body() body: any, @Request() req: any) {
    return this.extService.adminDeleteIqcRecord(assertUuid(itemId, 'IQC Item'), body, req.user);
  }

  @Get('in-process-rejections')
  listInProcessRejections(
    @Query('itemId') itemId?: string,
    @Query('supplierId') supplierId?: string,
    @Query('status') status?: string,
  ) {
    return this.extService.listInProcessRejections({ itemId, supplierId, status });
  }

  @Post('in-process-rejections')
  createInProcessRejection(@Body() body: any, @Request() req: any) {
    const origin = req?.headers?.origin || (req?.headers?.host ? `${req.protocol || 'https'}://${req.headers.host}` : undefined);
    return this.extService.createInProcessRejection(body, req.user, origin);
  }

  @Patch('in-process-rejections/:id/review')
  updateRejectionReviewStatus(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.extService.updateRejectionReviewStatus(assertUuid(id, 'In-Process Rejection'), body, req.user);
  }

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
    return this.service.submitIqcInspection(assertUuid(gateEntryId, 'Gate Entry'), body, req.user);
  }

  @Patch('batches/:batchId/release-hold')
  releaseHoldBatch(@Param('batchId') batchId: string, @Body() body: any, @Request() req: any) {
    return this.service.releaseHoldBatch(assertUuid(batchId, 'Batch'), body, req.user);
  }

  // Inventory & Ledger (4 / Module 3)
  @Get('inventory')
  getInventoryOverview(
    @Query('search') search?: string,
    @Query('categoryId') categoryId?: string,
    @Query('subCategory1') subCategory1?: string,
    @Query('subCategory2') subCategory2?: string,
    @Query('bucket') bucket?: string,
    @Request() req?: any,
  ) {
    return this.service.getInventoryOverview({ search, categoryId, subCategory1, subCategory2, bucket }, req?.user?.id);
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

  @Post('inventory/corrections')
  @ApiOperation({ summary: 'Record physical stock correction with mandatory reason and audit log' })
  createStockCorrection(@Body() body: any, @Request() req: any) {
    return this.service.createStockCorrection(body, req.user);
  }

  // Issue & Return (5 / Module 4)
  @Get('issues')
  listIssues(
    @Query('itemId') itemId?: string,
    @Query('categoryId') categoryId?: string,
    @Query('subCategory1') subCategory1?: string,
    @Query('subCategory2') subCategory2?: string,
    @Query('departmentId') departmentId?: string,
    @Query('jobCardId') jobCardId?: string,
    @Query('issueNo') issueNo?: string,
    @Query('date') date?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('timeFrom') timeFrom?: string,
    @Query('timeTo') timeTo?: string,
    @Query('month') month?: string,
  ) {
    return this.service.listIssues({
      itemId,
      categoryId,
      subCategory1,
      subCategory2,
      departmentId,
      jobCardId,
      issueNo,
      date,
      dateFrom,
      dateTo,
      timeFrom,
      timeTo,
      month,
    });
  }

  @Post('issues')
  createIssue(@Body() body: any, @Request() req: any) {
    return this.service.createIssue(body, req.user);
  }

  @Delete('issues/:id')
  @ApiOperation({ summary: 'Delete Material Issue and restore LIVE stock (Admin only)' })
  deleteIssue(@Param('id') id: string, @Request() req: any) {
    return this.extService.deleteIssue(assertUuid(id, 'Material Issue'), req.user);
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

  @Delete('returns/:id')
  @ApiOperation({ summary: 'Delete Material Return and reverse LIVE stock (Admin only)' })
  deleteReturn(@Param('id') id: string, @Request() req: any) {
    return this.extService.deleteReturn(assertUuid(id, 'Material Return'), req.user);
  }

  // Shelf Life (6 / Module 5)
  @Get('shelf-life')
  getShelfLifeOverview(@Query('categoryId') categoryId?: string, @Request() req?: any) {
    return this.service.getShelfLifeOverview({ categoryId }, req?.user?.id);
  }

  @Get('expiry-extensions')
  listExpiryExtensions(@Query('status') status?: string) {
    return this.extService.listExpiryExtensions(status);
  }

  @Post('expiry-extensions')
  createExpiryExtension(@Body() body: any, @Request() req: any) {
    return this.extService.createExpiryExtension(body, req.user);
  }

  @Patch('expiry-extensions/:id/decision')
  decideExpiryExtension(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.extService.decideExpiryExtension(assertUuid(id, 'Expiry Extension'), body, req.user);
  }

  @Delete('expiry-extensions/:id')
  @ApiOperation({ summary: 'Delete Expiry Extension request and revert if approved (Admin only)' })
  deleteExpiryExtension(@Param('id') id: string, @Request() req: any) {
    return this.extService.deleteExpiryExtension(assertUuid(id, 'Expiry Extension'), req.user);
  }

  // Scrap (7 / Module 6)
  @Get('scraps/eligible-expired')
  getEligibleExpiredBatchesForScrap() {
    return this.extService.getEligibleExpiredBatchesForScrap();
  }

  @Get('scraps/extended')
  listExtendedScraps(
    @Query('date') date?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('month') month?: string,
    @Query('status') status?: string,
    @Query('scrapMaterialName') scrapMaterialName?: string,
    @Query('scrapProcess') scrapProcess?: string,
    @Query('purchasingBusinessName') purchasingBusinessName?: string,
    @Query('scrapNo') scrapNo?: string,
  ) {
    return this.extService.listExtendedScraps({
      date,
      dateFrom,
      dateTo,
      month,
      status,
      scrapMaterialName,
      scrapProcess,
      purchasingBusinessName,
      scrapNo,
    });
  }

  @Post('scraps/extended')
  createExtendedScrap(@Body() body: any, @Request() req: any) {
    return this.extService.createExtendedScrap(body, req.user);
  }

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
    return this.service.updateScrapStatus(assertUuid(id, 'Scrap'), body, req.user);
  }

  @Delete('scraps/:id')
  @ApiOperation({ summary: 'Delete Scrap record and restore stock if applicable (Admin only)' })
  deleteScrap(@Param('id') id: string, @Request() req: any) {
    return this.extService.deleteScrap(assertUuid(id, 'Scrap'), req.user);
  }

  // Purchase Requests (E / Module 10 & 11)
  @Get('purchase-requests/open-po-pi')
  getOpenPoPiList(@Query('type') type?: string) {
    return this.extService.getOpenPoPiList(type);
  }

  @Get('purchase-requests/dashboard')
  getPurchaseRequestDashboard() {
    return this.service.getPurchaseRequestDashboard();
  }

  @Get('purchase-requests')
  listPurchaseRequests(
    @Query('status') status?: string,
    @Query('departmentId') departmentId?: string,
    @Query('departmentName') departmentName?: string,
    @Query('itemId') itemId?: string,
    @Query('purchaserName') purchaserName?: string,
    @Query('requestedByName') requestedByName?: string,
    @Query('priority') priority?: string,
    @Query('purchaseType') purchaseType?: string,
    @Query('dateFrom') dateFrom?: string,
    @Query('dateTo') dateTo?: string,
    @Query('targetDate') targetDate?: string,
    @Query('search') search?: string,
    @Query('sortBy') sortBy?: string,
  ) {
    return this.service.listPurchaseRequests({
      status,
      departmentId,
      departmentName,
      itemId,
      purchaserName,
      requestedByName,
      priority,
      purchaseType,
      dateFrom,
      dateTo,
      targetDate,
      search,
      sortBy,
    });
  }

  @Post('purchase-requests')
  createPurchaseRequest(@Body() body: any, @Request() req: any) {
    return this.service.createPurchaseRequest(body, req.user);
  }

  @Patch('purchase-requests/:id/status')
  updatePurchaseRequestStatus(@Param('id') id: string, @Body() body: any, @Request() req: any) {
    return this.service.updatePurchaseRequestStatus(assertUuid(id, 'Purchase Request'), body, req.user);
  }

  @Delete('purchase-requests/:id')
  @ApiOperation({ summary: 'Delete Purchase Request if not linked to Gate Entries (Admin only)' })
  deletePurchaseRequest(@Param('id') id: string, @Request() req: any) {
    return this.extService.deletePurchaseRequest(assertUuid(id, 'Purchase Request'), req.user);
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

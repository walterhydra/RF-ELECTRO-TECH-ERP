import { Injectable, NotFoundException, BadRequestException, ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { EmailAlertService } from '../notifications/email-alert.service';
import { assertCategoryMatches, normalizeCategory, resolveEffectiveJobCategory } from '../../common/utils/job-category.util';

@Injectable()
export class DispatchesService {
  constructor(
    private prisma: PrismaService,
    private emailAlertService: EmailAlertService,
  ) {}

  async createDispatch(data: any, userId: string) {
    const dispatchedQty = Number(data.dispatchedQty);
    if (!Number.isFinite(dispatchedQty) || !Number.isInteger(dispatchedQty) || dispatchedQty <= 0) {
      throw new BadRequestException('Dispatched quantity must be a positive whole number.');
    }

    const rawJobCardRef = String(data.jobCardId || data.jobCardNo || '').trim();
    if (!rawJobCardRef) {
      throw new BadRequestException('Job Card ID is required to create a dispatch.');
    }

    // Safely resolve actor userId (avoid FK failure if JWT payload lacks id)
    let resolvedUserId = userId;
    if (!resolvedUserId) {
      const fallbackUser = await this.prisma.user.findFirst({ select: { id: true } });
      resolvedUserId = fallbackUser?.id || '';
    }

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawJobCardRef);

    // Resolve JobCard whether caller passed parent UUID, jobCardNo, or SubJobCard ID/No
    let resolvedJobCardId: string | null = null;
    const directJc = await this.prisma.jobCard.findFirst({
      where: isUuid ? { id: rawJobCardRef } : { jobCardNo: { equals: rawJobCardRef, mode: 'insensitive' } },
      select: { id: true },
    });
    if (directJc) {
      resolvedJobCardId = directJc.id;
    } else {
      const subCard = await this.prisma.subJobCard.findFirst({
        where: isUuid ? { id: rawJobCardRef } : { subJobCardNo: { equals: rawJobCardRef, mode: 'insensitive' } },
        select: { jobCardId: true },
      });
      if (subCard) resolvedJobCardId = subCard.jobCardId;
    }
    if (!resolvedJobCardId) {
      throw new NotFoundException(`Job Card "${rawJobCardRef}" not found.`);
    }

    // Retry the WHOLE transaction on P2002 (never retry inside an aborted PostgreSQL transaction!)
    let result: { dispatch: any; jobCard: any; dispatchNo: string } | null = null;
    let lastErr: any = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        result = await this.prisma.$transaction(async (tx) => {
          const jc = await tx.jobCard.findUnique({
            where: { id: resolvedJobCardId! },
            include: {
              customerPO: { include: { customer: true } },
              product: true,
              processFlowMaster: true,
              subJobCards: { include: { currentStage: true } },
            },
          });

          if (!jc) {
            throw new NotFoundException('Job Card not found');
          }

          const expectedCategory = data.expectedCategory || data.category;
          const jobCategory = assertCategoryMatches(expectedCategory, jc);

          const hasCompletedSub = (jc.subJobCards || []).some((s: any) => s.status === 'COMPLETED');
          const allAtFinalStage =
            (jc.subJobCards || []).length > 0 &&
            (jc.subJobCards || []).every((s: any) => {
              const stName = String(s.currentStage?.name || '').toUpperCase();
              return (
                s.status === 'COMPLETED' ||
                s.status === 'REJECTED_SCRAP' ||
                stName.includes('PACK') ||
                stName.includes('DISPATCH')
              );
            });
          const isDispatchableStatus =
            jc.status === 'COMPLETED' ||
            jc.status === 'READY_FOR_DISPATCH' ||
            jc.status === 'DISPATCHED' ||
            hasCompletedSub ||
            allAtFinalStage;

          if (!isDispatchableStatus) {
            const curStage = jc.subJobCards?.[0]?.currentStage?.name || jc.status;
            throw new BadRequestException(
              `Job Card ${jc.jobCardNo} is currently at "${curStage}" and is not ready for dispatch yet. Please complete the final stage first.`,
            );
          }

          // Compute remaining dispatchable good qty (accounting for rejections/scrap & prior partial dispatches)
          const totalRejected = (jc.subJobCards || []).reduce((sum: number, s: any) => sum + Number(s.qtyRejected || 0), 0);
          const baseQty = Number(jc.totalPcbQty || jc.custPnlQty || jc.totalQty || 0);
          const maxGoodQty = Math.max(0, baseQty - totalRejected);
          const existingDispatches = await tx.dispatch.aggregate({
            where: { jobCardId: jc.id },
            _sum: { dispatchedQty: true },
          });
          const alreadyDispatched = Number(existingDispatches?._sum?.dispatchedQty || 0);
          const remainingQty = Math.max(0, maxGoodQty - alreadyDispatched);

          if (baseQty > 0 && dispatchedQty > remainingQty) {
            throw new BadRequestException(
              `Dispatched quantity (${dispatchedQty}) exceeds remaining dispatchable good quantity (${remainingQty} of ${maxGoodQty} PCBs).`,
            );
          }

          // Resolve destination safely (non-null column in DB)
          const rawDest = String(data.destination || '').trim();
          const fallbackDest =
            jc.customerPO?.customer?.address ||
            (jc.customerPO?.customer?.companyName ? `${jc.customerPO.customer.companyName} - Store` : '') ||
            (jc.customerCode ? `${jc.customerCode} - Store` : '');
          const finalDestination = rawDest || fallbackDest;
          if (!finalDestination) {
            throw new BadRequestException('Destination / delivery address is required for dispatch.');
          }

          // Generate unique category-scoped Dispatch No using MAX existing sequence (safe after deletions!)
          const prefix = `DSP-${jobCategory}-`;
          const existingNos = await tx.dispatch.findMany({
            where: { dispatchNo: { startsWith: prefix } },
            select: { dispatchNo: true },
          });
          let maxSeq = 0;
          for (const row of existingNos) {
            const numPart = parseInt(String(row.dispatchNo || '').slice(prefix.length), 10);
            if (Number.isFinite(numPart) && numPart > maxSeq) maxSeq = numPart;
          }
          const dNo = `${prefix}${String(maxSeq + 1 + attempt).padStart(4, '0')}`;

          const created = await tx.dispatch.create({
            data: {
              dispatchNo: dNo,
              category: jobCategory,
              jobCardId: jc.id,
              dispatchedQty,
              destination: finalDestination,
              vehicleNo: data.vehicleNo ? String(data.vehicleNo).trim().toUpperCase() : null,
              courierName: data.courierName ? String(data.courierName).trim() : null,
              deliveryPartner: data.deliveryPartner ? String(data.deliveryPartner).trim() : null,
              driverName: data.driverName ? String(data.driverName).trim() : null,
              contactNumber: data.contactNumber ? String(data.contactNumber).trim() : null,
              trackingLrNo: data.trackingLrNo ? String(data.trackingLrNo).trim().toUpperCase() : null,
              dispatchRemarks: data.dispatchRemarks ? String(data.dispatchRemarks).trim() : null,
              createdById: resolvedUserId,
            },
          });

          // Mark DISPATCHED only once full good quantity is dispatched (keep READY_FOR_DISPATCH on partial)
          const totalDispatchedAfter = alreadyDispatched + dispatchedQty;
          const nextStatus = baseQty > 0 && totalDispatchedAfter < maxGoodQty ? 'READY_FOR_DISPATCH' : 'DISPATCHED';
          await tx.jobCard.update({
            where: { id: jc.id },
            data: {
              status: nextStatus,
              ...(jc.completedAt ? {} : { completedAt: new Date() }),
            },
          });

          return { dispatch: created, jobCard: jc, dispatchNo: dNo };
        });
        break;
      } catch (err: any) {
        lastErr = err;
        if (err?.code === 'P2002' && attempt < 4) {
          continue;
        }
        throw err;
      }
    }

    if (!result) {
      throw lastErr || new BadRequestException('Failed to create dispatch. Please try again.');
    }
    const { dispatch, jobCard, dispatchNo } = result;

    // Non-blocking Notification for Customer Portal (never fail dispatch HTTP response if notification fails!)
    if (jobCard.customerPO?.customerId) {
      try {
        const portalUsers = await this.prisma.customerPortalAccess.findMany({
          where: { customerId: jobCard.customerPO.customerId }
        });

        for (const portalUser of portalUsers) {
          await this.prisma.notification.create({
            data: {
              recipientCustomerId: portalUser.id,
              type: 'DISPATCH_ALERT',
              title: `Order Dispatched: ${dispatchNo}`,
              message: `Your order for Job Card ${jobCard.jobCardNo} has been dispatched. Qty: ${data.dispatchedQty}. Tracking: ${data.trackingLrNo || 'N/A'}.`,
              referenceEntityType: 'Dispatch',
              referenceEntityId: dispatch.id
            }
          });
        }
      } catch {
        // Non-blocking notification failure should not rollback/fail a completed dispatch
      }
    }

    // Non-blocking free SMTP email alert for Dispatch Created (Admin + Customer email)
    this.emailAlertService
      .sendDispatchCreatedAlert({
        dispatch,
        jobCard,
        customer: jobCard.customerPO?.customer,
      })
      .catch(() => null);

    return dispatch;
  }

  async updateDeliveryStatus(id: string, data: any, expectedCategory?: string) {
    const cleanId = String(id || '').trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId);
    const dispatch = await this.prisma.dispatch.findFirst({
      where: isUuid ? { id: cleanId } : { dispatchNo: { equals: cleanId, mode: 'insensitive' } },
      include: {
        jobCard: {
          include: {
            customerPO: { include: { customer: true } },
            product: { select: { specCardNo: true } },
            processFlowMaster: { select: { name: true, category: true } },
          },
        },
      },
    });

    if (!dispatch) {
      throw new NotFoundException('Dispatch not found');
    }

    if (expectedCategory && dispatch.jobCard) {
      assertCategoryMatches(expectedCategory, dispatch.jobCard);
    }

    const nextDeliveryStatus = data.deliveryStatus || dispatch.deliveryStatus;
    if (dispatch.deliveryStatus === 'DELIVERED' && nextDeliveryStatus !== 'DELIVERED') {
      throw new BadRequestException('Cannot revert a DELIVERED dispatch to a non-delivered status.');
    }

    const updated = await this.prisma.dispatch.update({
      where: { id: dispatch.id },
      data: {
        deliveryStatus: nextDeliveryStatus,
        deliveryPhotoUrl: data.deliveryPhotoUrl !== undefined ? data.deliveryPhotoUrl : dispatch.deliveryPhotoUrl,
        deliveredByName: data.deliveredByName || dispatch.deliveredByName,
        deliveredAt: nextDeliveryStatus === 'DELIVERED' ? (dispatch.deliveredAt || new Date()) : dispatch.deliveredAt,
        receiverName: data.receiverName !== undefined ? data.receiverName : dispatch.receiverName,
        receiverMobile: data.receiverMobile !== undefined ? data.receiverMobile : dispatch.receiverMobile,
        deliveryRemarks: data.deliveryRemarks !== undefined ? data.deliveryRemarks : dispatch.deliveryRemarks,
        failureReason: data.failureReason !== undefined ? data.failureReason : dispatch.failureReason,
      }
    });

    if (data.deliveryStatus === 'DELIVERED') {
      // Only mark Job Card DELIVERED once full good quantity has been delivered
      const jcFull = await this.prisma.jobCard.findUnique({
        where: { id: dispatch.jobCardId },
        include: { subJobCards: { select: { qtyRejected: true } } },
      });
      const totalRejected = (jcFull?.subJobCards || []).reduce((sum, s) => sum + Number(s.qtyRejected || 0), 0);
      const baseQty = Number(jcFull?.totalPcbQty || jcFull?.custPnlQty || jcFull?.totalQty || 0);
      const maxGoodQty = Math.max(0, baseQty - totalRejected);
      const deliveredAgg = await this.prisma.dispatch.aggregate({
        where: { jobCardId: dispatch.jobCardId, deliveryStatus: 'DELIVERED' },
        _sum: { dispatchedQty: true },
      });
      const deliveredTotal = Number(deliveredAgg?._sum?.dispatchedQty || 0);
      if (baseQty === 0 || deliveredTotal >= maxGoodQty) {
        await this.prisma.jobCard.update({
          where: { id: dispatch.jobCardId },
          data: { status: 'DELIVERED' },
        });
      }

      // Non-blocking notify customer of delivery
      if (dispatch.jobCard?.customerPO?.customerId) {
        try {
          const portalUsers = await this.prisma.customerPortalAccess.findMany({
            where: { customerId: dispatch.jobCard.customerPO.customerId }
          });

          for (const portalUser of portalUsers) {
            await this.prisma.notification.create({
              data: {
                recipientCustomerId: portalUser.id,
                type: 'DELIVERY_CONFIRMED',
                title: `Order Delivered: ${dispatch.dispatchNo}`,
                message: `Your order for Job Card ${dispatch.jobCard.jobCardNo} has been delivered successfully. Receiver: ${data.receiverName || 'N/A'}.`,
                referenceEntityType: 'Dispatch',
                referenceEntityId: dispatch.id
              }
            });
          }
        } catch {
          // Non-blocking notification failure should not fail delivery update
        }
      }
    }

    // Non-blocking free SMTP email alert on Delivery Confirmed / Failed status transition
    if (
      (nextDeliveryStatus === 'DELIVERED' || nextDeliveryStatus === 'FAILED') &&
      dispatch.deliveryStatus !== nextDeliveryStatus
    ) {
      this.emailAlertService
        .sendDeliveryConfirmedAlert({
          dispatch: updated,
          jobCard: dispatch.jobCard,
          customer: dispatch.jobCard?.customerPO?.customer,
          deliveryStatus: nextDeliveryStatus,
          receiverName: updated.receiverName || undefined,
          receiverMobile: updated.receiverMobile || undefined,
          deliveryRemarks: updated.deliveryRemarks || undefined,
          failureReason: updated.failureReason || undefined,
        })
        .catch(() => null);
    }

    return updated;
  }

  async getAllDispatches(category?: string) {
    const allDispatches = await this.prisma.dispatch.findMany({
      include: {
        createdBy: {
          select: { name: true, email: true }
        },
        jobCard: {
          include: {
            product: true,
            processFlowMaster: true,
            customerPO: {
              include: { customer: true }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    const normalizedFilter = normalizeCategory(category);
    if (!normalizedFilter) {
      return allDispatches.map((d) => ({
        ...d,
        category: d.jobCard ? resolveEffectiveJobCategory(d.jobCard) : (normalizeCategory(d.category) || 'D'),
      }));
    }

    return allDispatches
      .filter((d) => {
        const effCat = d.jobCard ? resolveEffectiveJobCategory(d.jobCard) : (normalizeCategory(d.category) || 'D');
        return effCat === normalizedFilter;
      })
      .map((d) => ({
        ...d,
        category: d.jobCard ? resolveEffectiveJobCategory(d.jobCard) : normalizedFilter,
      }));
  }

  async getDispatchById(id: string, category?: string) {
    const cleanId = String(id || '').trim();
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId);
    const dispatch = await this.prisma.dispatch.findFirst({
      where: isUuid ? { id: cleanId } : { dispatchNo: { equals: cleanId, mode: 'insensitive' } },
      include: {
        createdBy: {
          select: { name: true, email: true }
        },
        jobCard: {
          include: {
            product: true,
            customerPO: {
              include: { customer: true }
            },
            subJobCards: true,
            processFlowMaster: true
          }
        }
      }
    });

    if (!dispatch) {
      throw new NotFoundException(`Dispatch record '${id}' not found`);
    }

    const expectedCategory = normalizeCategory(category);
    if (expectedCategory && dispatch.jobCard) {
      assertCategoryMatches(expectedCategory, dispatch.jobCard);
    }

    return dispatch;
  }

  async deleteDispatch(id: string, user: any, expectedCategory?: string) {
    if (!user) {
      throw new ForbiddenException('Authentication required to delete a Dispatch.');
    }
    const roleName = String(
      user?.roleName || user?.role || user?.role?.name || user?.roleCode || user?.role_name || '',
    ).toUpperCase();
    const isSuperAdminOrMaster =
      roleName.includes('SUPER') ||
      roleName.includes('MASTER') ||
      roleName.includes('ADMIN') ||
      roleName === 'SUPER_ADMIN' ||
      roleName === 'SUPER ADMIN';
    if (!isSuperAdminOrMaster) {
      throw new ForbiddenException('Forbidden (403): Only Super Admin / Master role is authorized to delete Dispatch Gate Passes.');
    }

    const cleanId = String(id || '').trim();
    if (!cleanId) {
      throw new BadRequestException('Dispatch ID or Dispatch No is required.');
    }
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId);

    const dispatch = await this.prisma.dispatch.findFirst({
      where: isUuid ? { id: cleanId } : { dispatchNo: { equals: cleanId, mode: 'insensitive' } },
      include: {
        jobCard: {
          include: {
            product: { select: { specCardNo: true } },
            processFlowMaster: { select: { name: true, category: true } },
            subJobCards: { select: { qtyRejected: true } },
          },
        },
      },
    });
    if (!dispatch) {
      throw new NotFoundException(`Dispatch record '${cleanId}' not found.`);
    }

    const reqCat = normalizeCategory(expectedCategory);
    if (reqCat && dispatch.jobCard) {
      assertCategoryMatches(reqCat, dispatch.jobCard);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.notification.deleteMany({
        where: { referenceEntityType: 'Dispatch', referenceEntityId: dispatch.id },
      });
      await tx.dispatch.delete({ where: { id: dispatch.id } });

      // Recalculate parent Job Card status from remaining dispatches
      if (dispatch.jobCardId && dispatch.jobCard) {
        const remainingDispatches = await tx.dispatch.findMany({
          where: { jobCardId: dispatch.jobCardId },
          select: { dispatchedQty: true, deliveryStatus: true },
        });
        if (remainingDispatches.length === 0) {
          await tx.jobCard.update({
            where: { id: dispatch.jobCardId },
            data: { status: 'COMPLETED' },
          });
        } else {
          const totalRejected = (dispatch.jobCard.subJobCards || []).reduce(
            (sum: number, s: any) => sum + Number(s.qtyRejected || 0),
            0,
          );
          const baseQty = Number(dispatch.jobCard.totalPcbQty || dispatch.jobCard.custPnlQty || dispatch.jobCard.totalQty || 0);
          const maxGoodQty = Math.max(0, baseQty - totalRejected);
          const totalDispatched = remainingDispatches.reduce((sum, d) => sum + Number(d.dispatchedQty || 0), 0);
          const totalDelivered = remainingDispatches
            .filter((d) => d.deliveryStatus === 'DELIVERED')
            .reduce((sum, d) => sum + Number(d.dispatchedQty || 0), 0);
          const nextStatus =
            baseQty > 0 && totalDispatched < maxGoodQty
              ? 'READY_FOR_DISPATCH'
              : baseQty === 0 || totalDelivered >= maxGoodQty
                ? 'DELIVERED'
                : 'DISPATCHED';
          await tx.jobCard.update({
            where: { id: dispatch.jobCardId },
            data: { status: nextStatus },
          });
        }
      }
    });

    return {
      success: true,
      message: `Dispatch ${dispatch.dispatchNo} deleted successfully.`,
    };
  }
}

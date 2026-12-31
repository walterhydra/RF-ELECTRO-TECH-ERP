import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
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
      throw new BadRequestException('dispatchedQty must be a positive integer');
    }

    const { dispatch, jobCard, dispatchNo } = await this.prisma.$transaction(async (tx) => {
      const jc = await tx.jobCard.findUnique({
        where: { id: data.jobCardId },
        include: {
          customerPO: { include: { customer: true } },
          product: true,
          processFlowMaster: true,
          subJobCards: true,
        },
      });

      if (!jc) {
        throw new NotFoundException('Job Card not found');
      }

      const expectedCategory = data.expectedCategory || data.category;
      const jobCategory = assertCategoryMatches(expectedCategory, jc);

      if (jc.status !== 'COMPLETED' && jc.status !== 'READY_FOR_DISPATCH' && jc.status !== 'DISPATCHED') {
        throw new BadRequestException('Job Card is not ready for dispatch');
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

      // Generate unique category-scoped Dispatch No (DSP-D-0001, DSP-S-0001, DSP-M-0001)
      const existingCatCount = await tx.dispatch.count({
        where: { category: jobCategory },
      });
      let seq = existingCatCount + 1;
      let dNo = `DSP-${jobCategory}-${String(seq).padStart(4, '0')}`;
      while (await tx.dispatch.findUnique({ where: { dispatchNo: dNo } })) {
        seq++;
        dNo = `DSP-${jobCategory}-${String(seq).padStart(4, '0')}`;
      }

      let created: any = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          created = await tx.dispatch.create({
            data: {
              dispatchNo: dNo,
              category: jobCategory,
              jobCardId: data.jobCardId,
              dispatchedQty,
              destination: data.destination,
              vehicleNo: data.vehicleNo,
              courierName: data.courierName,
              deliveryPartner: data.deliveryPartner,
              driverName: data.driverName,
              contactNumber: data.contactNumber,
              trackingLrNo: data.trackingLrNo,
              dispatchRemarks: data.dispatchRemarks,
              createdById: userId,
            },
          });
          break;
        } catch (err: any) {
          if (err?.code === 'P2002' && attempt < 4) {
            seq++;
            dNo = `DSP-${jobCategory}-${String(seq).padStart(4, '0')}`;
            while (await tx.dispatch.findUnique({ where: { dispatchNo: dNo } })) {
              seq++;
              dNo = `DSP-${jobCategory}-${String(seq).padStart(4, '0')}`;
            }
            continue;
          }
          throw err;
        }
      }

      // Mark DISPATCHED only once full good quantity is dispatched (keep READY_FOR_DISPATCH on partial)
      const totalDispatchedAfter = alreadyDispatched + dispatchedQty;
      const nextStatus = baseQty > 0 && totalDispatchedAfter < maxGoodQty ? 'READY_FOR_DISPATCH' : 'DISPATCHED';
      await tx.jobCard.update({
        where: { id: data.jobCardId },
        data: { status: nextStatus },
      });

      return { dispatch: created, jobCard: jc, dispatchNo: dNo };
    });

    // Create Notification for Customer Portal
    if (jobCard.customerPO?.customerId) {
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
    const dispatch = await this.prisma.dispatch.findUnique({
      where: { id },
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
      where: { id },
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

      // Notify customer of delivery
      if (dispatch.jobCard?.customerPO?.customerId) {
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
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    const dispatch = await this.prisma.dispatch.findFirst({
      where: isUuid ? { id } : { dispatchNo: id },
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
}

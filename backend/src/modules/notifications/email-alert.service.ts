import { Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { PrismaService } from '../../prisma/prisma.service';

const BLOCKED_EMAILS = new Set(['milanpandavadra84@gmail.com']);

export interface KpiLimitOverrides {
  maxRejectionPct?: number;
  maxPendingQcLots?: number;
  maxInTransitDays?: number;
  maxLowStockItems?: number;
  minDailyDispatchQty?: number;
}

export interface KpiMetricItem {
  key: string;
  label: string;
  actual: number;
  unit: string;
  limitType: 'MAX' | 'MIN' | 'INFO';
  limitValue: number;
  breached: boolean;
  detail: string;
}

@Injectable()
export class EmailAlertService {
  private readonly logger = new Logger(EmailAlertService.name);

  constructor(private readonly prisma: PrismaService) {}

  private escapeHtml(value: unknown): string {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private isValidRecipient(email?: string | null): email is string {
    if (!email) return false;
    const trimmed = email.trim().toLowerCase();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return false;
    if (BLOCKED_EMAILS.has(trimmed)) return false;
    if (trimmed.endsWith('@example.com') || trimmed.endsWith('.local')) return false;
    return true;
  }

  private createTransporter() {
    if (!process.env.SMTP_PASS) {
      return null;
    }
    const port = Number(process.env.SMTP_PORT || 465);
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port,
      secure: port === 465,
      auth: {
        user: process.env.SMTP_USER || 'ocbpl.qms@gmail.com',
        pass: process.env.SMTP_PASS,
      },
    });
  }

  async getAdminAlertRecipients(): Promise<string[]> {
    const recipients = new Set<string>();

    const envList = (process.env.ALERT_EMAIL_RECIPIENTS || '')
      .split(',')
      .map((e) => e.trim())
      .filter((e) => this.isValidRecipient(e));
    envList.forEach((e) => recipients.add(e.toLowerCase()));

    const otpTarget = (process.env.OTP_TARGET_EMAIL || 'ocbpl.qms@gmail.com').trim();
    if (this.isValidRecipient(otpTarget)) {
      recipients.add(otpTarget.toLowerCase());
    }

    try {
      const adminUsers = await this.prisma.user.findMany({
        where: {
          isActive: true,
          role: { name: 'SUPER_ADMIN' },
        },
        select: { email: true },
      });
      for (const u of adminUsers) {
        if (this.isValidRecipient(u.email)) {
          recipients.add(u.email.trim().toLowerCase());
        }
      }
    } catch (err: any) {
      this.logger.warn(`Could not load SUPER_ADMIN alert recipients: ${err?.message || err}`);
    }

    return Array.from(recipients);
  }

  async sendMailSafe(params: {
    to: string[];
    subject: string;
    html: string;
    text: string;
  }): Promise<{ sent: boolean; recipients: string[]; error?: string }> {
    const uniqueRecipients = Array.from(
      new Set(params.to.filter((e) => this.isValidRecipient(e)).map((e) => e.trim().toLowerCase())),
    );
    if (uniqueRecipients.length === 0) {
      return { sent: false, recipients: [], error: 'No valid email recipients configured.' };
    }

    const transporter = this.createTransporter();
    if (!transporter) {
      const msg = 'SMTP_PASS is not configured; email alert skipped.';
      this.logger.warn(msg);
      return { sent: false, recipients: uniqueRecipients, error: msg };
    }

    try {
      await transporter.sendMail({
        from: process.env.SMTP_FROM || '"RF Electro ERP" <ocbpl.qms@gmail.com>',
        to: uniqueRecipients.join(', '),
        subject: params.subject,
        text: params.text,
        html: params.html,
      });
      this.logger.log(`Email alert sent to [${uniqueRecipients.join(', ')}]: ${params.subject}`);
      return { sent: true, recipients: uniqueRecipients };
    } catch (err: any) {
      const msg = err?.message || String(err);
      this.logger.warn(`Failed to send email alert (${params.subject}): ${msg}`);
      return { sent: false, recipients: uniqueRecipients, error: msg };
    }
  }

  async sendDispatchCreatedAlert(params: {
    dispatch: any;
    jobCard: any;
    customer?: any;
  }) {
    const { dispatch, jobCard, customer } = params;
    const adminRecipients = await this.getAdminAlertRecipients();
    const to = [...adminRecipients];
    if (this.isValidRecipient(customer?.email)) {
      to.push(customer.email);
    }

    const customerName = customer?.companyName || 'Customer';
    const jobCardNo = jobCard?.jobCardNo || '—';
    const dispatchNo = dispatch?.dispatchNo || '—';
    const qty = Number(dispatch?.dispatchedQty || 0).toLocaleString();
    const carrier = dispatch?.courierName || dispatch?.deliveryPartner || 'Local Transport';
    const lrVehicle = dispatch?.trackingLrNo || dispatch?.vehicleNo || '—';
    const destination = dispatch?.destination || '—';

    const subject = `[RF Electro ERP] Material Dispatched: ${dispatchNo} (JC: ${jobCardNo})`;
    const text = [
      `RF Electro Tech ERP - Dispatch Alert`,
      `Dispatch No: ${dispatchNo}`,
      `Customer: ${customerName}`,
      `Job Card No: ${jobCardNo}`,
      `Dispatched Qty: ${qty} pcs`,
      `Carrier: ${carrier}`,
      `LR / Vehicle: ${lrVehicle}`,
      `Destination: ${destination}`,
    ].join('\n');

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
        <div style="background: #0f172a; color: #ffffff; padding: 18px 24px;">
          <h2 style="margin: 0; font-size: 18px;">Material Dispatched</h2>
          <p style="margin: 4px 0 0; font-size: 12px; color: #cbd5e1;">RF Electro Tech ERP • Gate Pass ${this.escapeHtml(dispatchNo)}</p>
        </div>
        <div style="padding: 20px 24px; color: #1e293b; font-size: 14px;">
          <p style="margin: 0 0 14px;">Material has been dispatched with the following details:</p>
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b; width: 38%;">Dispatch No</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">${this.escapeHtml(dispatchNo)}</td></tr>
            <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Customer</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">${this.escapeHtml(customerName)}</td></tr>
            <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Job Card No</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">${this.escapeHtml(jobCardNo)}</td></tr>
            <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Dispatched Qty</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">${this.escapeHtml(qty)} pcs</td></tr>
            <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Carrier</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">${this.escapeHtml(carrier)}</td></tr>
            <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">LR / Vehicle No</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">${this.escapeHtml(lrVehicle)}</td></tr>
            <tr><td style="padding: 8px; color: #64748b;">Destination</td><td style="padding: 8px;">${this.escapeHtml(destination)}</td></tr>
          </table>
          <p style="margin: 18px 0 0; font-size: 11px; color: #94a3b8;">Automated email alert from RF Electro Tech ERP (Free SMTP Alert).</p>
        </div>
      </div>
    `;

    return this.sendMailSafe({ to, subject, text, html });
  }

  async sendDeliveryConfirmedAlert(params: {
    dispatch: any;
    jobCard: any;
    customer?: any;
    deliveryStatus: string;
    receiverName?: string;
    receiverMobile?: string;
    deliveryRemarks?: string;
    failureReason?: string;
  }) {
    const {
      dispatch,
      jobCard,
      customer,
      deliveryStatus,
      receiverName,
      receiverMobile,
      deliveryRemarks,
      failureReason,
    } = params;

    const adminRecipients = await this.getAdminAlertRecipients();
    const to = [...adminRecipients];
    if (this.isValidRecipient(customer?.email)) {
      to.push(customer.email);
    }

    const isDelivered = deliveryStatus === 'DELIVERED';
    const customerName = customer?.companyName || 'Customer';
    const jobCardNo = jobCard?.jobCardNo || '—';
    const dispatchNo = dispatch?.dispatchNo || '—';
    const qty = Number(dispatch?.dispatchedQty || 0).toLocaleString();
    const headerBg = isDelivered ? '#065f46' : '#9f1239';
    const headline = isDelivered ? 'Delivery Confirmed (POD)' : 'Delivery Failed Alert';

    const subject = `[RF Electro ERP] ${headline}: ${dispatchNo} (JC: ${jobCardNo})`;
    const text = [
      `RF Electro Tech ERP - ${headline}`,
      `Dispatch No: ${dispatchNo}`,
      `Status: ${deliveryStatus}`,
      `Customer: ${customerName}`,
      `Job Card No: ${jobCardNo}`,
      `Dispatched Qty: ${qty} pcs`,
      `Receiver: ${receiverName || 'N/A'} (${receiverMobile || 'N/A'})`,
      isDelivered ? `Remarks: ${deliveryRemarks || '—'}` : `Failure Reason: ${failureReason || '—'}`,
    ].join('\n');

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
        <div style="background: ${headerBg}; color: #ffffff; padding: 18px 24px;">
          <h2 style="margin: 0; font-size: 18px;">${this.escapeHtml(headline)}</h2>
          <p style="margin: 4px 0 0; font-size: 12px; color: #f1f5f9;">RF Electro Tech ERP • Gate Pass ${this.escapeHtml(dispatchNo)}</p>
        </div>
        <div style="padding: 20px 24px; color: #1e293b; font-size: 14px;">
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b; width: 38%;">Dispatch No</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">${this.escapeHtml(dispatchNo)}</td></tr>
            <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Status</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">${this.escapeHtml(deliveryStatus)}</td></tr>
            <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Customer</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">${this.escapeHtml(customerName)}</td></tr>
            <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Job Card No</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">${this.escapeHtml(jobCardNo)}</td></tr>
            <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Quantity</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; font-weight: bold;">${this.escapeHtml(qty)} pcs</td></tr>
            <tr><td style="padding: 8px; border-bottom: 1px solid #e2e8f0; color: #64748b;">Receiver</td><td style="padding: 8px; border-bottom: 1px solid #e2e8f0;">${this.escapeHtml(receiverName || 'N/A')} ${receiverMobile ? `(${this.escapeHtml(receiverMobile)})` : ''}</td></tr>
            <tr><td style="padding: 8px; color: #64748b;">${isDelivered ? 'Remarks' : 'Failure Reason'}</td><td style="padding: 8px;">${this.escapeHtml(isDelivered ? (deliveryRemarks || '—') : (failureReason || '—'))}</td></tr>
          </table>
          <p style="margin: 18px 0 0; font-size: 11px; color: #94a3b8;">Automated email alert from RF Electro Tech ERP (Free SMTP Alert).</p>
        </div>
      </div>
    `;

    return this.sendMailSafe({ to, subject, text, html });
  }

  async evaluateKpis(overrides: KpiLimitOverrides = {}) {
    const maxRejectionPct =
      Number.isFinite(Number(overrides.maxRejectionPct)) && overrides.maxRejectionPct !== undefined
        ? Number(overrides.maxRejectionPct)
        : Number(process.env.KPI_MAX_REJECTION_PCT ?? 5);
    const maxPendingQcLots =
      Number.isFinite(Number(overrides.maxPendingQcLots)) && overrides.maxPendingQcLots !== undefined
        ? Number(overrides.maxPendingQcLots)
        : Number(process.env.KPI_MAX_PENDING_QC_LOTS ?? 5);
    const maxInTransitDays =
      Number.isFinite(Number(overrides.maxInTransitDays)) && overrides.maxInTransitDays !== undefined
        ? Number(overrides.maxInTransitDays)
        : Number(process.env.KPI_MAX_IN_TRANSIT_DAYS ?? 3);
    const maxLowStockItems =
      Number.isFinite(Number(overrides.maxLowStockItems)) && overrides.maxLowStockItems !== undefined
        ? Number(overrides.maxLowStockItems)
        : Number(process.env.KPI_MAX_LOW_STOCK_ITEMS ?? 0);
    const minDailyDispatchQty =
      Number.isFinite(Number(overrides.minDailyDispatchQty)) && overrides.minDailyDispatchQty !== undefined
        ? Number(overrides.minDailyDispatchQty)
        : Number(process.env.KPI_MIN_DAILY_DISPATCH_QTY ?? 0);

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const delayCutoff = new Date(Date.now() - maxInTransitDays * 24 * 60 * 60 * 1000);

    const [
      subAgg,
      pendingQcLots,
      delayedDispatches,
      todayDispatchAgg,
      rmItems,
    ] = await Promise.all([
      this.prisma.subJobCard.aggregate({
        _sum: { qtyProcessed: true, qtyRejected: true },
      }).catch(() => ({ _sum: { qtyProcessed: 0, qtyRejected: 0 } })),
      this.prisma.stageMovementLog.count({
        where: { qtyRejected: { gt: 0 }, qcReviewStatus: 'PENDING_QC' },
      }).catch(() => 0),
      this.prisma.dispatch.count({
        where: { deliveryStatus: 'DISPATCHED', createdAt: { lt: delayCutoff } },
      }).catch(() => 0),
      this.prisma.dispatch.aggregate({
        where: { createdAt: { gte: startOfToday } },
        _sum: { dispatchedQty: true },
      }).catch(() => ({ _sum: { dispatchedQty: 0 } })),
      this.prisma.rmItem.findMany({
        where: { isActive: true, minStockLevel: { gt: 0 } },
        select: {
          minStockLevel: true,
          stockBucket: { select: { liveQty: true } },
        },
      }).catch(() => []),
    ]);

    const totalProcessed = Number(subAgg?._sum?.qtyProcessed || 0);
    const totalRejected = Number(subAgg?._sum?.qtyRejected || 0);
    const totalDenom = totalProcessed + totalRejected;
    const rejectionPct = totalDenom > 0 ? Number(((totalRejected / totalDenom) * 100).toFixed(2)) : 0;

    const lowStockItems = rmItems.filter(
      (item) => Number(item.stockBucket?.liveQty ?? 0) < Number(item.minStockLevel || 0),
    ).length;

    const dailyDispatchedQty = Number(todayDispatchAgg?._sum?.dispatchedQty || 0);

    const metrics: KpiMetricItem[] = [
      {
        key: 'rejection_rate',
        label: 'Rejection Rate',
        actual: rejectionPct,
        unit: '%',
        limitType: 'MAX',
        limitValue: maxRejectionPct,
        breached: rejectionPct > maxRejectionPct,
        detail: `${totalRejected.toLocaleString()} rejected / ${totalDenom.toLocaleString()} total processed+rejected`,
      },
      {
        key: 'pending_qc_lots',
        label: 'Pending QC / Rework Lots',
        actual: pendingQcLots,
        unit: 'lots',
        limitType: 'MAX',
        limitValue: maxPendingQcLots,
        breached: pendingQcLots > maxPendingQcLots,
        detail: `${pendingQcLots} rejection movements awaiting QC disposition`,
      },
      {
        key: 'delayed_dispatches',
        label: `In-Transit Dispatches (> ${maxInTransitDays}d)`,
        actual: delayedDispatches,
        unit: 'shipments',
        limitType: 'MAX',
        limitValue: 0,
        breached: delayedDispatches > 0,
        detail: `Shipments marked DISPATCHED older than ${maxInTransitDays} day(s) without POD`,
      },
      {
        key: 'low_rm_stock',
        label: 'Low RM Stock Items',
        actual: lowStockItems,
        unit: 'items',
        limitType: 'MAX',
        limitValue: maxLowStockItems,
        breached: lowStockItems > maxLowStockItems,
        detail: `${lowStockItems} active raw material items below min stock level`,
      },
      {
        key: 'daily_dispatch_qty',
        label: 'Today Dispatched Volume',
        actual: dailyDispatchedQty,
        unit: 'pcs',
        limitType: minDailyDispatchQty > 0 ? 'MIN' : 'INFO',
        limitValue: minDailyDispatchQty,
        breached: minDailyDispatchQty > 0 && dailyDispatchedQty < minDailyDispatchQty,
        detail: `${dailyDispatchedQty.toLocaleString()} PCBs dispatched today`,
      },
    ];

    const breaches = metrics.filter((m) => m.breached);
    const recipients = await this.getAdminAlertRecipients();

    return {
      checkedAt: new Date().toISOString(),
      hasBreaches: breaches.length > 0,
      breachCount: breaches.length,
      metrics,
      breaches,
      recipients,
    };
  }

  async sendKpiAlertEmail(params: {
    sendEvenIfOk?: boolean;
    overrides?: KpiLimitOverrides;
    userId?: string;
  }) {
    const report = await this.evaluateKpis(params.overrides);

    if (!report.hasBreaches && !params.sendEvenIfOk) {
      return {
        ...report,
        emailSent: false,
        emailError: undefined,
        skippedReason: 'All KPIs are within configured limits.',
      };
    }

    const statusBadge = report.hasBreaches ? 'KPI ALERT' : 'KPI SUMMARY (OK)';
    const headerBg = report.hasBreaches ? '#b45309' : '#1e40af';
    const subject = `[RF Electro ERP] ${statusBadge}: ${report.breachCount} Limit Breach(es)`;

    const rowsHtml = report.metrics
      .map((m) => {
        const limitText = m.limitType === 'INFO' ? 'Info only' : `${m.limitType} ${m.limitValue} ${m.unit}`;
        const pill = m.breached
          ? `<span style="background:#fee2e2;color:#b91c1c;padding:2px 8px;border-radius:999px;font-weight:bold;font-size:11px;">ALERT</span>`
          : `<span style="background:#dcfce7;color:#15803d;padding:2px 8px;border-radius:999px;font-weight:bold;font-size:11px;">OK</span>`;
        return `
          <tr>
            <td style="padding:9px;border-bottom:1px solid #e2e8f0;font-weight:bold;">${this.escapeHtml(m.label)}<div style="font-weight:normal;font-size:11px;color:#64748b;">${this.escapeHtml(m.detail)}</div></td>
            <td style="padding:9px;border-bottom:1px solid #e2e8f0;text-align:right;font-family:monospace;font-weight:bold;">${this.escapeHtml(m.actual)} ${this.escapeHtml(m.unit)}</td>
            <td style="padding:9px;border-bottom:1px solid #e2e8f0;text-align:center;font-size:12px;color:#475569;">${this.escapeHtml(limitText)}</td>
            <td style="padding:9px;border-bottom:1px solid #e2e8f0;text-align:center;">${pill}</td>
          </tr>
        `;
      })
      .join('');

    const text = [
      `RF Electro Tech ERP - ${statusBadge}`,
      `Checked At: ${report.checkedAt}`,
      ...report.metrics.map(
        (m) => `- ${m.label}: ${m.actual} ${m.unit} (Limit: ${m.limitType === 'INFO' ? 'Info' : `${m.limitType} ${m.limitValue} ${m.unit}`}) [${m.breached ? 'ALERT' : 'OK'}]`,
      ),
    ].join('\n');

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 680px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
        <div style="background: ${headerBg}; color: #ffffff; padding: 18px 24px;">
          <h2 style="margin: 0; font-size: 18px;">${this.escapeHtml(statusBadge)} — RF Electro Tech ERP</h2>
          <p style="margin: 4px 0 0; font-size: 12px; color: #f8fafc;">Checked at ${this.escapeHtml(new Date(report.checkedAt).toLocaleString('en-IN'))} • ${report.breachCount} breach(es) detected</p>
        </div>
        <div style="padding: 20px 24px;">
          <table style="width: 100%; border-collapse: collapse; font-size: 13px; color: #1e293b;">
            <thead>
              <tr style="background: #f8fafc; color: #475569; font-size: 11px; text-transform: uppercase;">
                <th style="padding: 8px; text-align: left; border-bottom: 1px solid #cbd5e1;">KPI Metric</th>
                <th style="padding: 8px; text-align: right; border-bottom: 1px solid #cbd5e1;">Actual</th>
                <th style="padding: 8px; text-align: center; border-bottom: 1px solid #cbd5e1;">Limit</th>
                <th style="padding: 8px; text-align: center; border-bottom: 1px solid #cbd5e1;">Status</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <p style="margin: 16px 0 0; font-size: 11px; color: #94a3b8;">Automated KPI threshold monitoring email from RF Electro Tech ERP (Free SMTP Alert).</p>
        </div>
      </div>
    `;

    const mailRes = await this.sendMailSafe({
      to: report.recipients,
      subject,
      text,
      html,
    });

    if (report.hasBreaches) {
      await this.prisma.notification
        .create({
          data: {
            recipientUserId: params.userId || null,
            type: 'SYSTEM_ALERT',
            title: `KPI Alert: ${report.breachCount} Threshold Breach(es)`,
            message: report.breaches.map((b) => `${b.label}: ${b.actual}${b.unit} (limit ${b.limitValue}${b.unit})`).join(' | '),
            isRead: false,
          },
        })
        .catch(() => null);
    }

    return {
      ...report,
      emailSent: mailRes.sent,
      recipients: mailRes.recipients,
      emailError: mailRes.error,
    };
  }
}

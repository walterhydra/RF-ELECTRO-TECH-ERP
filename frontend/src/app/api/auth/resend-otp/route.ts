import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import crypto from 'crypto';

const HMAC_SECRET = process.env.OTP_SECRET || 'rf-electro-erp-2fa-secret-key-2026';
const BLOCKED_OTP_EMAILS = new Set(['milanpandavadra84@gmail.com']);
const RAW_ENV_OTP_EMAIL = (process.env.OTP_TARGET_EMAIL || '').trim().toLowerCase();
const TARGET_OTP_EMAIL =
  RAW_ENV_OTP_EMAIL && !BLOCKED_OTP_EMAILS.has(RAW_ENV_OTP_EMAIL)
    ? process.env.OTP_TARGET_EMAIL!.trim()
    : 'ocbpl.qms@gmail.com';
const SENDER_EMAIL = process.env.SMTP_USER || 'ocbpl.qms@gmail.com';
const SENDER_PASS = process.env.SMTP_PASS || '';

const escHtml = (val: unknown) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const tempToken = body.tempToken;
    let email = body.email;
    let password = body.password || '';
    let backendTempToken: string | undefined;
    let resolvedBackendUrl: string | undefined;

    if (!tempToken || typeof tempToken !== 'string' || !tempToken.includes('::')) {
      return NextResponse.json({ message: 'Valid verification session token is required.' }, { status: 401 });
    }

    try {
      const decoded = Buffer.from(tempToken, 'base64url').toString('utf8');
      const [payloadStr, signature] = decoded.split('::');
      if (!payloadStr || !signature) {
        return NextResponse.json({ message: 'Malformed verification token.' }, { status: 401 });
      }
      const expectedSig = crypto.createHmac('sha256', HMAC_SECRET).update(payloadStr).digest('hex');
      const sigBuf = Buffer.from(signature, 'utf8');
      const expBuf = Buffer.from(expectedSig, 'utf8');
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        return NextResponse.json({ message: 'Invalid verification signature.' }, { status: 401 });
      }
      const payload = JSON.parse(payloadStr);
      if (payload.email) email = payload.email;
      if (payload.password) password = payload.password;
      backendTempToken = payload.backendTempToken;
      resolvedBackendUrl = payload.resolvedBackendUrl;
    } catch {
      return NextResponse.json({ message: 'Invalid verification session token.' }, { status: 401 });
    }

    if (!email) {
      return NextResponse.json({ message: 'Email is required to resend OTP.' }, { status: 400 });
    }

    if (!SENDER_PASS) {
      return NextResponse.json({ message: 'Email OTP service is not configured on the server.' }, { status: 503 });
    }

    // Generate fresh OTP
    const freshOtp = Math.floor(100000 + Math.random() * 900000).toString();
    const freshExpiresAt = Date.now() + 10 * 60 * 1000;

    const freshPayloadStr = JSON.stringify({
      email,
      password,
      otp: freshOtp,
      expiresAt: freshExpiresAt,
      backendTempToken,
      resolvedBackendUrl,
    });
    const freshSignature = crypto.createHmac('sha256', HMAC_SECRET).update(freshPayloadStr).digest('hex');
    const freshToken = Buffer.from(`${freshPayloadStr}::${freshSignature}`).toString('base64url');

    // Send email via Gmail SMTP
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT || 465),
      secure: Number(process.env.SMTP_PORT || 465) === 465,
      auth: {
        user: SENDER_EMAIL,
        pass: SENDER_PASS,
      },
    });

    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 580px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
        <div style="text-align: center; margin-bottom: 24px; border-bottom: 1px solid #e2e8f0; padding-bottom: 16px;">
          <h2 style="color: #0f172a; margin: 0; font-size: 22px; font-weight: bold;">RF ELECTRO TECH ERP</h2>
          <p style="color: #64748b; font-size: 13px; margin-top: 4px;">Resent Security Verification Code</p>
        </div>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; text-align: center; margin-bottom: 20px;">
          <p style="color: #475569; font-size: 14px; margin: 0 0 16px;">A new login code was requested for: <strong>${escHtml(email)}</strong></p>
          <div style="font-size: 36px; font-weight: 800; letter-spacing: 8px; color: #1e40af; padding: 14px 24px; background: #eff6ff; border: 2px dashed #93c5fd; border-radius: 8px; display: inline-block; font-family: monospace;">
            ${escHtml(freshOtp)}
          </div>
          <p style="color: #64748b; font-size: 12px; margin-top: 14px;">Enter this 6-digit code. Valid for <strong>10 minutes</strong>.</p>
        </div>
      </div>
    `;

    try {
      await transporter.sendMail({
        from: `"RF Electro ERP" <${SENDER_EMAIL}>`,
        to: TARGET_OTP_EMAIL,
        subject: 'RF Electro ERP - Fresh Login OTP',
        text: `Your new login OTP code is: ${freshOtp}. Valid for 10 minutes.`,
        html: htmlContent,
      });
    } catch (smtpErr: any) {
      console.error('Resend SMTP delivery error:', smtpErr.message);
      return NextResponse.json({ message: 'Failed to deliver fresh OTP email.' }, { status: 502 });
    }

    return NextResponse.json({
      success: true,
      tempToken: freshToken,
      message: `Fresh OTP code sent to ${TARGET_OTP_EMAIL}`,
    });
  } catch (error: any) {
    console.error('Resend OTP error:', error);
    return NextResponse.json({ message: 'Failed to resend OTP. Please try again.' }, { status: 500 });
  }
}

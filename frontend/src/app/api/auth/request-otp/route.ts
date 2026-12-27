import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import crypto from 'crypto';

const HMAC_SECRET = process.env.OTP_SECRET || 'rf-electro-erp-2fa-secret-key-2026';
const encryptSecret = (plain: string): string => {
  if (!plain) return '';
  const key = crypto.createHash('sha256').update(HMAC_SECRET).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
};
const BLOCKED_OTP_EMAILS = new Set(['milanpandavadra84@gmail.com']);
const RAW_ENV_OTP_EMAIL = (process.env.OTP_TARGET_EMAIL || '').trim().toLowerCase();
const TARGET_OTP_EMAIL =
  RAW_ENV_OTP_EMAIL && !BLOCKED_OTP_EMAILS.has(RAW_ENV_OTP_EMAIL)
    ? process.env.OTP_TARGET_EMAIL!.trim()
    : 'ocbpl.qms@gmail.com';
const SENDER_EMAIL = process.env.SMTP_USER || 'ocbpl.qms@gmail.com';

export async function POST(req: NextRequest) {
  try {
    const { email, password } = await req.json();

    if (!email || !password) {
      return NextResponse.json({ message: 'Email and password are required' }, { status: 400 });
    }

    // 1. Verify credentials against local or live production backend
    const candidateUrls = [
      process.env.NEXT_PUBLIC_API_BASE_URL,
      'http://localhost:3001/api/v1',
      'https://api.rfgenix.com/api/v1',
    ].filter(Boolean) as string[];

    let authRes: Response | null = null;
    let authData: any = null;
    let resolvedBackendUrl = '';

    for (const bUrl of candidateUrls) {
      try {
        const res = await fetch(`${bUrl}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: email.trim(), password }),
        });
        const data = await res.json();
        if (res.ok || res.status === 401 || res.status === 400) {
          authRes = res;
          authData = data;
          resolvedBackendUrl = bUrl;
          break;
        }
      } catch {
        // try next candidate
      }
    }

    if (!authRes || !authRes.ok) {
      return NextResponse.json(
        { message: authData?.message || authData?.error?.message || 'Invalid username or password. Please try again.' },
        { status: 401 }
      );
    }

    // 2. Generate cryptographically secure 6-digit OTP
    const otp = crypto.randomInt(100000, 1000000).toString();
    const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

    // 3. Create stateless signed tempToken (never expose plaintext password in base64 payload)
    const tokenPayload = JSON.stringify({
      email: email.trim(),
      encPassword: authData?.tempToken ? undefined : encryptSecret(password),
      otp,
      expiresAt,
      backendTempToken: authData?.tempToken,
      resolvedBackendUrl,
    });
    const signature = crypto.createHmac('sha256', HMAC_SECRET).update(tokenPayload).digest('hex');
    const tempToken = Buffer.from(`${tokenPayload}::${signature}`).toString('base64url');

    // 4. Send Email via Gmail SMTP (strictly via env credentials)
    const smtpPass = process.env.SMTP_PASS;
    if (!smtpPass) {
      return NextResponse.json(
        { message: 'Email OTP service is not configured on the server.' },
        { status: 503 },
      );
    }
    const escHtml = (val: unknown) =>
      String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT || 465),
      secure: Number(process.env.SMTP_PORT || 465) === 465,
      auth: {
        user: process.env.SMTP_USER || SENDER_EMAIL,
        pass: smtpPass,
      },
    });

    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 580px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
        <div style="text-align: center; margin-bottom: 24px; border-bottom: 1px solid #e2e8f0; padding-bottom: 16px;">
          <h2 style="color: #0f172a; margin: 0; font-size: 22px; font-weight: bold;">RF ELECTRO TECH ERP</h2>
          <p style="color: #64748b; font-size: 13px; margin-top: 4px;">Security Login Verification Code</p>
        </div>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; text-align: center; margin-bottom: 20px;">
          <p style="color: #475569; font-size: 14px; margin: 0 0 16px;">A login request was initiated for: <strong>${escHtml(email)}</strong> (${escHtml(authData.user?.name || 'Authorized User')})</p>
          <div style="font-size: 36px; font-weight: 800; letter-spacing: 8px; color: #1e40af; padding: 14px 24px; background: #eff6ff; border: 2px dashed #93c5fd; border-radius: 8px; display: inline-block; font-family: monospace;">
            ${escHtml(otp)}
          </div>
          <p style="color: #64748b; font-size: 12px; margin-top: 14px;">Enter this 6-digit verification code to complete sign-in. Code expires in <strong>10 minutes</strong>.</p>
        </div>
        <div style="color: #94a3b8; font-size: 11px; text-align: center; border-top: 1px solid #f1f5f9; padding-top: 12px;">
          <p style="margin: 0;">Automated security notification from RF Electro Tech ERP. If you did not request this, please review active sessions.</p>
        </div>
      </div>
    `;

    try {
      await transporter.sendMail({
        from: `"RF Electro ERP" <${process.env.SMTP_USER || SENDER_EMAIL}>`,
        to: TARGET_OTP_EMAIL,
        subject: 'RF Electro ERP - Login OTP Verification Code',
        text: `Your RF Electro ERP login OTP code is: ${otp}. Valid for 10 minutes.`,
        html: htmlContent,
      });
    } catch (mailErr: any) {
      console.error('SMTP Send Error:', mailErr.message);
      return NextResponse.json(
        { message: 'Failed to deliver OTP email. Please try again.' },
        { status: 502 },
      );
    }

    return NextResponse.json({
      otpRequired: true,
      tempToken,
      targetEmail: TARGET_OTP_EMAIL,
      maskedEmail: TARGET_OTP_EMAIL,
      userEmail: email,
      message: `Security OTP code has been dispatched to ${TARGET_OTP_EMAIL}`,
    });
  } catch (error: any) {
    console.error('Request OTP handler error:', error);
    return NextResponse.json(
      { message: 'Authentication server error. Please try again.' },
      { status: 500 }
    );
  }
}

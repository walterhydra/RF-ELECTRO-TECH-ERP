import { Injectable, NestInterceptor, ExecutionContext, CallHandler, Logger } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(private readonly prisma: PrismaService) {}

  private redactSensitive(value: any): any {
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') {
      if (value.startsWith('data:image/') || value.length > 20000) {
        return '[BASE64_OMITTED]';
      }
      return value;
    }
    if (typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map((item) => this.redactSensitive(item));
    const sensitiveKeys = new Set([
      'accessToken',
      'refreshToken',
      'tempToken',
      'password',
      'passwordHash',
      'tempPassword',
      'newPassword',
      'currentPassword',
      'otp',
      'secret',
      'token',
      'authorization',
      'cookie',
    ]);
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = sensitiveKeys.has(k) || sensitiveKeys.has(k.toLowerCase())
        ? '[REDACTED]'
        : this.redactSensitive(v);
    }
    return out;
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const { method, url, ip, headers, user, body } = request;
    const userAgent = headers['user-agent'] || '';
    const cleanPath = String(url || '').split('?')[0];
    const entitySegment = cleanPath.split('/')[3] || 'GENERAL';

    const effectiveUserId = user?.id || user?.sub || request.user?.id || request.user?.sub || null;

    return next.handle().pipe(
      tap({
        next: async (data) => {
          // Log mutating HTTP methods per 11_CODING_RULES.md (with sensitive fields redacted)
          if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
            try {
              const sanitized = data ? this.redactSensitive(data) : null;
              await this.prisma.auditLog.create({
                data: {
                  userId: effectiveUserId,
                  action: `${method}_${entitySegment.toUpperCase()}`,
                  entityType: entitySegment,
                  entityId: body?.id || data?.id || null,
                  newValuesJson: sanitized ? JSON.stringify(sanitized) : null,
                  ipAddress: ip,
                  userAgent: userAgent,
                },
              });
            } catch (err) {
              this.logger.error('Failed to write audit log:', err);
            }
          }
        },
      }),
    );
  }
}

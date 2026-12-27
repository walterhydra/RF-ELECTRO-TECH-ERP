import { Injectable, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private reflector: Reflector) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const req = context.switchToHttp().getRequest();
    const authHeader = req.headers?.authorization;

    if (isPublic) {
      if (authHeader && typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        try {
          const res = await super.canActivate(context);
          return (res as boolean) ?? true;
        } catch {
          return true;
        }
      }
      return true;
    }

    // Strictly verify JWT signature & expiry on all protected routes (no unsigned base64 fallback)
    return (await super.canActivate(context)) as boolean;
  }

  handleRequest(err: any, user: any, _info?: any, context?: ExecutionContext) {
    if (err) {
      throw err;
    }
    if (!user) {
      const isPublic = context
        ? this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
            context.getHandler(),
            context.getClass(),
          ])
        : false;
      if (isPublic) return null;
      throw new UnauthorizedException('Authentication required.');
    }
    return user;
  }
}

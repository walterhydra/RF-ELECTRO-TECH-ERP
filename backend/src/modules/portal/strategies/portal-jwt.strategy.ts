import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../../prisma/prisma.service';

@Injectable()
export class PortalJwtStrategy extends PassportStrategy(Strategy, 'portal-jwt') {
  constructor(
    private configService: ConfigService,
    private prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>('jwt.accessSecret') || configService.get<string>('jwt.secret') || 'rfelectro_production_jwt_secret_key_2026_super_secure',
    });
  }

  async validate(payload: any) {
    if (payload.role !== 'CUSTOMER' || !payload.customerId) {
      throw new UnauthorizedException('Invalid customer portal token.');
    }

    const portalAccount = await this.prisma.customerPortalAccess.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, customerId: true, isActive: true },
    });
    if (!portalAccount || !portalAccount.isActive || portalAccount.customerId !== payload.customerId) {
      throw new UnauthorizedException('Customer portal account is inactive or no longer valid.');
    }

    return {
      id: portalAccount.id,
      email: portalAccount.email,
      role: 'CUSTOMER',
      customerId: portalAccount.customerId,
      customerName: payload.customerName,
    };
  }
}

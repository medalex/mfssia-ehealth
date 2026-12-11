import { Body, Controller, HttpCode, Post, Res } from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AccessTokenService } from '@/modules/access-token/access-token.service';
import { AuditLogService } from '@/modules/audit-log/audit-log.service';
import { PhysicianAccessService } from './physician-access.service';

// Token introspection (OAuth 2.0, RFC 7662) for custodians that check an access token with MFSSIA instead of
// only locally. A token is active if its signature, issuer and expiry are valid and the access decision still
// holds now (physician in the registry, consent covering the organization and the custodian), so a consent
// revoked after the token was issued makes it inactive. Introspection does not use the token up. Every
// introspection is recorded in the audit log (eventType access.introspection, details.jti = decision nonce).
// The answer is plain JSON as RFC 7662 defines it, not wrapped in the API response envelope.
@ApiTags('access-token')
@Controller('oauth')
export class TokenIntrospectionController {
  constructor(
    private readonly tokens: AccessTokenService,
    private readonly access: PhysicianAccessService,
    private readonly auditLog: AuditLogService,
  ) {}

  @Post('introspect')
  @HttpCode(200)
  @ApiOperation({ summary: 'Token introspection (RFC 7662): is the access token active now?' })
  @ApiConsumes('application/x-www-form-urlencoded', 'application/json')
  @ApiBody({ schema: { type: 'object', properties: { token: { type: 'string' } }, required: ['token'] } })
  async introspect(@Body('token') token: string | undefined, @Res() res: Response) {
    const claims = typeof token === 'string' ? this.tokens.verify(token) : null;
    let active = false;
    let explanation = 'token signature, issuer or expiry not valid';
    if (claims) {
      const decision = await this.access.evaluateNow(claims.sub, claims.patientDid, claims.aud);
      active = decision.access;
      explanation = decision.reason;
    }

    await this.auditLog.record({
      eventType: 'access.introspection',
      outcome: active ? 'active' : 'inactive',
      patientId: claims?.patientDid ?? null,
      doctorId: claims?.sub ?? null,
      organizationId: claims?.organizationId ?? null,
      custodianId: claims?.aud ?? null,
      resource: 'AccessToken',
      reason: active ? 'active' : 'inactive',
      details: { jti: claims?.jti ?? null, explanation },
      runId: null,
    });

    res.json(active ? { active: true, token_type: 'Bearer', ...claims } : { active: false });
  }
}

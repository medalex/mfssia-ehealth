import { Controller, Get, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AccessTokenService } from './access-token.service';

// Key discovery for the custodians that check access tokens. Sent with @Res() so that the documents are
// plain JSON as JWT validators expect, not wrapped in the API response envelope.
@ApiTags('access-token')
@Controller('.well-known')
export class AccessTokenController {
  constructor(private readonly tokens: AccessTokenService) {}

  @Get('openid-configuration')
  @ApiOperation({ summary: 'Discovery document: issuer and jwks_uri of the access tokens' })
  openidConfiguration(@Res() res: Response) {
    res.json(this.tokens.openidConfiguration());
  }

  @Get('jwks.json')
  @ApiOperation({ summary: 'JWK Set with the public key that verifies the access tokens (ES256)' })
  jwks(@Res() res: Response) {
    res.json(this.tokens.jwks());
  }
}

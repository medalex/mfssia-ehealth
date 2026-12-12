import { Body, Controller, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SourceRegistrationService } from './source-registration.service';
import { SourceChallengeDto } from './dto/source-challenge.dto';
import { SourceResponseDto } from './dto/source-response.dto';

// Registration of data source systems (DataSourceRegistrationSet: C-SRC-1, C-SRC-2).
@ApiTags('source-registration')
@Controller('source-registration')
export class SourceRegistrationController {
  constructor(private readonly service: SourceRegistrationService) {}

  @Post('challenge')
  @ApiOperation({ summary: 'C-SRC-1: state DID, name and public key (JWK); returns the nonce to sign for C-SRC-2' })
  @ApiResponse({
    status: 201,
    schema: {
      example: {
        challengeId: '6f1c2a0e-8d6b-4a51-9f37-2b1f0c9e4d21',
        challengeSet: 'DataSourceRegistrationSet',
        nonce: '0x9b1d…',
        expiresAt: '2026-12-12T10:02:00.000Z',
        kid: 'NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs',
      },
    },
  })
  @ApiResponse({ status: 400, description: 'C-SRC-1 failed: DID, name or key not acceptable' })
  challenge(@Body() dto: SourceChallengeDto) {
    return this.service.challenge(dto.did, dto.jwk, dto.name);
  }

  @Post('response')
  @HttpCode(200)
  @ApiOperation({ summary: 'C-SRC-2: signature of the nonce; on success the source is published as registered' })
  @ApiResponse({
    status: 200,
    schema: {
      example: {
        registered: true,
        challengeSet: 'DataSourceRegistrationSet',
        failedChallenge: null,
        did: 'did:mfssia:source:lab-a',
        name: 'Lab A',
        kid: 'NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs',
        verificationMethod: 'did:mfssia:source:lab-a#NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs',
        UAL: 'did:dkg:context-graph:mfssia-ehealth/…',
        reason: 'Registered: source holds the private key of the stated verification key',
      },
    },
  })
  respond(@Body() dto: SourceResponseDto) {
    return this.service.respond(dto.challengeId, dto.signature);
  }

  @Get('sources')
  @ApiOperation({ summary: 'Directory of registered sources (DID and name), read from the DKG; name narrows it to that name' })
  @ApiQuery({ name: 'name', required: false, example: 'Lab B' })
  @ApiResponse({ status: 200, schema: { example: { sources: [{ did: 'did:mfssia:source:lab-b', name: 'Lab B' }] } } })
  sources(@Query('name') name?: string) {
    return this.service.sources(name);
  }

  @Get('keys')
  @ApiOperation({ summary: 'Registered verification keys of a source (JWK Set), read from the DKG' })
  @ApiQuery({ name: 'did', example: 'did:mfssia:source:lab-a' })
  keys(@Query('did') did: string) {
    return this.service.keys(did);
  }
}

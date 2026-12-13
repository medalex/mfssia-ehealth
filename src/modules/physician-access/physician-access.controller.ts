import { BadRequestException, Body, Controller, ForbiddenException, Get, Post, Query, Param } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { PhysicianAccessService } from './physician-access.service';
import { CheckAccessDto } from './dto/check-access.dto';
import { AuditLogService, validateRunId } from '@/modules/audit-log/audit-log.service';
import { AccessTokenService } from '@/modules/access-token/access-token.service';
import { PatientDidPipe } from '@/shared/utils/patient-did';

@ApiTags('physician-access')
@Controller('physician-access')
export class PhysicianAccessController {
  constructor(
    private readonly service: PhysicianAccessService,
    private readonly auditLog: AuditLogService,
    private readonly tokens: AccessTokenService,
  ) {}

  @Get('recent')
  @ApiOperation({ summary: 'Recent ConsentAccessSet challenge/response decisions (latest first)' })
  async recent(@Query('limit') limit?: string) {
    return this.service.getRecent(limit ? Number(limit) : 10);
  }

  @Get('consents/:patientId')
  @ApiOperation({ summary: 'DataSharingConsent documents (reconstructed from DKG) for a patient' })
  async getConsents(
    @Param('patientId', PatientDidPipe) patientId: string,
    @Query('doctorId') doctorId: string,
    @Query('custodianId') custodianId: string,
    @Query('runId') runId?: string,
  ) {
    const resolvedRunId = validateRunId(runId);
    if (!doctorId || !custodianId) throw new BadRequestException('doctorId and custodianId are required');
    const decision = await this.service.checkAccess(doctorId, patientId, custodianId, resolvedRunId);
    if (!decision.access) {
      const event = await this.auditLog.record({
        eventType: 'data.read', outcome: 'access_denied', patientId, doctorId,
        organizationId: decision.organizationId, custodianId, resource: 'consent.documents',
        reason: 'access_denied', details: { accessReason: decision.reason },
        runId: resolvedRunId ?? null,
      });
      throw new ForbiddenException({ error: 'access_denied', reason: decision.reason, auditEventId: event.id });
    }
    const { value } = await this.auditLog.trackRead({
      patientId, doctorId, organizationId: decision.organizationId, custodianId,
      resource: 'consent.documents', runId: resolvedRunId ?? null,
    }, () => this.service.getConsentDocuments(patientId));
    return value;
  }

  @Get('challenge-docs')
  @ApiOperation({ summary: 'Challenge documents for ConsentAccessSet (governance side)' })
  getChallengeDocs() {
    return this.service.getChallengeDocuments();
  }

  @Post('check')
  @ApiOperation({
    summary:
      'Run ConsentAccessSet v1.1 for a physician, patient, and custodian: authentication + consent authorization',
  })
  @ApiResponse({
    status: 200,
    description: 'Access decision with per-challenge results',
    schema: {
      example: {
        access: true,
        authn: true,
        authz: true,
        challengeSet: 'ConsentAccessSet',
        nonce: '0x...',
        organizationId: 'hospital-1',
        custodianId: 'lab-a',
        reason: 'Access granted: physician authenticated and consent covers organization and custodian',
        accessToken: 'eyJhbGciOiJFUzI1NiIsInR5cCI6ImF0K2p3dCIsImtpZCI6Ii4uLiJ9...',
        tokenType: 'Bearer',
        expiresIn: 60,
      },
    },
  })
  async check(@Body() dto: CheckAccessDto) {
    const resolvedRunId = validateRunId(dto.runId);
    const decision = await this.service.checkAccess(dto.doctorId, dto.patientId, dto.custodianId, resolvedRunId);
    if (!decision.access) return decision;
    // A granted decision is handed over as an access token for the custodian (aud); a refused one carries none.
    return {
      ...decision,
      ...this.tokens.issue({
        doctorId: dto.doctorId,
        patientId: dto.patientId,
        custodianId: dto.custodianId,
        organizationId: decision.organizationId,
        nonce: decision.nonce,
      }),
    };
  }
}

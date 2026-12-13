import { BadRequestException, Controller, ForbiddenException, Get, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { LabRecordService } from './lab-record.service';
import { AuditLogService, validateRunId } from '@/modules/audit-log/audit-log.service';
import { PhysicianAccessService } from '@/modules/physician-access/physician-access.service';
import { PatientDidPipe } from '@/shared/utils/patient-did';

@ApiTags('lab-record')
@Controller('lab-record')
export class LabRecordController {
  constructor(
    private readonly service: LabRecordService,
    private readonly auditLog: AuditLogService,
    private readonly access: PhysicianAccessService,
  ) {}

  @Get('roots')
  @ApiOperation({
    summary: 'All labRecordRoots currently committed in the DKG',
    description: 'The CLASS B membership set pushed to the on-chain verifier. Always includes the empty-tree root (patients with no lab results).',
  })
  listRoots() {
    return this.service.listRoots();
  }

  // Open: only the root, a hash of the patient's lab record that tells nothing of its contents. A verifier pins a
  // proof's labRecordRoot to it (the pharmacy, which is no physician and passes no access check).
  @Get(':patientId/root')
  @ApiOperation({ summary: "The patient's current labRecordRoot only (no measurements)" })
  @ApiParam({ name: 'patientId', description: 'Patient DID (did:mfssia:patient:<patient id>)' })
  async getRoot(@Param('patientId', PatientDidPipe) patientId: string) {
    const { labRecordRoot } = await this.service.getProof(patientId, false);
    return { labRecordRoot };
  }

  @Get(':patientId')
  @ApiOperation({
    summary: 'Patient lab record from DKG: Merkle root + per-measurement membership proofs',
  })
  @ApiParam({ name: 'patientId', description: 'Patient DID (did:mfssia:patient:<patient id>)' })
  async getProof(
    @Param('patientId', PatientDidPipe) patientId: string,
    @Query('doctorId') doctorId: string,
    @Query('custodianId') custodianId: string,
    @Query('runId') runId?: string,
  ) {
    const resolvedRunId = validateRunId(runId);
    if (!doctorId || !custodianId) {
      throw new BadRequestException({ error: 'invalid_request', reason: 'doctorId and custodianId are required' });
    }
    let decision;
    try {
      decision = await this.access.checkAccess(doctorId, patientId, custodianId, resolvedRunId);
    } catch (error: any) {
      await this.auditLog.record({
        eventType: 'data.read', outcome: 'unavailable', patientId, doctorId,
        organizationId: null, custodianId, resource: 'lab-record.proof', reason: 'unavailable',
        details: { error: error?.message ?? 'Access check unavailable' },
        runId: resolvedRunId ?? null,
      });
      throw error;
    }
    if (!decision.access) {
      const event = await this.auditLog.record({
        eventType: 'data.read', outcome: 'access_denied', patientId, doctorId,
        organizationId: decision.organizationId, custodianId, resource: 'lab-record.proof',
        reason: 'access_denied', details: { accessReason: decision.reason },
        runId: resolvedRunId ?? null,
      });
      throw new ForbiddenException({ error: 'access_denied', reason: decision.reason, auditEventId: event.id });
    }
    const { value } = await this.auditLog.trackRead({
      patientId, doctorId, organizationId: decision.organizationId, custodianId,
      resource: 'lab-record.proof', runId: resolvedRunId ?? null,
    // The proof covers all the patient's measurements, whoever holds them: its root must be one of the committed
    // roots (listRoots) that the on-chain verifier accepts. The access check is on the custodian asked for.
    }, () => this.service.getProof(patientId, true));
    return value;
  }
}

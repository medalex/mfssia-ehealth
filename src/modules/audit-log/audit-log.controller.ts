import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuditLogService, validateRunId } from './audit-log.service';

@ApiTags('audit-events')
@Controller('audit-events')
export class AuditLogController {
  constructor(private readonly auditLog: AuditLogService) {}

  // The log as a whole, for the demo monitor: every event type (access.decision, data.read,
  // source.registration, evidence.status, ...), newest first.
  @Get('recent')
  @ApiOperation({ summary: 'List the most recent audit events, newest first; optionally of one type (type) and one run (runId)' })
  recent(@Query('type') type?: string, @Query('runId') runId?: string, @Query('limit') limit?: string) {
    if (type !== undefined && type !== '' && !/^[a-z][a-z._-]{0,79}$/.test(type)) {
      throw new BadRequestException({ error: 'invalid_type', reason: 'type must match ^[a-z][a-z._-]{0,79}$' });
    }
    const take = limit === undefined || limit === '' ? undefined : Number(limit);
    if (take !== undefined && (!Number.isInteger(take) || take < 1)) {
      throw new BadRequestException({ error: 'invalid_limit', reason: 'limit must be a positive integer' });
    }
    return this.auditLog.recent({ eventType: type || undefined, runId: validateRunId(runId), limit: take });
  }

  @Get()
  @ApiOperation({ summary: 'List all audit events for a single runId, sorted by creation time ascending' })
  getByRunId(@Query('runId') runId: string) {
    const resolvedRunId = validateRunId(runId);
    if (!resolvedRunId) {
      throw new BadRequestException({ error: 'invalid_request', reason: 'runId is required' });
    }
    return this.auditLog.listByRunId(resolvedRunId);
  }
}

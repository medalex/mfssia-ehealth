import { describe, it, expect, jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import { AuditLogController } from './audit-log.controller';

describe('AuditLogController', () => {
  it('rejects requests that do not include runId with 400', () => {
    const controller = new AuditLogController({ listByRunId: jest.fn() } as any);
    expect(() => controller.getByRunId(undefined as any)).toThrow(BadRequestException);
  });

  it('lists the recent events of a type and a run, passing the limit on', () => {
    const recent = jest.fn();
    const controller = new AuditLogController({ recent } as any);
    controller.recent('access.decision', 'run-1', '10');
    expect(recent).toHaveBeenCalledWith({ eventType: 'access.decision', runId: 'run-1', limit: 10 });
  });

  it('lists the recent events of every type without a filter', () => {
    const recent = jest.fn();
    const controller = new AuditLogController({ recent } as any);
    controller.recent();
    expect(recent).toHaveBeenCalledWith({ eventType: undefined, runId: undefined, limit: undefined });
  });

  it('rejects a malformed type or limit with 400', () => {
    const controller = new AuditLogController({ recent: jest.fn() } as any);
    expect(() => controller.recent('DROP TABLE')).toThrow(BadRequestException);
    expect(() => controller.recent(undefined, undefined, 'x')).toThrow(BadRequestException);
    expect(() => controller.recent(undefined, undefined, '0')).toThrow(BadRequestException);
  });

  it('returns invalid_request with reason in the 400 body', () => {
    const controller = new AuditLogController({ listByRunId: jest.fn() } as any);
    try {
      controller.getByRunId('' as any);
      throw new Error('expected BadRequestException');
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException);
      expect((error as BadRequestException).getStatus()).toBe(400);
      expect((error as BadRequestException).getResponse()).toEqual({ error: 'invalid_request', reason: 'runId is required' });
    }
  });
});

import { describe, it, expect, jest } from '@jest/globals';
import { AccessTokenService } from '@/modules/access-token/access-token.service';
import { TokenIntrospectionController } from './token-introspection.controller';

const subject = {
  doctorId: '00000000-0000-0000-0002-000000000001',
  patientId: 'did:mfssia:patient:patient1',
  custodianId: 'lab-a',
  organizationId: 'hospital-1',
  nonce: '0x00112233445566778899aabbccddeeff',
};

function setup(access: boolean) {
  const tokens = new AccessTokenService();
  const evaluateNow = jest.fn(async () => ({
    access,
    reason: access ? 'Access granted' : 'C-DOC-AUTHZ failed: consent revoked',
  }));
  const record = jest.fn(async (_event: any) => ({ id: 'event-1' }));
  const controller = new TokenIntrospectionController(tokens, { evaluateNow } as any, { record } as any);
  const res = { json: jest.fn() };
  return { tokens, controller, evaluateNow, record, res };
}

describe('TokenIntrospectionController', () => {
  it('reports a valid token whose decision still holds as active, with its claims', async () => {
    const { tokens, controller, evaluateNow, record, res } = setup(true);
    await controller.introspect(tokens.issue(subject).accessToken, res as any);

    expect(evaluateNow).toHaveBeenCalledWith(subject.doctorId, subject.patientId, 'lab-a');
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      active: true, token_type: 'Bearer', sub: subject.doctorId, aud: 'lab-a', jti: subject.nonce,
    }));
    expect(record.mock.calls[0][0]).toMatchObject({
      eventType: 'access.introspection', outcome: 'active', details: { jti: subject.nonce },
    });
  });

  it('reports a valid token as inactive when the decision no longer holds (consent revoked)', async () => {
    const { tokens, controller, record, res } = setup(false);
    await controller.introspect(tokens.issue(subject).accessToken, res as any);

    expect(res.json).toHaveBeenCalledWith({ active: false });
    expect(record.mock.calls[0][0]).toMatchObject({ outcome: 'inactive', custodianId: 'lab-a' });
  });

  it('reports a missing or invalid token as inactive without evaluating the decision', async () => {
    const { controller, evaluateNow, res } = setup(true);
    await controller.introspect(undefined, res as any);
    await controller.introspect('not-a-token', res as any);

    expect(evaluateNow).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenNthCalledWith(1, { active: false });
    expect(res.json).toHaveBeenNthCalledWith(2, { active: false });
  });
});

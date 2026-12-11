import { describe, it, expect } from '@jest/globals';
import * as crypto from 'crypto';
import { AccessTokenService } from './access-token.service';

const subject = {
  doctorId: '00000000-0000-0000-0002-000000000001',
  patientId: 'did:mfssia:patient:patient1',
  custodianId: 'lab-a',
  organizationId: 'hospital-1',
  nonce: '0x00112233445566778899aabbccddeeff',
};

function decode(part: string) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

function verifies(service: AccessTokenService, token: string) {
  const [header, payload, signature] = token.split('.');
  const key = crypto.createPublicKey({ key: service.jwks().keys[0] as any, format: 'jwk' });
  return crypto.verify('sha256', Buffer.from(`${header}.${payload}`),
    { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
}

describe('AccessTokenService', () => {
  it('issues an ES256 JWT access token that verifies with the published key', () => {
    const service = new AccessTokenService();
    const { accessToken, tokenType, expiresIn } = service.issue(subject);

    expect(tokenType).toBe('Bearer');
    expect(expiresIn).toBe(service.ttlSeconds);
    expect(decode(accessToken.split('.')[0])).toEqual({ alg: 'ES256', typ: 'at+jwt', kid: service.jwks().keys[0].kid });
    expect(verifies(service, accessToken)).toBe(true);
  });

  it('puts physician, custodian, patient, organization and the decision nonce into the claims', () => {
    const service = new AccessTokenService();
    const now = new Date('2026-12-11T12:00:00Z');
    const claims = decode(service.issue(subject, now).accessToken.split('.')[1]);

    expect(claims).toEqual({
      iss: service.issuer,
      sub: subject.doctorId,
      aud: 'lab-a',
      iat: now.getTime() / 1000,
      exp: now.getTime() / 1000 + service.ttlSeconds,
      jti: subject.nonce,
      patientDid: subject.patientId,
      organizationId: 'hospital-1',
    });
  });

  it('does not verify a token whose claims were changed', () => {
    const service = new AccessTokenService();
    const [header, payload, signature] = service.issue(subject).accessToken.split('.');
    const changed = Buffer.from(JSON.stringify({ ...decode(payload), aud: 'lab-c' })).toString('base64url');

    expect(verifies(service, `${header}.${changed}.${signature}`)).toBe(false);
  });

  it('verifies its own tokens and returns their claims', () => {
    const service = new AccessTokenService();
    const now = new Date();
    const claims = service.verify(service.issue(subject, now).accessToken, now);

    expect(claims).toMatchObject({ sub: subject.doctorId, aud: 'lab-a', jti: subject.nonce, patientDid: subject.patientId });
  });

  it('rejects expired, changed, foreign and malformed tokens', () => {
    const service = new AccessTokenService();
    const issuedAt = new Date('2026-12-11T12:00:00Z');
    const token = service.issue(subject, issuedAt).accessToken;
    const [header, payload, signature] = token.split('.');
    const changed = Buffer.from(JSON.stringify({ ...decode(payload), aud: 'lab-c' })).toString('base64url');

    expect(service.verify(token, new Date(issuedAt.getTime() + service.ttlSeconds * 1000))).toBeNull();
    expect(service.verify(`${header}.${changed}.${signature}`, issuedAt)).toBeNull();
    expect(new AccessTokenService().verify(token, issuedAt)).toBeNull();
    expect(service.verify('not-a-token', issuedAt)).toBeNull();
  });

  it('publishes the key with its RFC 7638 thumbprint as kid and points discovery to it', () => {
    const service = new AccessTokenService();
    const key = service.jwks().keys[0];
    const thumbprint = crypto.createHash('sha256')
      .update(JSON.stringify({ crv: key.crv, kty: key.kty, x: key.x, y: key.y })).digest('base64url');

    expect(key).toMatchObject({ kty: 'EC', crv: 'P-256', use: 'sig', alg: 'ES256', kid: thumbprint });
    expect(key).not.toHaveProperty('d');
    expect(service.openidConfiguration()).toMatchObject({
      issuer: service.issuer,
      jwks_uri: `${service.issuer}/.well-known/jwks.json`,
    });
  });
});

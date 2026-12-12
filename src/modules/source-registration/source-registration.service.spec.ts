import { describe, it, expect, jest } from '@jest/globals';
import { BadRequestException } from '@nestjs/common';
import * as crypto from 'crypto';
import { canonizeJsonLd } from '@/providers/dkg/rdf-quads';
import { SourceRegistrationService } from './source-registration.service';
import { jwkThumbprint, literalValue } from './source-jwk';

const DID = 'did:mfssia:source:lab-a';
const NAME = 'Lab A';

function sourceKey() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { kty, crv, x, y } = publicKey.export({ format: 'jwk' });
  return { privateKey, jwk: { kty, crv, x, y } as Record<string, string> };
}

function sign(privateKey: crypto.KeyObject, nonce: string) {
  return crypto.sign('sha256', Buffer.from(nonce, 'utf8'), { key: privateKey, dsaEncoding: 'ieee-p1363' })
    .toString('base64url');
}

function setup(rows: unknown[] = []) {
  const createAsset = jest.fn(async (_asset: any) => ({ UAL: 'did:dkg:context-graph:mfssia-ehealth/source-1' }));
  const findAssets = jest.fn(async (_sparql: string) => ({ data: rows }));
  const record = jest.fn(async (_event: any) => ({ id: 'event-1' }));
  const service = new SourceRegistrationService({ createAsset, findAssets } as any, { record } as any);
  return { service, createAsset, findAssets, record };
}

describe('SourceRegistrationService', () => {
  it('C-SRC-1: answers a valid DID and ES256 key with a nonce and the key thumbprint as kid', async () => {
    const { service } = setup();
    const { jwk } = sourceKey();
    const now = new Date('2026-12-12T10:00:00Z');
    const challenge = await service.challenge(DID, jwk, NAME, now);

    expect(challenge).toMatchObject({ challengeSet: 'DataSourceRegistrationSet', kid: jwkThumbprint(jwk as any) });
    expect(challenge.nonce).toMatch(/^0x[0-9a-f]{64}$/);
    expect(challenge.expiresAt).toBe(new Date(now.getTime() + service.ttlSeconds * 1000).toISOString());
  });

  it.each([
    ['no DID', 'lab-a', sourceKey().jwk, NAME],
    ['no name', DID, sourceKey().jwk, undefined],
    ['a blank name', DID, sourceKey().jwk, '  '],
    ['a name with a line break', DID, sourceKey().jwk, 'Lab\nA'],
    ['a name too long', DID, sourceKey().jwk, 'L'.repeat(201)],
    ['a private key', DID, { ...sourceKey().jwk, d: 'jpsQ' }, NAME],
    ['another curve', DID, { ...sourceKey().jwk, crv: 'P-384' }, NAME],
    ['another algorithm', DID, { ...sourceKey().jwk, alg: 'RS256' }, NAME],
    ['a kid that is not the thumbprint', DID, { ...sourceKey().jwk, kid: 'lab-a' }, NAME],
    ['a point off the curve', DID, { ...sourceKey().jwk, y: Buffer.alloc(32, 1).toString('base64url') }, NAME],
  ])('C-SRC-1: refuses %s and logs the refusal', async (_case, did, jwk, name) => {
    const { service, record } = setup();

    await expect(service.challenge(did, jwk, name)).rejects.toBeInstanceOf(BadRequestException);
    expect(record.mock.calls[0][0]).toMatchObject({
      eventType: 'source.registration', outcome: 'refused', details: { failedChallenge: 'C-SRC-1' },
    });
  });

  it('C-SRC-2: registers the source when the nonce is signed with the key and publishes it to the DKG', async () => {
    const { service, createAsset, record } = setup();
    const { privateKey, jwk } = sourceKey();
    const challenge = await service.challenge(DID, jwk, ` ${NAME} `);
    const decision = await service.respond(challenge.challengeId, sign(privateKey, challenge.nonce));

    expect(decision).toMatchObject({
      registered: true, failedChallenge: null, did: DID, name: NAME, kid: challenge.kid,
      verificationMethod: `${DID}#${challenge.kid}`, UAL: 'did:dkg:context-graph:mfssia-ehealth/source-1',
    });
    const asset = createAsset.mock.calls[0][0];
    expect(asset).toMatchObject({
      '@id': DID, '@type': 'rs:RegisteredDataSource', did: DID, name: NAME,
      verificationMethod: {
        '@id': `${DID}#${challenge.kid}`, '@type': 'sec:JsonWebKey',
        publicKeyJwk: { ...jwk, kid: challenge.kid, use: 'sig', alg: 'ES256' },
      },
    });
    expect(asset.verificationMethod.publicKeyJwk).not.toHaveProperty('d');
    expect(record.mock.calls[0][0]).toMatchObject({ outcome: 'registered', details: { did: DID, name: NAME, kid: challenge.kid } });
  });

  it('C-SRC-2: refuses a signature by another key, without publishing', async () => {
    const { service, createAsset, record } = setup();
    const { jwk } = sourceKey();
    const challenge = await service.challenge(DID, jwk, NAME);
    const decision = await service.respond(challenge.challengeId, sign(sourceKey().privateKey, challenge.nonce));

    expect(decision).toMatchObject({ registered: false, failedChallenge: 'C-SRC-2', did: DID, UAL: null });
    expect(createAsset).not.toHaveBeenCalled();
    expect(record.mock.calls[0][0]).toMatchObject({ outcome: 'refused', details: { failedChallenge: 'C-SRC-2' } });
  });

  it('C-SRC-2: a challenge can be answered once and not after it expired', async () => {
    const { service } = setup();
    const { privateKey, jwk } = sourceKey();
    const issuedAt = new Date('2026-12-12T10:00:00Z');

    const used = await service.challenge(DID, jwk, NAME, issuedAt);
    await service.respond(used.challengeId, sign(privateKey, used.nonce), issuedAt);
    expect(await service.respond(used.challengeId, sign(privateKey, used.nonce), issuedAt))
      .toMatchObject({ registered: false, failedChallenge: 'C-SRC-2' });

    const late = await service.challenge(DID, jwk, NAME, issuedAt);
    const expired = new Date(issuedAt.getTime() + service.ttlSeconds * 1000);
    expect(await service.respond(late.challengeId, sign(privateKey, late.nonce), expired))
      .toMatchObject({ registered: false, failedChallenge: 'C-SRC-2' });
  });

  it('publishes the key as an rdf:JSON literal of sec:publicKeyJwk and the name as skos:prefLabel', async () => {
    const { service } = setup();
    const { jwk } = sourceKey();
    const kid = jwkThumbprint(jwk as any);
    const nquads = await canonizeJsonLd(service.registrationAsset(DID, { ...jwk, kid, use: 'sig', alg: 'ES256' } as any, NAME));

    expect(nquads).toContain(`<${DID}> <http://www.w3.org/1999/02/22-rdf-syntax-ns#type> <https://mfssia.io/ontology/review-signal#RegisteredDataSource>`);
    expect(nquads).toContain(`<${DID}> <https://w3id.org/security#verificationMethod> <${DID}#${kid}>`);
    expect(nquads).toMatch(/<https:\/\/w3id\.org\/security#publicKeyJwk> ".*"\^\^<http:\/\/www\.w3\.org\/1999\/02\/22-rdf-syntax-ns#JSON>/);
    expect(nquads).toContain(`<${DID}> <http://www.w3.org/2004/02/skos/core#prefLabel> "${NAME}"`);
  });

  it('reads the directory of registered sources from the DKG, narrowed to a name', async () => {
    const rows = [
      { did: '"did:mfssia:source:lab-a"', name: '"Lab A"' },
      { did: '"did:mfssia:source:lab-b"', name: '"Lab B"' },
      { did: '"did:mfssia:source:lab-b"', name: '"Lab B"' },
      { did: '"not a did"', name: '"Lab B"' },
    ];
    const { service, findAssets } = setup(rows);

    expect(await service.sources()).toEqual({ sources: [
      { did: 'did:mfssia:source:lab-a', name: 'Lab A' }, { did: 'did:mfssia:source:lab-b', name: 'Lab B' },
    ] });
    expect(await service.sources('  lab b ')).toEqual({ sources: [{ did: 'did:mfssia:source:lab-b', name: 'Lab B' }] });
    expect(await service.sources('Lab Z')).toEqual({ sources: [] });
    expect(findAssets.mock.calls[0][0]).toContain('skos:prefLabel ?name');
  });

  it('reads the registered keys of a source from the DKG as a JWK Set', async () => {
    const { jwk } = sourceKey();
    const kid = jwkThumbprint(jwk as any);
    const literal = `"${JSON.stringify({ ...jwk, kid, use: 'sig', alg: 'ES256' }).replace(/"/g, '\\"')}"`
      + '^^<http://www.w3.org/1999/02/22-rdf-syntax-ns#JSON>';
    const { service, findAssets } = setup([{ key: `${DID}#${kid}`, jwk: literal }, { key: 'x', jwk: '"not json"' }]);

    expect(await service.keys(DID)).toEqual({ did: DID, keys: [{ ...jwk, kid, use: 'sig', alg: 'ES256' }] });
    expect(findAssets.mock.calls[0][0]).toContain(`rx:did "${DID}"`);
    await expect(service.keys('did:x:"} . ?s ?p ?o {')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('unescapes N-Triples literals', () => {
    expect(literalValue('"{\\"a\\":\\"b\\\\n\\"}"^^<http://www.w3.org/1999/02/22-rdf-syntax-ns#JSON>')).toBe('{"a":"b\\n"}');
    expect(literalValue('"x\\ty"')).toBe('x\ty');
    expect(literalValue('plain')).toBe('plain');
  });
});

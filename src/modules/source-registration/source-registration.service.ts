import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import { DkgService } from '@/providers/dkg/dkg.service';
import { DkgUnavailableException } from '@/shared/exceptions/dkg-unavailable.exception';
import { AuditLogService } from '../audit-log/audit-log.service';
import { SourceJwk, isDid, literalValue, toSourceJwk, verifyEs256 } from './source-jwk';

const RS = 'https://mfssia.io/ontology/review-signal#';
const RX = 'https://mfssia.io/ontology/prescription#';
const SEC = 'https://w3id.org/security#';

export interface RegistrationChallenge {
  challengeId: string;
  challengeSet: string;
  nonce: string; // to be signed by the source (C-SRC-2): the UTF-8 bytes of this string
  expiresAt: string;
  kid: string;
}

export interface RegistrationDecision {
  registered: boolean;
  challengeSet: string;
  failedChallenge: 'C-SRC-2' | null;
  did: string | null;
  kid: string | null;
  verificationMethod: string | null; // DID URL of the key: <did>#<kid>
  UAL: string | null;
  reason: string;
}

interface PendingRegistration {
  did: string;
  jwk: SourceJwk;
  nonce: string;
  expiresAt: number; // ms
}

// Runs the DataSourceRegistrationSet (ALL_MANDATORY) for the system of a data source:
//   C-SRC-1  the source states its DID and its public verification key as a JWK (ES256);
//            MFSSIA checks the form and answers with a fresh nonce
//   C-SRC-2  the source signs the nonce with the private key; MFSSIA verifies the signature with the JWK
// Only when both pass, MFSSIA publishes the source as rs:RegisteredDataSource to the DKG, with the key as
// sec:JsonWebKey (id <did>#<kid>) under sec:verificationMethod. Registration authenticates the key holder; it
// neither approves the source (rs:ApprovedDataSource) nor proves control of the DID beyond this key.
// A source may register several keys (e.g. one per start); each is published next to the earlier ones.
// Every decision is recorded in the audit log (eventType source.registration).
// Open challenges are kept in memory for SOURCE_REGISTRATION_CHALLENGE_TTL_SECONDS (default 120) and can be
// answered once.
@Injectable()
export class SourceRegistrationService {
  private readonly logger = new Logger(SourceRegistrationService.name);
  static readonly CHALLENGE_SET = 'DataSourceRegistrationSet';
  private static readonly MAX_PENDING = 1000;
  readonly ttlSeconds = Number(process.env.SOURCE_REGISTRATION_CHALLENGE_TTL_SECONDS) || 120;
  private readonly pending = new Map<string, PendingRegistration>();

  constructor(
    private readonly dkgService: DkgService,
    private readonly auditLog: AuditLogService,
  ) {}

  // C-SRC-1: checks DID and key and opens the challenge of C-SRC-2.
  async challenge(did: unknown, jwk: unknown, now: Date = new Date()): Promise<RegistrationChallenge> {
    const key = isDid(did) ? toSourceJwk(jwk) : { error: 'did must be a DID (did:<method>:<id>)' };
    if ('error' in key) {
      await this.record('refused', isDid(did) ? did : null, null, { failedChallenge: 'C-SRC-1', explanation: key.error });
      throw new BadRequestException({ error: 'invalid_registration', failedChallenge: 'C-SRC-1', reason: key.error });
    }

    this.dropExpired(now.getTime());
    if (this.pending.size >= SourceRegistrationService.MAX_PENDING) {
      throw new BadRequestException({ error: 'too_many_open_registrations', reason: 'try again later' });
    }

    const challengeId = crypto.randomUUID();
    const nonce = `0x${crypto.randomBytes(32).toString('hex')}`;
    const expiresAt = now.getTime() + this.ttlSeconds * 1000;
    this.pending.set(challengeId, { did: did as string, jwk: key.jwk, nonce, expiresAt });
    return {
      challengeId,
      challengeSet: SourceRegistrationService.CHALLENGE_SET,
      nonce,
      expiresAt: new Date(expiresAt).toISOString(),
      kid: key.jwk.kid,
    };
  }

  // C-SRC-2: verifies the signature of the nonce and, if it holds, publishes the registration.
  async respond(challengeId: string, signature: string, now: Date = new Date()): Promise<RegistrationDecision> {
    const open = this.pending.get(challengeId);
    this.pending.delete(challengeId); // one answer per challenge, whatever its outcome

    if (!open || open.expiresAt <= now.getTime()) {
      return this.refuse(open, 'C-SRC-2 failed: challenge unknown, already answered or expired');
    }
    if (!verifyEs256(open.jwk, Buffer.from(open.nonce, 'utf8'), signature)) {
      return this.refuse(open, 'C-SRC-2 failed: signature of the nonce does not verify with the registered key');
    }

    const verificationMethod = `${open.did}#${open.jwk.kid}`;
    let ual: string;
    try {
      ual = (await this.dkgService.createAsset(this.registrationAsset(open.did, open.jwk) as any)).UAL;
    } catch (e: any) {
      await this.record('unavailable', open.did, open.jwk.kid, { error: e?.message ?? 'DKG write failed' });
      throw new DkgUnavailableException('DKG unavailable while publishing the source registration', e);
    }

    await this.record('registered', open.did, open.jwk.kid, { verificationMethod, ual });
    this.logger.log(`Data source ${open.did} registered key ${open.jwk.kid} → UAL=${ual}`);
    return {
      registered: true,
      challengeSet: SourceRegistrationService.CHALLENGE_SET,
      failedChallenge: null,
      did: open.did,
      kid: open.jwk.kid,
      verificationMethod,
      UAL: ual,
      reason: 'Registered: source holds the private key of the stated verification key',
    };
  }

  // The registered verification keys of a source, from the DKG, as a JWK Set (RFC 7517).
  async keys(did: string): Promise<{ did: string; keys: SourceJwk[] }> {
    if (!isDid(did)) throw new BadRequestException({ error: 'invalid_did', reason: 'did must be a DID (did:<method>:<id>)' });
    const sparql = `
      PREFIX rs: <${RS}>
      PREFIX rx: <${RX}>
      PREFIX sec: <${SEC}>
      SELECT DISTINCT ?key ?jwk WHERE {
        ?source a rs:RegisteredDataSource ;
                rx:did "${did}" ;
                sec:verificationMethod ?key .
        ?key a sec:JsonWebKey ;
             sec:publicKeyJwk ?jwk .
      }
    `;
    let rows: any[];
    try {
      const result = (await this.dkgService.findAssets(sparql)) as any;
      rows = result?.data ?? result;
      if (!Array.isArray(rows)) throw new Error('Unexpected DKG SPARQL response');
    } catch (e: any) {
      this.logger.warn(`Source key lookup failed: ${e.message}`);
      throw new DkgUnavailableException('DKG unavailable while reading source keys', e);
    }

    const keys = new Map<string, SourceJwk>();
    for (const row of rows) {
      try {
        const parsed = toSourceJwk(JSON.parse(literalValue(row.jwk ?? row['?jwk'])));
        if ('jwk' in parsed) keys.set(parsed.jwk.kid, parsed.jwk);
      } catch {
        this.logger.warn(`Skipping a registered key of ${did} that is not a JSON Web Key`);
      }
    }
    return { did, keys: [...keys.values()] };
  }

  // JSON-LD of the registration; the shapes rss:RegisteredDataSourceShape and rss:JsonWebKeyShape describe it.
  registrationAsset(did: string, jwk: SourceJwk) {
    return {
      '@context': {
        rs: RS,
        rx: RX,
        sec: SEC,
        did: 'rx:did',
        verificationMethod: { '@id': 'sec:verificationMethod', '@type': '@id' },
        publicKeyJwk: { '@id': 'sec:publicKeyJwk', '@type': '@json' },
      },
      '@id': did,
      '@type': 'rs:RegisteredDataSource',
      did,
      verificationMethod: {
        '@id': `${did}#${jwk.kid}`,
        '@type': 'sec:JsonWebKey',
        publicKeyJwk: jwk,
      },
    };
  }

  private async refuse(open: PendingRegistration | undefined, reason: string): Promise<RegistrationDecision> {
    await this.record('refused', open?.did ?? null, open?.jwk.kid ?? null, { failedChallenge: 'C-SRC-2', explanation: reason });
    return {
      registered: false,
      challengeSet: SourceRegistrationService.CHALLENGE_SET,
      failedChallenge: 'C-SRC-2',
      did: open?.did ?? null,
      kid: open?.jwk.kid ?? null,
      verificationMethod: null,
      UAL: null,
      reason,
    };
  }

  private async record(outcome: string, did: string | null, kid: string | null, details: Record<string, unknown>) {
    await this.auditLog.record({
      eventType: 'source.registration',
      outcome,
      patientId: null,
      doctorId: null,
      organizationId: null,
      custodianId: null,
      resource: SourceRegistrationService.CHALLENGE_SET,
      reason: outcome,
      details: { did, kid, ...details },
      runId: null,
    });
  }

  private dropExpired(nowMs: number) {
    for (const [id, p] of this.pending) if (p.expiresAt <= nowMs) this.pending.delete(id);
  }
}

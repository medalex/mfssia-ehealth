import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import { DkgService } from '@/providers/dkg/dkg.service';
import { DkgUnavailableException } from '@/shared/exceptions/dkg-unavailable.exception';
import { AuditLogService } from '../audit-log/audit-log.service';
import { SourceJwk, isDid, literalValue, toSourceJwk, verifyEs256 } from './source-jwk';

const RS = 'https://mfssia.io/ontology/review-signal#';
const RX = 'https://mfssia.io/ontology/prescription#';
const SEC = 'https://w3id.org/security#';
const SKOS = 'http://www.w3.org/2004/02/skos/core#';

const MAX_NAME_LENGTH = 200;

// The DID of the data source a custodian id names: the custodian id of a source (the aud of its access tokens and
// the custodian a consent covers) is the last part of its DID, e.g. lab-1 ↔ did:mfssia:source:lab-1.
export const SOURCE_DID_PREFIX = 'did:mfssia:source:';
export const sourceDidOf = (custodianId: string) => `${SOURCE_DID_PREFIX}${custodianId}`;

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
  name: string | null;
  kid: string | null;
  verificationMethod: string | null; // DID URL of the key: <did>#<kid>
  UAL: string | null;
  reason: string;
}

// An entry of the directory of registered sources: the DID and the name the source is mentioned by.
export interface RegisteredSource {
  did: string;
  name: string;
}

interface PendingRegistration {
  did: string;
  name: string;
  jwk: SourceJwk;
  nonce: string;
  expiresAt: number; // ms
}

// Runs the DataSourceRegistrationSet (ALL_MANDATORY) for the system of a data source:
//   C-SRC-1  the source states its DID, its name and its public verification key as a JWK (ES256);
//            MFSSIA checks the form and answers with a fresh nonce
//   C-SRC-2  the source signs the nonce with the private key; MFSSIA verifies the signature with the JWK
// Only when both pass, MFSSIA publishes the source as rs:RegisteredDataSource to the DKG, named by
// skos:prefLabel, with the key as sec:JsonWebKey (id <did>#<kid>) under sec:verificationMethod. The names
// make the registered sources a directory: a source mentioned in a record (e.g. "Lab B") is looked up by name.
// The name is as the source states it; registration does not check it. Registration authenticates the key holder; it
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

  // C-SRC-1: checks DID, name and key and opens the challenge of C-SRC-2.
  async challenge(did: unknown, jwk: unknown, name: unknown, now: Date = new Date()): Promise<RegistrationChallenge> {
    const nameError = SourceRegistrationService.nameError(name);
    const key = !isDid(did)
      ? { error: 'did must be a DID (did:<method>:<id>)' }
      : nameError
        ? { error: nameError }
        : toSourceJwk(jwk);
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
    this.pending.set(challengeId, { did: did as string, name: (name as string).trim(), jwk: key.jwk, nonce, expiresAt });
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
      ual = (await this.dkgService.createAsset(this.registrationAsset(open.did, open.jwk, open.name) as any)).UAL;
    } catch (e: any) {
      await this.record('unavailable', open.did, open.jwk.kid, { error: e?.message ?? 'DKG write failed' });
      throw new DkgUnavailableException('DKG unavailable while publishing the source registration', e);
    }

    await this.record('registered', open.did, open.jwk.kid, { name: open.name, verificationMethod, ual });
    this.logger.log(`Data source ${open.did} registered key ${open.jwk.kid} → UAL=${ual}`);
    return {
      registered: true,
      challengeSet: SourceRegistrationService.CHALLENGE_SET,
      failedChallenge: null,
      did: open.did,
      name: open.name,
      kid: open.jwk.kid,
      verificationMethod,
      UAL: ual,
      reason: 'Registered: source holds the private key of the stated verification key',
    };
  }

  // The registered verification keys of a source, from the DKG, as a JWK Set (RFC 7517).
  // Whether the source is registered: the DKG holds at least one key registered for its DID.
  async isRegistered(did: string): Promise<boolean> {
    return (await this.keys(did)).keys.length > 0;
  }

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

  // The directory of registered sources, from the DKG: every registered source with its name; with name, only
  // the sources of that name (compared without case and surrounding spaces).
  async sources(name?: string): Promise<{ sources: RegisteredSource[] }> {
    const sparql = `
      PREFIX rs: <${RS}>
      PREFIX rx: <${RX}>
      PREFIX skos: <${SKOS}>
      SELECT DISTINCT ?did ?name WHERE {
        ?source a rs:RegisteredDataSource ;
                rx:did ?did ;
                skos:prefLabel ?name .
      }
    `;
    let rows: any[];
    try {
      const result = (await this.dkgService.findAssets(sparql)) as any;
      rows = result?.data ?? result;
      if (!Array.isArray(rows)) throw new Error('Unexpected DKG SPARQL response');
    } catch (e: any) {
      this.logger.warn(`Source directory lookup failed: ${e.message}`);
      throw new DkgUnavailableException('DKG unavailable while reading the source directory', e);
    }

    const wanted = name?.trim().toLowerCase();
    const found = new Map<string, RegisteredSource>();
    for (const row of rows) {
      const entry = { did: literalValue(row.did ?? row['?did']), name: literalValue(row.name ?? row['?name']) };
      if (!isDid(entry.did) || !entry.name) continue;
      if (wanted && entry.name.trim().toLowerCase() !== wanted) continue;
      found.set(`${entry.did}\n${entry.name}`, entry);
    }
    return { sources: [...found.values()] };
  }

  // JSON-LD of the registration; the shapes rss:RegisteredDataSourceShape and rss:JsonWebKeyShape describe it.
  registrationAsset(did: string, jwk: SourceJwk, name: string) {
    return {
      '@context': {
        rs: RS,
        rx: RX,
        sec: SEC,
        skos: SKOS,
        did: 'rx:did',
        name: 'skos:prefLabel',
        verificationMethod: { '@id': 'sec:verificationMethod', '@type': '@id' },
        publicKeyJwk: { '@id': 'sec:publicKeyJwk', '@type': '@json' },
      },
      '@id': did,
      '@type': 'rs:RegisteredDataSource',
      did,
      name,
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
      name: open?.name ?? null,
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

  // Why a name is not acceptable (C-SRC-1), or null.
  private static nameError(name: unknown): string | null {
    if (typeof name !== 'string' || !name.trim()) return 'name must be a non-empty string';
    if (name.length > MAX_NAME_LENGTH) return `name must be at most ${MAX_NAME_LENGTH} characters`;
    if (/[\u0000-\u001f\u007f]/.test(name)) return 'name must not contain control characters';
    return null;
  }

  private dropExpired(nowMs: number) {
    for (const [id, p] of this.pending) if (p.expiresAt <= nowMs) this.pending.delete(id);
  }
}

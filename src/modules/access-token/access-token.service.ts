import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';

export interface AccessTokenSubject {
  doctorId: string;
  patientId: string; // the DID of the patient
  custodianId: string;
  organizationId: string | null;
  nonce: string; // nonce of the access decision; becomes the token id (jti)
}

export interface PublicJwk {
  kty: string;
  crv: string;
  x: string;
  y: string;
  kid: string;
  use: string;
  alg: string;
}

export interface AccessTokenClaims {
  iss: string;
  sub: string; // physician
  aud: string; // custodian
  iat: number;
  exp: number;
  jti: string; // nonce of the access decision
  patientDid: string;
  organizationId: string | null;
}

export interface IssuedAccessToken {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number; // seconds
}

// Hands over a granted access decision as a signed access token: the decision (ConsentAccessSet) is made by
// PhysicianAccessService, this service issues its result as a JWT access token (OAuth 2.0, JWT profile
// RFC 9068) signed with ES256, with the key id in the kid header. The custodian validates it itself with the
// public key from GET /.well-known/jwks.json and does not call MFSSIA per request.
//   iss  ACCESS_TOKEN_ISSUER (the MFSSIA API base URL as the custodians reach it)
//   sub  physician, aud custodian, patientDid patient, organizationId organization of the physician
//   jti  nonce of the access decision (as in the audit log), for single use at the custodian
//   exp  iat + ACCESS_TOKEN_TTL_SECONDS (default 60)
// The signing key comes from ACCESS_TOKEN_PRIVATE_KEY (PKCS#8 PEM, P-256); without it a key is generated at
// start, so tokens issued before a restart no longer verify.
@Injectable()
export class AccessTokenService {
  private readonly logger = new Logger(AccessTokenService.name);
  readonly issuer = (process.env.ACCESS_TOKEN_ISSUER || 'http://localhost:4000/api').replace(/\/$/, '');
  readonly ttlSeconds = Number(process.env.ACCESS_TOKEN_TTL_SECONDS) || 60;
  private readonly privateKey: crypto.KeyObject;
  private readonly publicKey: crypto.KeyObject;
  private readonly publicJwk: PublicJwk;

  constructor() {
    const pem = process.env.ACCESS_TOKEN_PRIVATE_KEY;
    if (pem) {
      this.privateKey = crypto.createPrivateKey(pem.replace(/\\n/g, '\n'));
    } else {
      this.privateKey = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
      this.logger.log('ACCESS_TOKEN_PRIVATE_KEY not set: access token signing key generated at start');
    }
    this.publicKey = crypto.createPublicKey(this.privateKey);
    const jwk = this.publicKey.export({ format: 'jwk' });
    // Key id: the JWK thumbprint (RFC 7638) of the public key
    const kid = base64url(crypto.createHash('sha256')
      .update(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }))
      .digest());
    this.publicJwk = { kty: jwk.kty!, crv: jwk.crv!, x: jwk.x!, y: jwk.y!, kid, use: 'sig', alg: 'ES256' };
  }

  issue(subject: AccessTokenSubject, now: Date = new Date()): IssuedAccessToken {
    const iat = Math.floor(now.getTime() / 1000);
    const header = { alg: 'ES256', typ: 'at+jwt', kid: this.publicJwk.kid };
    const payload: AccessTokenClaims = {
      iss: this.issuer,
      sub: subject.doctorId,
      aud: subject.custodianId,
      iat,
      exp: iat + this.ttlSeconds,
      jti: subject.nonce,
      patientDid: subject.patientId,
      organizationId: subject.organizationId,
    };
    const input = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(payload))}`;
    const signature = crypto.sign('sha256', Buffer.from(input), { key: this.privateKey, dsaEncoding: 'ieee-p1363' });
    return { accessToken: `${input}.${base64url(signature)}`, tokenType: 'Bearer', expiresIn: this.ttlSeconds };
  }

  // The claims of a token issued by this service if its signature, issuer and expiry are valid, else null.
  verify(token: string, now: Date = new Date()): AccessTokenClaims | null {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, payload, signature] = parts;
    try {
      const h = JSON.parse(Buffer.from(header, 'base64url').toString('utf8'));
      if (h.alg !== 'ES256' || h.kid !== this.publicJwk.kid) return null;
      const valid = crypto.verify('sha256', Buffer.from(`${header}.${payload}`),
        { key: this.publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'));
      if (!valid) return null;
      const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as AccessTokenClaims;
      if (claims.iss !== this.issuer || claims.exp <= Math.floor(now.getTime() / 1000)) return null;
      return claims;
    } catch {
      return null;
    }
  }

  // JWK Set (RFC 7517) with the public key that verifies the access tokens.
  jwks() {
    return { keys: [this.publicJwk] };
  }

  // Discovery document; standard JWT validators (e.g. ASP.NET JwtBearer with
  // Authority = issuer) find the key through jwks_uri.
  openidConfiguration() {
    return {
      issuer: this.issuer,
      jwks_uri: `${this.issuer}/.well-known/jwks.json`,
      introspection_endpoint: `${this.issuer}/oauth/introspect`,
      token_endpoint_auth_methods_supported: ['none'],
      id_token_signing_alg_values_supported: ['ES256'],
      response_types_supported: ['token'],
      subject_types_supported: ['public'],
    };
  }
}

function base64url(data: string | Buffer): string {
  return Buffer.from(data).toString('base64url');
}

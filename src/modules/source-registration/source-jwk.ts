import * as crypto from 'crypto';

// Public verification key of a data source as a JSON Web Key (RFC 7517): ECDSA P-256 for ES256 (RFC 7518).
// Only these members are kept and published; kid is the JWK thumbprint (RFC 7638).
export interface SourceJwk {
  kty: 'EC';
  crv: 'P-256';
  x: string;
  y: string;
  kid: string;
  use: 'sig';
  alg: 'ES256';
}

// DID syntax (W3C DID Core): did:<method>:<method-specific id>, without path, query or fragment. Strict, so a
// DID can be put into a SPARQL string literal as it is.
const DID_PATTERN = /^did:[a-z0-9]+:[A-Za-z0-9._%-]+(:[A-Za-z0-9._%-]+)*$/;

export function isDid(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 255 && DID_PATTERN.test(value);
}

export function jwkThumbprint(jwk: { crv: string; kty: string; x: string; y: string }): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }))
    .digest('base64url');
}

// The key as SourceJwk if it is a public ES256 key, else the reason why not.
export function toSourceJwk(input: unknown): { jwk: SourceJwk } | { error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: 'jwk must be a JSON object' };
  const k = input as Record<string, unknown>;
  if ('d' in k) return { error: 'jwk contains private key parameters (d)' };
  if (k.kty !== 'EC' || k.crv !== 'P-256') return { error: 'jwk must be an EC key on P-256 (ES256)' };
  if (k.alg !== undefined && k.alg !== 'ES256') return { error: 'jwk alg must be ES256' };
  if (k.use !== undefined && k.use !== 'sig') return { error: 'jwk use must be sig' };
  if (!isCoordinate(k.x) || !isCoordinate(k.y)) return { error: 'jwk x and y must be 32-byte base64url values' };
  try {
    // Rejects a point that is not on the curve.
    crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: k.x, y: k.y }, format: 'jwk' });
  } catch {
    return { error: 'jwk is not a valid P-256 public key' };
  }
  const kid = jwkThumbprint({ crv: 'P-256', kty: 'EC', x: k.x as string, y: k.y as string });
  if (k.kid !== undefined && k.kid !== kid) return { error: 'jwk kid must be its RFC 7638 thumbprint' };
  return { jwk: { kty: 'EC', crv: 'P-256', x: k.x as string, y: k.y as string, kid, use: 'sig', alg: 'ES256' } };
}

// Whether signature (base64url of the 64-byte r||s, as in JWS) is an ES256 signature of data under jwk.
export function verifyEs256(jwk: SourceJwk, data: Buffer, signature: string): boolean {
  if (typeof signature !== 'string' || !/^[A-Za-z0-9_-]+$/.test(signature)) return false;
  const sig = Buffer.from(signature, 'base64url');
  if (sig.length !== 64) return false;
  try {
    const key = crypto.createPublicKey({ key: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, format: 'jwk' });
    return crypto.verify('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, sig);
  } catch {
    return false;
  }
}

// The value of an RDF literal as the DKG returns it in SPARQL bindings (N-Triples form, e.g.
// "{\"kty\":\"EC\"}"^^<http://www.w3.org/1999/02/22-rdf-syntax-ns#JSON>); a value without quotes is returned as is.
export function literalValue(term: string): string {
  const m = /^"((?:[^"\\]|\\.)*)"(?:\^\^<[^>]*>|@[A-Za-z0-9-]+)?$/s.exec(term ?? '');
  if (!m) return term;
  return m[1].replace(/\\(u[0-9A-Fa-f]{4}|U[0-9A-Fa-f]{8}|.)/g, (_, e: string) => {
    if (e[0] === 'u' || e[0] === 'U') return String.fromCodePoint(parseInt(e.slice(1), 16));
    return ({ t: '\t', n: '\n', r: '\r', b: '\b', f: '\f', '"': '"', "'": "'", '\\': '\\' } as Record<string, string>)[e] ?? e;
  });
}

function isCoordinate(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9_-]{43}$/.test(v) && Buffer.from(v, 'base64url').length === 32;
}

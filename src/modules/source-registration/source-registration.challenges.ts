import { MFSSIA_CONTEXT } from '@/providers/dkg/mfssia.context';

// Static governance documents anchored in the DKG for the registration of data source systems
// (rs:DataSourceRegistrationSet in the review-signal ontology):
//   C-SRC-1  source system registration (DID and public verification key as a JWK)
//   C-SRC-2  proof of key possession (signature of the challenge nonce)
//   DataSourceRegistrationSet — the set (ALL_MANDATORY) binding them together.
// In the MFSSIA model the composition of a set is configured by the participants (governance); in this
// prototype it is fixed here and SourceRegistrationService evaluates exactly these two challenges.

export const CHALLENGE_SRC_1 = {
  '@context': MFSSIA_CONTEXT,
  '@type': 'mfssia:ChallengeDefinition',
  '@id': 'urn:challenge-definition:C-SRC-1',
  code: 'C-SRC-1',
  name: 'Source System Registration',
  description:
    'The system of a data source of any type (hospital, laboratory, PHR application or device) states its DID and its public verification key.',
  factorClass: 'SourceIntegrity',
  question: 'State your DID and your public verification key as a JSON Web Key (EC P-256, ES256).',
  expectedEvidence: [
    { type: 'reference', name: 'did', dataType: 'string' },
    { type: 'key', name: 'jwk', dataType: 'json' },
  ],
  oracle: {
    type: 'verifier',
    name: 'SourceKeyFormCheck',
    oracleType: 'internal',
    verificationMethod:
      'did matches did:<method>:<id> AND jwk is a public EC P-256 key without private parameters AND kid (if given) equals its RFC 7638 thumbprint',
  },
  evaluation: {
    resultType: 'boolean',
    passCondition: 'didWellFormed AND publicKeyValid',
  },
  failureEffect: 'Registration refused — no challenge for C-SRC-2 is issued.',
  reusability: 'single-use',
  version: '1.0',
  status: 'Active',
};

export const CHALLENGE_SRC_2 = {
  '@context': MFSSIA_CONTEXT,
  '@type': 'mfssia:ChallengeDefinition',
  '@id': 'urn:challenge-definition:C-SRC-2',
  code: 'C-SRC-2',
  name: 'Proof of Key Possession',
  description:
    'The source system shows that it holds the private key of the verification key stated in C-SRC-1.',
  factorClass: 'AuthorAuthenticity',
  question: 'Sign the challenge nonce with the private key of the key you registered in C-SRC-1.',
  expectedEvidence: [
    { type: 'reference', name: 'challengeId', dataType: 'string' },
    { type: 'signature', name: 'signature', dataType: 'string' },
  ],
  oracle: {
    type: 'verifier',
    name: 'SourceKeyPossessionVerifier',
    oracleType: 'internal',
    verificationMethod:
      'verify the ES256 signature (r||s, base64url) of the UTF-8 nonce with the JWK of C-SRC-1; the challenge is open, unanswered and not expired',
  },
  evaluation: {
    resultType: 'boolean',
    passCondition: 'challengeOpen AND signatureValid',
  },
  failureEffect: 'Registration refused — the source is not published as registered.',
  reusability: 'single-use',
  version: '1.0',
  status: 'Active',
};

export const DATA_SOURCE_REGISTRATION_SET = {
  '@context': MFSSIA_CONTEXT,
  '@type': 'mfssia:ChallengeSet',
  '@id': 'urn:challenge-set:DataSourceRegistrationSet-v1.0',
  code: 'DataSourceRegistrationSet',
  name: 'Data Source Registration Set',
  description:
    'Registers the system of a data source with MFSSIA: its DID and a verification key whose private key it holds. Completion makes the source a registered data source (rs:RegisteredDataSource); it does not approve the source as trusted. Both challenges mandatory.',
  version: '1.0',
  status: 'Active',
  publishedBy: { type: 'Organization', name: 'MFSSIA' },
  mandatoryChallenges: [
    'urn:challenge-definition:C-SRC-1',
    'urn:challenge-definition:C-SRC-2',
  ],
  optionalChallenges: [],
  policy: {
    minChallengesRequired: 2,
    aggregationRule: 'ALL_MANDATORY',
    confidenceThreshold: null,
  },
  lifecycle: {
    creationEvent: 'MFSSIA governance onboarding',
    mutation: 'versioned',
    deprecationPolicy: 'supersede-by-version',
  },
};

export const SOURCE_REGISTRATION_DOCUMENTS = [
  CHALLENGE_SRC_1,
  CHALLENGE_SRC_2,
  DATA_SOURCE_REGISTRATION_SET,
];

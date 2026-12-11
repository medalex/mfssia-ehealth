export const RX_CONTEXT = {
  rx: 'https://mfssia.io/ontology/prescription#',
  mfssia: 'https://mfssia.org/ontology#',
  xsd: 'http://www.w3.org/2001/XMLSchema#',
  prov: 'http://www.w3.org/ns/prov#',

  // ── Policy ────────────────────────────────────────────────────────────────
  appliesToMedication: {
    '@id': 'rx:appliesToMedication',
    '@type': '@id',
  },
  clinicalCondition: 'rx:clinicalCondition',
  comparisonOperator: 'rx:comparisonOperator',
  threshold: {
    '@id': 'rx:threshold',
    '@type': 'xsd:decimal',
  },
  thresholdUnit: 'rx:thresholdUnit',
  conditionalThreshold: 'rx:conditionalThreshold',
  deltaMax: {
    '@id': 'rx:deltaMax',
    '@type': 'xsd:integer',
  },

  // ── Numeric alignment bridge ──────────────────────────────────────────────
  bridgeMetric: 'rx:bridgeMetric',
  fromUnit: 'rx:fromUnit',
  toUnit: 'rx:toUnit',
  conversionFactor: {
    '@id': 'rx:conversionFactor',
    '@type': 'xsd:decimal',
  },

  // ── Terminology alignment bridge (SNOMED-CT / local vocab → governed concept) ─
  alignsSystem: 'rx:alignsSystem',
  alignsCode: 'rx:alignsCode',
  alignsTerm: 'rx:alignsTerm',
  alignsTo: {
    '@id': 'rx:alignsTo',
    '@type': '@id',
  },

  // ── Shared metadata ───────────────────────────────────────────────────────
  name: 'rx:name',
  publishedAt: {
    '@id': 'prov:generatedAtTime',
    '@type': 'xsd:dateTime',
  },
} as const;

import { describe, it, expect } from '@jest/globals';
import { canonizeJsonLd } from '@/providers/dkg/rdf-quads';
import { SourceRegistrationService } from './source-registration.service';
import { DATA_SOURCE_REGISTRATION_SET, SOURCE_REGISTRATION_DOCUMENTS } from './source-registration.challenges';

describe('DataSourceRegistrationSet documents', () => {
  it.each(SOURCE_REGISTRATION_DOCUMENTS.map((d) => [d['@id'], d] as [string, object]))(
    '%s canonizes in safe mode (every term is defined by the context)',
    async (_id, document) => {
      expect(await canonizeJsonLd(document)).not.toHaveLength(0);
    },
  );

  it('is the set the registration service evaluates, with both challenges mandatory', () => {
    expect(DATA_SOURCE_REGISTRATION_SET.code).toBe(SourceRegistrationService.CHALLENGE_SET);
    expect(DATA_SOURCE_REGISTRATION_SET.mandatoryChallenges).toEqual([
      'urn:challenge-definition:C-SRC-1',
      'urn:challenge-definition:C-SRC-2',
    ]);
  });
});

import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { DkgService } from '@/providers/dkg/dkg.service';
import { SOURCE_REGISTRATION_DOCUMENTS } from './source-registration.challenges';

// Publishes the DataSourceRegistrationSet (C-SRC-1, C-SRC-2) to the DKG once at startup, as
// ConsentAccessSeedService does for the ConsentAccessSet.
@Injectable()
export class SourceRegistrationSeedService implements OnModuleInit {
  private readonly logger = new Logger(SourceRegistrationSeedService.name);

  constructor(private readonly dkgService: DkgService) {}

  async onModuleInit() {
    // Idempotent: skip if the challenge set is already anchored in DKG
    if (await this.alreadyPublished()) {
      this.logger.log('DataSourceRegistrationSet already in DKG — skipping source-registration seed');
      return;
    }

    for (const asset of SOURCE_REGISTRATION_DOCUMENTS) {
      try {
        const response = await this.dkgService.createAsset(asset as any);
        this.logger.log(`Published ${asset['@id']} → UAL=${response.UAL}`);
      } catch (e: any) {
        this.logger.warn(`Failed to publish ${asset['@id']}: ${e.message}`);
      }
    }
  }

  private async alreadyPublished(): Promise<boolean> {
    try {
      const sparql = `
        PREFIX mfssia: <https://mfssia.org/ontology#>
        SELECT ?s WHERE {
          ?s a mfssia:ChallengeSet ;
             mfssia:code "DataSourceRegistrationSet" ;
             mfssia:version "1.0" .
        }
      `;
      const result = (await this.dkgService.findAssets(sparql)) as any;
      const rows = result?.data ?? result ?? [];
      return Array.isArray(rows) && rows.length > 0;
    } catch (e: any) {
      this.logger.warn(`DKG check failed, will attempt publish: ${e.message}`);
      return false;
    }
  }
}

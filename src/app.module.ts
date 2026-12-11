import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { InfrastructureModule } from './modules/infrastructure/infrastructure.module';
import { ChallengeSetModule } from './modules/challenge-set/challenge-set.module';
import { ChallengeDefinitionModule } from './modules/challenge-definitions/challenge-definitions.module';
import { IdentityModule } from './modules/mfssia-identity/mfssia-identity.module';
import { ChallengeInstanceModule } from './modules/challenge-instance/challenge-instance.module';
import { ChallengeEvidenceModule } from './modules/challenge-evidence/challenge-evidence.module';
import { AttestationModule } from './modules/mfssia-attestation/mfssia-attestation.module';
import databaseConfig from './config/database/database.config';
import appConfig from './config/app/app.config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OracleVerificationModule } from './providers/oracle/oracle-verification.module';
import blockchainConfig from './config/blockchain/blockchain.config';
import challengesConfig from './config/challenges/challenges.config';
import { OracleBaseModule } from './shared/realtime/base.module';
import { RdfModule } from './modules/rdf/rdf.module';
import { RxGovernanceModule } from './modules/rx-governance/rx-governance.module';
import { PhysicianRegistryModule } from './modules/physician-registry/physician-registry.module';
import { ConsentAccessModule } from './modules/consent-access/consent-access.module';
import { PhysicianAccessModule } from './modules/physician-access/physician-access.module';
import { ConsentModule } from './modules/consent/consent.module';
import { PatientRecordModule } from './modules/patient-record/patient-record.module';
import { LabRecordModule } from './modules/lab-record/lab-record.module';
import { ContraindicationModule } from './modules/contraindication/contraindication.module';
import { GovernanceSyncModule } from '@/modules/governance-sync/governance-sync.module';
import { EvidenceStatusModule } from '@/modules/evidence-status/evidence-status.module';
import { SourceRegistrationModule } from '@/modules/source-registration/source-registration.module';

// Oracle modules require all BLOCKCHAIN_* env vars — skip them when not configured
const blockchainEnabled = !!process.env.BLOCKCHAIN_RPC_URL;

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: false,
      load: [appConfig, databaseConfig, blockchainConfig, challengesConfig],
      envFilePath: ['.env'],
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: databaseConfig,
    }),
    InfrastructureModule,
    ChallengeDefinitionModule,
    ChallengeSetModule,
    IdentityModule,
    ChallengeInstanceModule,
    ChallengeEvidenceModule,
    AttestationModule,
    ...(blockchainEnabled ? [OracleVerificationModule, OracleBaseModule] : []),
    RdfModule,
    RxGovernanceModule,
    PhysicianRegistryModule,
    ConsentAccessModule,
    PhysicianAccessModule,
    ConsentModule,
    PatientRecordModule,
    LabRecordModule,
    ContraindicationModule,
    GovernanceSyncModule,
    EvidenceStatusModule,
    SourceRegistrationModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

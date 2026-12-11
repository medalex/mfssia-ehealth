import { Module } from '@nestjs/common';
import { DkgModule } from '@/providers/dkg/dkg.module';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { SourceRegistrationService } from './source-registration.service';
import { SourceRegistrationController } from './source-registration.controller';
import { SourceRegistrationSeedService } from './source-registration.seed.service';

@Module({
  imports: [DkgModule, AuditLogModule],
  providers: [SourceRegistrationService, SourceRegistrationSeedService],
  controllers: [SourceRegistrationController],
  exports: [SourceRegistrationService],
})
export class SourceRegistrationModule {}

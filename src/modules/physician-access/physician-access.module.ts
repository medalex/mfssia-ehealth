import { Module } from '@nestjs/common';
import { PhysicianAccessService } from './physician-access.service';
import { PhysicianAccessController } from './physician-access.controller';
import { TokenIntrospectionController } from './token-introspection.controller';
import { DkgModule } from '@/providers/dkg/dkg.module';
import { PhysicianRegistryModule } from '../physician-registry/physician-registry.module';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { AccessTokenModule } from '../access-token/access-token.module';
import { SourceRegistrationModule } from '../source-registration/source-registration.module';

@Module({
  imports: [DkgModule, PhysicianRegistryModule, AuditLogModule, AccessTokenModule, SourceRegistrationModule],
  providers: [PhysicianAccessService],
  controllers: [PhysicianAccessController, TokenIntrospectionController],
  exports: [PhysicianAccessService],
})
export class PhysicianAccessModule {}

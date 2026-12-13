import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsNotEmpty, Matches } from 'class-validator';
import { PATIENT_DID_PATTERN } from '@/shared/utils/patient-did';

export class PublishConsentDto {
  @ApiProperty({ example: '00000000-0000-0000-0004-000000000001' })
  @IsString()
  @IsNotEmpty()
  consentId: string;

  @ApiProperty({ example: 'did:mfssia:patient:00000000-0000-0000-0000-000000000001' })
  @IsString()
  @Matches(PATIENT_DID_PATTERN, { message: 'patientId must be a DID did:mfssia:patient:<patient id>' })
  patientId: string;

  @ApiProperty({ example: 'hospital-1' })
  @IsString()
  @IsNotEmpty()
  organizationId: string;

  @ApiProperty({ example: 'lab-a' })
  @IsString()
  @IsNotEmpty()
  custodianId: string;

  @ApiProperty({ example: '2026-06-25T19:35:00.000Z' })
  @IsString()
  @IsNotEmpty()
  grantedAt: string;

  @ApiProperty({ example: '2126-06-25T19:35:00.000Z' })
  @IsString()
  @IsNotEmpty()
  validUntil: string;
}

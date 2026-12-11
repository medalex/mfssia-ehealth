import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  Min,
} from 'class-validator';
import { ComparisonOperator } from '@/common/enums/comparison-operator.enum';

export class CreateClinicalPolicyDto {
  @ApiProperty({ example: 'pol:metformin-egfr' })
  @IsString()
  @Matches(/^pol:[a-z0-9-]+$/)
  code: string;

  @ApiProperty({ example: 'Metformin requires eGFR ≥ 30' })
  @IsString()
  name: string;

  // Identifies the medication; becomes urn:rx:medication:<medicationCode> on DKG
  @ApiProperty({ example: 'metformin' })
  @IsString()
  medicationCode: string;

  // Pol(m, t, op, θ) — t
  @ApiProperty({ example: 'eGFR', description: 'Clinical attribute name' })
  @IsString()
  clinicalCondition: string;

  // Pol(m, t, op, θ) — op
  @ApiProperty({ enum: ComparisonOperator, example: ComparisonOperator.GTE })
  @IsEnum(ComparisonOperator)
  comparisonOperator: ComparisonOperator;

  // Pol(m, t, op, θ) — θ
  @ApiProperty({ example: 30 })
  @IsNumber()
  threshold: number;

  // Unit in which θ is stated; a value is compared with θ only in this unit or after a
  // governance-approved numeric bridge. Not part of the governance vector.
  @ApiPropertyOptional({ example: 'mL/min/1.73m2' })
  @IsString()
  @IsOptional()
  thresholdUnit?: string;

  // Optional conditional threshold expression θ(p)
  @ApiPropertyOptional({ example: 'age >= 11 ? 2000 : 500' })
  @IsString()
  @IsOptional()
  conditionalThreshold?: string;

  // Δmax in seconds for Fresh(r, M, t_req). Floor kept low (30s) so a short validity
  // window can be published to demonstrate the pharmacy proof-expiry check.
  @ApiProperty({ example: 7776000, description: 'Freshness bound in seconds (e.g. 7776000 = 90 days; min 30)' })
  @IsInt()
  @IsPositive()
  @Min(30)
  deltaMax: number;
}

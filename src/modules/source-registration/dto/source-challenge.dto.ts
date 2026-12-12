import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsObject, IsString, MaxLength } from 'class-validator';

// C-SRC-1: the DID of the source system, its name and its public verification key.
export class SourceChallengeDto {
  @ApiProperty({ example: 'did:mfssia:source:lab-a' })
  @IsString()
  @IsNotEmpty()
  did: string;

  @ApiProperty({ description: 'The name the source is known and mentioned by', example: 'Lab A' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @ApiProperty({
    description: 'Public key as a JSON Web Key (RFC 7517): EC, P-256, ES256; no private parameters',
    example: {
      kty: 'EC',
      crv: 'P-256',
      x: 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU',
      y: 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0',
      alg: 'ES256',
    },
  })
  @IsObject()
  jwk: Record<string, unknown>;
}

import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

// C-SRC-2: the signature of the nonce of an open registration challenge.
export class SourceResponseDto {
  @ApiProperty({ example: '6f1c2a0e-8d6b-4a51-9f37-2b1f0c9e4d21' })
  @IsString()
  @IsNotEmpty()
  challengeId: string;

  @ApiProperty({
    description: 'ES256 signature of the UTF-8 bytes of the nonce: the 64-byte r||s as base64url (as in JWS)',
    example: '<base64url of r||s, 86 characters>',
  })
  @IsString()
  @IsNotEmpty()
  signature: string;
}

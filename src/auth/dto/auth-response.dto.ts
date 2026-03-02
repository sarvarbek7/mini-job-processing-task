import { ApiProperty } from '@nestjs/swagger';

export class AuthResponseDto {
  @ApiProperty({ example: 'eyJhbGciOiJIUzI1NiIs...', description: 'JWT access token' })
  accessToken: string;

  @ApiProperty({ example: 1800, description: 'Token expiration time in seconds' })
  expiresInSeconds: number;
}

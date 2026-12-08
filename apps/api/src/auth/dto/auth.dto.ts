// Request bodies of /auth endpoints. The classes implement the contract
// interfaces (so they cannot drift from what frontends send) and add
// class-validator rules that the global ValidationPipe enforces.
import type { Credentials, RefreshRequest } from '@minicloud/contracts';
import { IsEmail, IsJWT, IsString, MaxLength, MinLength } from 'class-validator';

export class CredentialsDto implements Credentials {
  /** @example customer@minicloud.local */
  @IsEmail()
  @MaxLength(255)
  email: string;

  /** @example password123 */
  @IsString()
  @MinLength(8)
  @MaxLength(72) // bcrypt ignores everything after 72 bytes
  password: string;
}

export class RefreshDto implements RefreshRequest {
  @IsJWT()
  refreshToken: string;
}

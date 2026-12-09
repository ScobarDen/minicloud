// Тела запросов эндпоинтов /auth. Классы реализуют интерфейсы контракта (и
// поэтому не могут разойтись с тем, что шлют фронтенды) и добавляют правила
// class-validator, которые применяет глобальный ValidationPipe.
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
  @MaxLength(72) // bcrypt игнорирует всё после 72 байт
  password: string;
}

export class RefreshDto implements RefreshRequest {
  @IsJWT()
  refreshToken: string;
}

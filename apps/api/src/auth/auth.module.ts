// Фичемодуль аутентификации. JwtModule намеренно зарегистрирован без общего
// секрета: access- и refresh-токены используют разные секреты, которые
// передаются при каждом вызове в AuthService и JwtAuthGuard. Модуль глобальный,
// чтобы APP_GUARD мог внедрить JwtService.
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  imports: [UsersModule, JwtModule.register({ global: true })],
  controllers: [AuthController],
  providers: [AuthService],
})
export class AuthModule {}

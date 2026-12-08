// Auth feature module. JwtModule is registered without a global secret on
// purpose: access and refresh tokens use different secrets, passed per call
// in AuthService and JwtAuthGuard. It is global so the APP_GUARD can inject JwtService.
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

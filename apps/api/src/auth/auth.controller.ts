// /api/v1/auth: the only public write endpoints. Used by site (register),
// panel and support (login, refresh).
import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthTokens, LoginResponse, User } from '@minicloud/contracts';
import { Public } from '../common/auth/auth.decorators';
import { AuthService } from './auth.service';
import { CredentialsDto, RefreshDto } from './dto/auth.dto';

@ApiTags('auth')
@Public()
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  register(@Body() body: CredentialsDto): Promise<User> {
    return this.auth.register(body.email, body.password);
  }

  // Login creates no resource, so 200 instead of Nest's default 201 for POST.
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() body: CredentialsDto): Promise<LoginResponse> {
    return this.auth.login(body.email, body.password);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Body() body: RefreshDto): Promise<AuthTokens> {
    return this.auth.refresh(body.refreshToken);
  }
}

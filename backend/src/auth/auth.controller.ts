import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';
import { AuthCredentialsDto } from './dto/auth-credentials.dto.js';
import type { AuthenticatedRequest } from './auth.types.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { TurnstileService } from '../security/turnstile.service.js';

const SESSION_COOKIE = 'autoserv_session';
const SESSION_MAX_AGE = 8 * 60 * 60 * 1000;

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService,
    private readonly turnstile: TurnstileService,
  ) {}

  @Post('register')
  async register(
    @Body() credentials: AuthCredentialsDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.turnstile.verify(credentials.turnstileToken);
    const session = await this.authService.register(
      credentials.email,
      credentials.password,
    );
    this.setSessionCookie(response, session.token);
    return session.user;
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() credentials: AuthCredentialsDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.turnstile.verify(credentials.turnstileToken);
    const session = await this.authService.login(
      credentials.email,
      credentials.password,
    );
    this.setSessionCookie(response, session.token);
    return session.user;
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(@Res({ passthrough: true }) response: Response): void {
    response.clearCookie(SESSION_COOKIE, this.cookieOptions(false));
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  getProfile(@Req() request: AuthenticatedRequest) {
    return this.authService.getProfile(request.authUser.sub);
  }

  private setSessionCookie(response: Response, token: string): void {
    response.cookie(SESSION_COOKIE, token, this.cookieOptions());
  }

  private cookieOptions(includeMaxAge = true): CookieOptions {
    const isProduction = this.config.get('NODE_ENV') === 'production';

    return {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      ...(includeMaxAge ? { maxAge: SESSION_MAX_AGE } : {}),
      path: '/',
    };
  }
}

import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LoginLimiterService } from './login-limiter.service';
import { OAuthVerifierService } from './oauth-verifier.service';
import { TokenService } from './token.service';
import { TotpService } from './totp.service';

@Module({
  controllers: [AuthController],
  providers: [AuthService, TokenService, LoginLimiterService, OAuthVerifierService, TotpService],
  exports: [TokenService, AuthService, LoginLimiterService],
})
export class AuthModule {}

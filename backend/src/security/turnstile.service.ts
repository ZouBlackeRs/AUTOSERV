import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface TurnstileResult {
  success: boolean;
  hostname?: string;
}

@Injectable()
export class TurnstileService {
  constructor(private readonly config: ConfigService) {}

  async verify(token?: string): Promise<void> {
    const secret = this.config.get<string>('TURNSTILE_SECRET_KEY');
    if (!secret) {
      if (this.config.get<string>('NODE_ENV') !== 'production') return;
      throw new ServiceUnavailableException(
        'La protección antiabuso no está configurada en el servidor.',
      );
    }

    if (!token || token.length > 2048) {
      throw new BadRequestException(
        'Completa la verificación de seguridad e inténtalo de nuevo.',
      );
    }

    let response: Response;
    try {
      response = await fetch(
        'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ secret, response: token }),
          signal: AbortSignal.timeout(5000),
        },
      );
    } catch (error) {
      throw new ServiceUnavailableException(
        'No se pudo validar la protección antiabuso. Inténtalo de nuevo.',
        { cause: error },
      );
    }

    let result: TurnstileResult;
    try {
      result = (await response.json()) as TurnstileResult;
    } catch (error) {
      throw new ServiceUnavailableException(
        'Cloudflare devolvió una respuesta inválida.',
        { cause: error },
      );
    }

    if (!response.ok) {
      throw new ServiceUnavailableException(
        'Cloudflare no está disponible para validar la solicitud.',
      );
    }
    if (result.success !== true) {
      throw new BadRequestException(
        'La verificación de seguridad expiró o no fue válida. Inténtalo de nuevo.',
      );
    }

    const frontendOrigin = this.config.get<string>('FRONTEND_ORIGIN');
    if (frontendOrigin) {
      let expectedHostname: string;
      try {
        expectedHostname = new URL(frontendOrigin).hostname;
      } catch (error) {
        throw new ServiceUnavailableException(
          'FRONTEND_ORIGIN no es válido para verificar la protección antiabuso.',
          { cause: error },
        );
      }
      if (result.hostname !== expectedHostname) {
        throw new BadRequestException(
          'La verificación de seguridad no corresponde a este sitio.',
        );
      }
    }
  }
}

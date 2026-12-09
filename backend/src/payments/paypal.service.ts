import {
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface PayPalAccessToken {
  access_token?: unknown;
  expires_in?: unknown;
}

interface PayPalOrder {
  id?: unknown;
  status?: unknown;
  purchase_units?: unknown;
}

interface PayPalCapture {
  id?: unknown;
  status?: unknown;
  amount?: {
    value?: unknown;
    currency_code?: unknown;
  };
}

interface PayPalCaptureResponse {
  status?: unknown;
  purchase_units?: Array<{
    payments?: {
      captures?: PayPalCapture[];
    };
  }>;
}

@Injectable()
export class PayPalService {
  private readonly baseUrl = 'https://api-m.sandbox.paypal.com';
  private cachedToken: string | null = null;
  private tokenExpiresAt = 0;

  constructor(private readonly config: ConfigService) {}

  isSandbox(): boolean {
    return this.baseUrl.includes('.sandbox.');
  }

  publicClientId(): string | null {
    return this.config.get<string>('PAYPAL_CLIENT_ID') ?? null;
  }

  async createOrder(input: {
    paymentId: string;
    appointmentId: string;
    amount: string;
  }): Promise<string> {
    const result = await this.request<PayPalOrder>(
      '/v2/checkout/orders',
      'POST',
      {
        intent: 'CAPTURE',
        purchase_units: [
          {
            reference_id: input.appointmentId,
            custom_id: input.paymentId,
            amount: { currency_code: 'MXN', value: input.amount },
          },
        ],
      },
      input.paymentId,
    );
    if (typeof result.id !== 'string' || result.status !== 'CREATED') {
      throw new ServiceUnavailableException(
        'PayPal no devolvió una orden de pago válida.',
      );
    }
    return result.id;
  }

  async captureOrder(
    orderId: string,
    captureRequestId: string,
  ): Promise<{ captureId: string; amount: string; currency: string }> {
    const result = await this.request<PayPalCaptureResponse>(
      `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`,
      'POST',
      {},
      captureRequestId,
    );
    const capture = result.purchase_units?.[0]?.payments?.captures?.[0];
    if (
      result.status !== 'COMPLETED' ||
      capture?.status !== 'COMPLETED' ||
      typeof capture.id !== 'string' ||
      typeof capture.amount?.value !== 'string' ||
      typeof capture.amount.currency_code !== 'string'
    ) {
      throw new ServiceUnavailableException(
        'PayPal aún no confirmó el pago. Vuelve a intentarlo en un momento.',
      );
    }
    return {
      captureId: capture.id,
      amount: capture.amount.value,
      currency: capture.amount.currency_code,
    };
  }

  async refundCapture(
    captureId: string,
    requestId: string,
    amount: string,
  ): Promise<'COMPLETED' | 'PENDING'> {
    const result = await this.request<{ status?: unknown }>(
      `/v2/payments/captures/${encodeURIComponent(captureId)}/refund`,
      'POST',
      { amount: { currency_code: 'MXN', value: amount } },
      requestId,
    );
    if (result.status !== 'COMPLETED' && result.status !== 'PENDING') {
      throw new ServiceUnavailableException(
        'PayPal no confirmó el reembolso. El pago quedó pendiente de revisión.',
      );
    }
    return result.status;
  }

  private async request<T>(
    path: string,
    method: 'GET' | 'POST',
    body?: unknown,
    requestId?: string,
  ): Promise<T> {
    const token = await this.accessToken();
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          ...(requestId ? { 'PayPal-Request-Id': requestId } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new ServiceUnavailableException(
        'No se pudo conectar con PayPal Sandbox.',
        { cause: error },
      );
    }

    let result: unknown;
    try {
      result = await response.json();
    } catch (error) {
      throw new ServiceUnavailableException(
        'PayPal devolvió una respuesta inválida.',
        { cause: error },
      );
    }

    if (!response.ok) {
      throw new ServiceUnavailableException(
        `PayPal Sandbox respondió con un error (${response.status}).`,
      );
    }
    if (typeof result !== 'object' || result === null) {
      throw new ServiceUnavailableException(
        'PayPal devolvió una respuesta inválida.',
      );
    }
    return result as T;
  }

  private async accessToken(): Promise<string> {
    if (this.cachedToken && Date.now() < this.tokenExpiresAt) {
      return this.cachedToken;
    }

    const clientId = this.config.get<string>('PAYPAL_CLIENT_ID');
    const clientSecret = this.config.get<string>('PAYPAL_CLIENT_SECRET');
    if (!clientId || !clientSecret) {
      throw new ServiceUnavailableException(
        'PayPal Sandbox todavía no está configurado en el servidor.',
      );
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}/v1/oauth2/token`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ grant_type: 'client_credentials' }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new ServiceUnavailableException(
        'No se pudo autenticar con PayPal Sandbox.',
        { cause: error },
      );
    }

    let result: PayPalAccessToken;
    try {
      result = (await response.json()) as PayPalAccessToken;
    } catch (error) {
      throw new ServiceUnavailableException(
        'PayPal no devolvió un token válido.',
        { cause: error },
      );
    }
    if (
      !response.ok ||
      typeof result.access_token !== 'string' ||
      typeof result.expires_in !== 'number'
    ) {
      throw new ServiceUnavailableException(
        'No se pudo autenticar con PayPal Sandbox; revisa sus credenciales.',
      );
    }

    this.cachedToken = result.access_token;
    this.tokenExpiresAt = Date.now() + Math.max(0, result.expires_in - 60) * 1000;
    return this.cachedToken;
  }
}

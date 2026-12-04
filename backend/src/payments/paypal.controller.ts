import { Controller, Get } from '@nestjs/common';
import { PayPalService } from './paypal.service.js';

@Controller('payments/paypal')
export class PayPalController {
  constructor(private readonly paypal: PayPalService) {}

  @Get('config')
  getPublicConfig() {
    return {
      clientId: this.paypal.publicClientId(),
      currency: 'MXN',
      environment: 'sandbox',
    };
  }
}

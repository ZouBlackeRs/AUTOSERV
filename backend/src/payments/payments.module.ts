import { Module } from '@nestjs/common';
import { PayPalController } from './paypal.controller.js';
import { PayPalService } from './paypal.service.js';

@Module({
  controllers: [PayPalController],
  providers: [PayPalService],
  exports: [PayPalService],
})
export class PaymentsModule {}

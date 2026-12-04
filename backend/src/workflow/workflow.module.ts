import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { WorkflowController } from './workflow.controller.js';
import { WorkflowService } from './workflow.service.js';
import { SecurityModule } from '../security/security.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AppointmentsController } from './appointments.controller.js';
import { AppointmentsService } from './appointments.service.js';

@Module({
  imports: [AuthModule, SecurityModule, PaymentsModule, NotificationsModule],
  controllers: [WorkflowController, AppointmentsController],
  providers: [WorkflowService, AppointmentsService, JwtAuthGuard, RolesGuard],
})
export class WorkflowModule {}

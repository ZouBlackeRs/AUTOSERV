import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { AuthenticatedRequest } from '../auth/auth.types.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { TurnstileService } from '../security/turnstile.service.js';
import { AppointmentAvailabilityDto } from './dto/appointment-availability.dto.js';
import { CreateAppointmentDto } from './dto/create-appointment.dto.js';
import { AppointmentsService } from './appointments.service.js';

@Controller('appointments')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CLIENT)
export class AppointmentsController {
  constructor(
    private readonly appointments: AppointmentsService,
    private readonly turnstile: TurnstileService,
  ) {}

  @Get('mine')
  listMine(@Req() request: AuthenticatedRequest) {
    return this.appointments.listMine(request.authUser.sub);
  }

  @Get('availability')
  getAvailability(
    @Req() request: AuthenticatedRequest,
    @Query() query: AppointmentAvailabilityDto,
  ) {
    return this.appointments.getAvailability(request.authUser.sub, query);
  }

  @Post()
  async create(
    @Req() request: AuthenticatedRequest,
    @Body() data: CreateAppointmentDto,
  ) {
    await this.turnstile.verify(data.turnstileToken);
    return this.appointments.create(request.authUser.sub, data);
  }

  @Post(':id/capture')
  capture(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.appointments.capturePayment(request.authUser.sub, id);
  }

  @Post(':id/cancel')
  cancel(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.appointments.cancel(request.authUser.sub, id);
  }
}

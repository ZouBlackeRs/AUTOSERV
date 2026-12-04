import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { AuthenticatedRequest } from '../auth/auth.types.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { Roles } from '../auth/roles.decorator.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { CreateQuoteDto } from './dto/create-quote.dto.js';
import { CreateServiceDto, UpdateServiceDto } from './dto/create-service.dto.js';
import { CreateVehicleDto } from './dto/create-vehicle.dto.js';
import { DecideQuoteDto } from './dto/decide-quote.dto.js';
import { OfferQuoteDto } from './dto/offer-quote.dto.js';
import { WorkflowService } from './workflow.service.js';
import { TurnstileService } from '../security/turnstile.service.js';

@Controller()
export class WorkflowController {
  constructor(
    private readonly workflow: WorkflowService,
    private readonly turnstile: TurnstileService,
  ) {}

  @Get('services')
  listActiveServices() {
    return this.workflow.listActiveServices();
  }

  @Get('services/manage')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  listAllServices() {
    return this.workflow.listAllServices();
  }

  @Post('services/manage')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  createService(@Body() data: CreateServiceDto) {
    return this.workflow.createService(data);
  }

  @Patch('services/manage/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  updateService(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() data: UpdateServiceDto,
  ) {
    return this.workflow.updateService(id, data);
  }

  @Get('vehicles')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CLIENT)
  listVehicles(@Req() request: AuthenticatedRequest) {
    return this.workflow.listVehicles(request.authUser.sub);
  }

  @Post('vehicles')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CLIENT)
  createVehicle(
    @Req() request: AuthenticatedRequest,
    @Body() data: CreateVehicleDto,
  ) {
    return this.workflow.createVehicle(request.authUser.sub, data);
  }

  @Get('quotes/mine')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CLIENT)
  listMyQuotes(@Req() request: AuthenticatedRequest) {
    return this.workflow.listMyQuotes(request.authUser.sub);
  }

  @Post('quotes')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CLIENT)
  async createQuote(
    @Req() request: AuthenticatedRequest,
    @Body() data: CreateQuoteDto,
  ) {
    await this.turnstile.verify(data.turnstileToken);
    return this.workflow.createQuote(request.authUser.sub, data);
  }

  @Get('quotes/manage')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  listQuotesForAdmin() {
    return this.workflow.listQuotesForAdmin();
  }

  @Patch('quotes/:id/offer')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  offerQuote(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() data: OfferQuoteDto,
  ) {
    return this.workflow.offerQuote(id, request.authUser.sub, data);
  }

  @Patch('quotes/:id/decision')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.CLIENT)
  decideQuote(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Body() data: DecideQuoteDto,
  ) {
    return this.workflow.decideQuote(id, request.authUser.sub, data.decision);
  }
}

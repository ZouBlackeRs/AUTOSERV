import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { Prisma, QuoteStatus } from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { CreateQuoteDto } from './dto/create-quote.dto.js';
import { CreateServiceDto, UpdateServiceDto } from './dto/create-service.dto.js';
import { CreateVehicleDto } from './dto/create-vehicle.dto.js';
import { OfferQuoteDto } from './dto/offer-quote.dto.js';

@Injectable()
export class WorkflowService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkflowService.name);
  private autoQuoteTimer: NodeJS.Timeout | undefined;
  private isProcessingAutoQuotes = false;
  private readonly autoQuoteDelayMs = 30_000;
  private readonly autoQuotePollMs = 5_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.autoQuoteTimer = setInterval(() => {
      void this.processPendingQuotes().catch((error: unknown) => {
        this.logger.error(
          'Falló el procesamiento automático de cotizaciones pendientes.',
          error instanceof Error ? error.stack : String(error),
        );
      });
    }, this.autoQuotePollMs);
    this.autoQuoteTimer.unref();
    void this.processPendingQuotes().catch((error: unknown) => {
      this.logger.error(
        'Falló el procesamiento inicial de cotizaciones pendientes.',
        error instanceof Error ? error.stack : String(error),
      );
    });
  }

  onModuleDestroy(): void {
    if (this.autoQuoteTimer) clearInterval(this.autoQuoteTimer);
  }

  async processPendingQuotes(): Promise<number> {
    if (this.isProcessingAutoQuotes) return 0;
    this.isProcessingAutoQuotes = true;

    try {
      const eligibleBefore = new Date(Date.now() - this.autoQuoteDelayMs);
      const pendingQuotes = await this.prisma.quoteRequest.findMany({
        where: {
          status: QuoteStatus.PENDING,
          createdAt: { lte: eligibleBefore },
        },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
        take: 50,
      });

      let quotedCount = 0;
      for (const { id } of pendingQuotes) {
        const wasQuoted = await this.prisma.$transaction(async (tx) => {
          const quote = await tx.quoteRequest.findFirst({
            where: {
              id,
              status: QuoteStatus.PENDING,
              createdAt: { lte: eligibleBefore },
            },
            include: {
              client: { select: { email: true } },
              vehicle: { select: { make: true, model: true } },
              services: { select: { basePriceAtRequest: true } },
            },
          });
          if (!quote || quote.services.length === 0) return false;

          const quotedPrice = quote.services.reduce(
            (total, service) =>
              total.add(service.basePriceAtRequest),
            new Prisma.Decimal(0),
          );
          if (quotedPrice.lessThanOrEqualTo(0)) return false;

          const updated = await tx.quoteRequest.updateMany({
            where: {
              id,
              status: QuoteStatus.PENDING,
              createdAt: { lte: eligibleBefore },
            },
            data: {
              status: QuoteStatus.QUOTED,
              quotedPrice,
              adminNotes:
                'Cotización automática calculada con la suma de los precios de referencia de los servicios seleccionados. El apartado del 20 % solo se solicita al reservar una cita después de aceptar esta cotización.',
            },
          });
          if (updated.count !== 1) return false;

          await this.notifications.enqueue(tx, {
            eventKey: `quote:offered:${quote.id}`,
            recipient: quote.client.email,
            subject: 'Tu cotización automática de AutoServ está lista',
            textBody: [
              `Tu cotización para ${quote.vehicle.make} ${quote.vehicle.model} se generó automáticamente.`,
              `Importe de referencia: $${quotedPrice.toFixed(2)} MXN.`,
              'El importe se calculó sumando los precios de referencia guardados cuando solicitaste los servicios.',
              'Revisa la cotización y acéptala o recházala desde tu cuenta. Si la aceptas y reservas una cita, se solicitará un apartado del 20 % mediante PayPal Sandbox.',
            ].join('\n'),
          });
          return true;
        });

        if (wasQuoted) quotedCount += 1;
      }

      return quotedCount;
    } finally {
      this.isProcessingAutoQuotes = false;
    }
  }

  listActiveServices() {
    return this.prisma.service.findMany({
      where: { active: true },
      orderBy: { name: 'asc' },
    });
  }

  listAllServices() {
    return this.prisma.service.findMany({ orderBy: { name: 'asc' } });
  }

  async createService(data: CreateServiceDto) {
    const name = data.name.trim();
    const description = data.description.trim();
    if (!name || !description) {
      throw new BadRequestException(
        'El nombre y la descripción del servicio son obligatorios.',
      );
    }

    try {
      return await this.prisma.service.create({
        data: {
          name,
          description,
          basePrice: data.basePrice,
          durationMinutes: data.durationMinutes,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Ya existe un servicio con ese nombre.');
      }
      throw error;
    }
  }

  async updateService(id: string, data: UpdateServiceDto) {
    const name = data.name?.trim();
    const description = data.description?.trim();
    if (name === '' || description === '') {
      throw new BadRequestException(
        'El nombre y la descripción no pueden quedar vacíos.',
      );
    }

    try {
      return await this.prisma.service.update({
        where: { id },
        data: {
          name,
          description,
          basePrice: data.basePrice,
          durationMinutes: data.durationMinutes,
          active: data.active,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('No se encontró el servicio.');
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Ya existe un servicio con ese nombre.');
      }
      throw error;
    }
  }

  listVehicles(clientId: string) {
    return this.prisma.vehicle.findMany({
      where: { clientId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createVehicle(clientId: string, data: CreateVehicleDto) {
    const make = data.make.trim();
    const model = data.model.trim();
    if (!make || !model) {
      throw new BadRequestException(
        'La marca y el modelo del vehículo son obligatorios.',
      );
    }

    try {
      return await this.prisma.vehicle.create({
        data: {
          make,
          model,
          year: data.year,
          licensePlate: data.licensePlate?.trim().toUpperCase() || null,
          client: { connect: { id: clientId } },
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Ya existe un vehículo registrado con esa placa.',
        );
      }
      throw error;
    }
  }

  listMyQuotes(clientId: string) {
    return this.prisma.quoteRequest.findMany({
      where: { clientId },
      include: {
        vehicle: true,
        services: { include: { service: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createQuote(clientId: string, data: CreateQuoteDto) {
    const description = data.description.trim();
    if (!description) {
      throw new BadRequestException('Describe el servicio que necesitas.');
    }

    const vehicle = await this.prisma.vehicle.findFirst({
      where: { id: data.vehicleId, clientId },
      select: {
        id: true,
        make: true,
        model: true,
        client: { select: { email: true } },
      },
    });
    if (!vehicle) {
      throw new NotFoundException(
        'El vehículo no existe o no pertenece a tu cuenta.',
      );
    }

    const services = await this.prisma.service.findMany({
      where: { id: { in: data.serviceIds }, active: true },
      select: { id: true, basePrice: true, durationMinutes: true },
    });
    if (services.length !== data.serviceIds.length) {
      throw new BadRequestException(
        'Uno o más servicios ya no están disponibles.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const quote = await tx.quoteRequest.create({
        data: {
          clientId,
          vehicleId: vehicle.id,
          description,
          services: {
            create: services.map((service) => ({
              basePriceAtRequest: service.basePrice,
              durationMinutesAtRequest: service.durationMinutes,
              service: { connect: { id: service.id } },
            })),
          },
        },
        include: {
          vehicle: true,
          services: { include: { service: true } },
        },
      });
      await this.notifications.enqueue(tx, {
        eventKey: `quote:requested:${quote.id}`,
        recipient: vehicle.client.email,
        subject: 'Recibimos tu solicitud de cotización',
        textBody: [
          `Recibimos tu solicitud para ${vehicle.make} ${vehicle.model}.`,
          'En 30 segundos se generará una cotización automática sumando los precios de referencia de los servicios seleccionados.',
          'No se realiza ningún cobro por solicitar la cotización. El apartado del 20 % solo se solicita si aceptas la cotización y reservas una cita.',
        ].join('\n'),
      });
      return quote;
    });
  }

  listQuotesForAdmin() {
    return this.prisma.quoteRequest.findMany({
      include: {
        client: { select: { id: true, email: true } },
        vehicle: true,
        services: { include: { service: true } },
      },
      orderBy: [{ status: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async offerQuote(id: string, adminId: string, data: OfferQuoteDto) {
    const validUntil = data.validUntil ? new Date(data.validUntil) : null;
    if (validUntil && validUntil <= new Date()) {
      throw new BadRequestException(
        'La vigencia de la cotización debe ser una fecha futura.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.quoteRequest.updateMany({
        where: { id, status: QuoteStatus.PENDING },
        data: {
          status: QuoteStatus.QUOTED,
          quotedPrice: data.quotedPrice,
          adminNotes: data.adminNotes?.trim() || null,
          validUntil,
          quotedById: adminId,
        },
      });

      if (updated.count === 0) {
        const quote = await tx.quoteRequest.findUnique({
          where: { id },
          select: { id: true },
        });
        if (!quote) {
          throw new NotFoundException(
            'No se encontró la solicitud de cotización.',
          );
        }
        throw new ConflictException(
          'Solo se pueden cotizar solicitudes pendientes.',
        );
      }

      const result = await tx.quoteRequest.findUnique({
        where: { id },
        include: {
          client: { select: { id: true, email: true } },
          vehicle: true,
          services: { include: { service: true } },
        },
      });
      if (!result) {
        throw new NotFoundException(
          'No se encontró la solicitud de cotización.',
        );
      }
      await this.notifications.enqueue(tx, {
        eventKey: `quote:offered:${result.id}`,
        recipient: result.client.email,
        subject: 'Tu cotización de AutoServ está lista',
        textBody: [
          `Tu cotización para ${result.vehicle.make} ${result.vehicle.model} ya está lista.`,
          `Importe: $${data.quotedPrice.toFixed(2)} MXN.`,
          validUntil
            ? `Vigente hasta: ${validUntil.toISOString()}.`
            : 'No se indicó una fecha de vencimiento.',
          'Entra a tu cuenta de AutoServ para revisar y responder.',
        ].join('\n'),
      });
      return result;
    });
  }

  async decideQuote(
    id: string,
    clientId: string,
    decision: 'ACCEPTED' | 'DECLINED',
  ) {
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.quoteRequest.updateMany({
        where: {
          id,
          clientId,
          status: QuoteStatus.QUOTED,
          OR: [{ validUntil: null }, { validUntil: { gte: new Date() } }],
        },
        data: { status: decision },
      });

      if (updated.count === 0) {
        const quote = await tx.quoteRequest.findFirst({
          where: { id, clientId },
          select: { id: true },
        });
        if (!quote) {
          throw new NotFoundException(
            'No se encontró la solicitud de cotización.',
          );
        }
        throw new ConflictException(
          'La cotización no está disponible para responder.',
        );
      }

      const result = await tx.quoteRequest.findFirst({
        where: { id, clientId },
        include: {
          client: { select: { email: true } },
          vehicle: true,
          services: { include: { service: true } },
        },
      });
      if (!result) {
        throw new NotFoundException(
          'No se encontró la solicitud de cotización.',
        );
      }
      await this.notifications.enqueue(tx, {
        eventKey: `quote:decision:${result.id}:${decision}`,
        recipient: result.client.email,
        subject: 'Tu respuesta a la cotización fue registrada',
        textBody: [
          `Registramos tu decisión: ${decision === 'ACCEPTED' ? 'aceptada' : 'rechazada'}.`,
          `Vehículo: ${result.vehicle.make} ${result.vehicle.model}.`,
          decision === 'ACCEPTED'
            ? 'Ahora puedes seleccionar horario y pagar el apartado para reservar.'
            : 'Si necesitas otro servicio, puedes solicitar una nueva cotización.',
        ].join('\n'),
      });
      return result;
    });
  }
}

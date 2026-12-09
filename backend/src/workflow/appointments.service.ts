import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AppointmentStatus,
  DepositPaymentStatus,
  Prisma,
  QuoteStatus,
  UserRole,
  WorkOrderStatus,
} from '@prisma/client';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PayPalService } from '../payments/paypal.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { AppointmentAvailabilityDto } from './dto/appointment-availability.dto.js';
import { CreateAppointmentDto } from './dto/create-appointment.dto.js';

const TIME_ZONE = 'America/Mexico_City';
const SLOT_STEP_MINUTES = 30;
const SERVICE_BUFFER_MINUTES = 15;
const REFUND_CUTOFF_MS = 24 * 60 * 60 * 1000;

interface LocalDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

interface StoreHours {
  opensAt: number;
  closesAt: number;
}

interface BookedInterval {
  mechanicId: string | null;
  startsAt: Date;
  endsAt: Date;
}

type AppointmentReader =
  | Prisma.TransactionClient
  | PrismaService;

function parseLocalDate(value: string): { year: number; month: number; day: number } {
  const [year, month, day] = value.split('-').map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    throw new BadRequestException('La fecha solicitada no es válida.');
  }
  return { year, month, day };
}

function zonedParts(date: Date): LocalDateTime {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = new Map(parts.map(({ type, value }) => [type, value]));
  return {
    year: Number(values.get('year')),
    month: Number(values.get('month')),
    day: Number(values.get('day')),
    hour: Number(values.get('hour')),
    minute: Number(values.get('minute')),
    second: Number(values.get('second')),
  };
}

function dateInTimeZone(date: Date): string {
  const { year, month, day } = zonedParts(date);
  return [
    year,
    String(month).padStart(2, '0'),
    String(day).padStart(2, '0'),
  ].join('-');
}

function addLocalDays(date: string, days: number): string {
  const { year, month, day } = parseLocalDate(date);
  const result = new Date(Date.UTC(year, month - 1, day + days));
  return [
    result.getUTCFullYear(),
    String(result.getUTCMonth() + 1).padStart(2, '0'),
    String(result.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

function assertBookingDateRange(date: string): void {
  const requested = parseLocalDate(date);
  const requestedUtc = Date.UTC(
    requested.year,
    requested.month - 1,
    requested.day,
  );
  const today = parseLocalDate(dateInTimeZone(new Date()));
  const todayUtc = Date.UTC(today.year, today.month - 1, today.day);
  if (
    requestedUtc < todayUtc ||
    requestedUtc > todayUtc + 90 * 24 * 60 * 60 * 1000
  ) {
    throw new BadRequestException(
      'Selecciona una fecha entre hoy y los próximos 90 días.',
    );
  }
}

function localDateTimeToUtc(
  date: string,
  minuteOfDay: number,
): Date {
  const { year, month, day } = parseLocalDate(date);
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  const desiredUtc = Date.UTC(year, month - 1, day, hour, minute);
  let timestamp = desiredUtc;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const local = zonedParts(new Date(timestamp));
    const representedAsUtc = Date.UTC(
      local.year,
      local.month - 1,
      local.day,
      local.hour,
      local.minute,
      local.second,
    );
    const difference = representedAsUtc - desiredUtc;
    if (difference === 0) break;
    timestamp -= difference;
  }

  return new Date(timestamp);
}

function hoursForDate(date: string): StoreHours | null {
  const { year, month, day } = parseLocalDate(date);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  if (weekday === 0) return null;
  return weekday === 6
    ? { opensAt: 9 * 60, closesAt: 14 * 60 }
    : { opensAt: 9 * 60, closesAt: 18 * 60 };
}

function isWithinStoreHours(start: Date, end: Date): boolean {
  const localStart = zonedParts(start);
  const localEnd = zonedParts(end);
  const date = [
    localStart.year,
    String(localStart.month).padStart(2, '0'),
    String(localStart.day).padStart(2, '0'),
  ].join('-');
  const hours = hoursForDate(date);
  const startMinute = localStart.hour * 60 + localStart.minute;
  const endMinute = localEnd.hour * 60 + localEnd.minute;
  return (
    hours !== null &&
    startMinute >= hours.opensAt &&
    startMinute < hours.closesAt &&
    endMinute <= hours.closesAt &&
    localStart.year === localEnd.year &&
    localStart.month === localEnd.month &&
    localStart.day === localEnd.day &&
    localStart.second === 0 &&
    localEnd.second === 0
  );
}

function formatSlot(date: Date): string {
  return new Intl.DateTimeFormat('es-MX', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

@Injectable()
export class AppointmentsService {
  private readonly logger = new Logger(AppointmentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly paypal: PayPalService,
    private readonly notifications: NotificationsService,
    private readonly config: ConfigService,
  ) {}

  listMine(clientId: string) {
    return this.prisma.appointment.findMany({
      where: { clientId },
      include: {
        vehicle: true,
        quoteRequest: {
          include: {
            services: { include: { service: true } },
          },
        },
        payments: {
          select: {
            id: true,
            amount: true,
            currency: true,
            status: true,
            capturedAt: true,
            refundedAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
        workOrder: { select: { status: true, startedAt: true } },
      },
      orderBy: { startsAt: 'desc' },
    });
  }

  async getAvailability(
    clientId: string,
    query: AppointmentAvailabilityDto,
  ) {
    const firstDate = query.date ?? dateInTimeZone(new Date());
    const lastDate = query.date ?? addLocalDays(firstDate, 90);
    if (query.date) assertBookingDateRange(query.date);
    const quote = await this.getAcceptedQuote(this.prisma, clientId, query.quoteRequestId);
    const durationMinutes = this.getDurationMinutes(quote);
    const mechanicIds = await this.getMechanicIds(this.prisma);
    const sandboxUnassignedEnabled = this.sandboxUnassignedEnabled();
    if (mechanicIds.length === 0 && !sandboxUnassignedEnabled) {
      return {
        date: query.date ?? null,
        timeZone: TIME_ZONE,
        durationMinutes,
        slots: [],
      };
    }

    const rangeStart = localDateTimeToUtc(firstDate, 0);
    const rangeEnd = localDateTimeToUtc(addLocalDays(lastDate, 1), 0);
    const now = new Date();
    const [appointments, timeOff] = await Promise.all([
      mechanicIds.length > 0 || sandboxUnassignedEnabled
        ? this.prisma.appointment.findMany({
            where: {
              AND: [
                {
                  OR: [
                    ...(mechanicIds.length > 0
                      ? [{ mechanicId: { in: mechanicIds } }]
                      : []),
                    ...(sandboxUnassignedEnabled ? [{ mechanicId: null }] : []),
                  ],
                },
                {
                  OR: [
                    { status: AppointmentStatus.REQUESTED },
                    { status: AppointmentStatus.CONFIRMED },
                    {
                      status: AppointmentStatus.PENDING_PAYMENT,
                      OR: [
                        { holdExpiresAt: { gt: now } },
                        {
                          payments: {
                            some: {
                              status: DepositPaymentStatus.CAPTURING,
                            },
                          },
                        },
                      ],
                    },
                  ],
                },
              ],
              startsAt: { lt: rangeEnd },
              endsAt: { gt: rangeStart },
            },
            select: { mechanicId: true, startsAt: true, endsAt: true },
          })
        : Promise.resolve([]),
      mechanicIds.length > 0
        ? this.prisma.mechanicAvailability.findMany({
            where: {
              mechanicId: { in: mechanicIds },
              available: false,
              startsAt: { lt: rangeEnd },
              endsAt: { gt: rangeStart },
            },
            select: { mechanicId: true, startsAt: true, endsAt: true },
          })
        : Promise.resolve([]),
    ]);

    const searchDays = query.date ? 1 : 91;
    for (let dayOffset = 0; dayOffset < searchDays; dayOffset += 1) {
      const date = addLocalDays(firstDate, dayOffset);
      const hours = hoursForDate(date);
      if (!hours) continue;

      const dayStart = localDateTimeToUtc(date, hours.opensAt);
      const dayEnd = localDateTimeToUtc(date, hours.closesAt);
      const dayAppointments = appointments.filter(
        (interval) => interval.startsAt < dayEnd && interval.endsAt > dayStart,
      );
      const dayTimeOff = timeOff.filter(
        (interval) => interval.startsAt < dayEnd && interval.endsAt > dayStart,
      );
      const slots: {
        startsAt: string;
        endsAt: string;
        label: string;
        sandboxUnassigned: boolean;
      }[] = [];
      for (
        let startMinute = hours.opensAt;
        startMinute + durationMinutes <= hours.closesAt;
        startMinute += SLOT_STEP_MINUTES
      ) {
        const startsAt = localDateTimeToUtc(date, startMinute);
        const endsAt = new Date(
          startsAt.getTime() + durationMinutes * 60_000,
        );
        if (startsAt <= now) continue;
        const availableMechanic = this.firstAvailableMechanic(
          mechanicIds,
          startsAt,
          endsAt,
          dayAppointments,
          dayTimeOff,
        );
        const unassignedSlotTaken = dayAppointments.some(
          (interval) =>
            interval.mechanicId === null &&
            interval.startsAt < endsAt &&
            interval.endsAt > startsAt,
        );
        const sandboxUnassigned = !availableMechanic;
        if (
          sandboxUnassigned &&
          (!sandboxUnassignedEnabled || unassignedSlotTaken)
        ) {
          continue;
        }
        slots.push({
          startsAt: startsAt.toISOString(),
          endsAt: endsAt.toISOString(),
          label: formatSlot(startsAt),
          sandboxUnassigned,
        });
      }

      if (slots.length > 0 || query.date) {
        return {
          date,
          timeZone: TIME_ZONE,
          durationMinutes,
          slots,
        };
      }
    }

    return {
      date: query.date ?? null,
      timeZone: TIME_ZONE,
      durationMinutes,
      slots: [],
    };
  }

  async create(clientId: string, data: CreateAppointmentDto) {
    const startsAt = new Date(data.startsAt);
    if (Number.isNaN(startsAt.getTime()) || startsAt <= new Date()) {
      throw new BadRequestException('Selecciona una hora futura válida.');
    }
    assertBookingDateRange(dateInTimeZone(startsAt));

    const now = new Date();
    const holdExpiresAt = new Date(
      now.getTime() + this.holdDurationMinutes() * 60_000,
    );
    const booking = await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT \`id\`
          FROM \`QuoteRequest\`
          WHERE \`id\` = ${data.quoteRequestId}
            AND \`clientId\` = ${clientId}
          FOR UPDATE
        `);

        const quote = await this.getAcceptedQuote(
          tx,
          clientId,
          data.quoteRequestId,
        );
        const durationMinutes = this.getDurationMinutes(quote);
        const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);
        if (
          !isWithinStoreHours(startsAt, endsAt) ||
          zonedParts(startsAt).minute % SLOT_STEP_MINUTES !== 0
        ) {
          throw new BadRequestException(
            'La hora elegida no está dentro del horario del taller o no coincide con los turnos disponibles.',
          );
        }

        const existing = await tx.appointment.findUnique({
          where: { quoteRequestId: data.quoteRequestId },
          include: {
            payments: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
            workOrder: true,
          },
        });
        const previousPayment = existing?.payments[0];
        if (existing?.status === AppointmentStatus.CONFIRMED) {
          throw new ConflictException(
            'Esta cotización ya tiene una cita confirmada.',
          );
        }
        if (
          existing?.workOrder?.startedAt ||
          existing?.workOrder?.status === WorkOrderStatus.IN_PROGRESS ||
          existing?.workOrder?.status === WorkOrderStatus.COMPLETED
        ) {
          throw new ConflictException(
            'No se puede volver a reservar una cita cuya orden de trabajo ya comenzó.',
          );
        }
        if (
          existing?.status === AppointmentStatus.PENDING_PAYMENT &&
          existing.holdExpiresAt &&
          existing.holdExpiresAt > now &&
          (previousPayment?.status === DepositPaymentStatus.PENDING ||
            previousPayment?.status === DepositPaymentStatus.CAPTURING)
        ) {
          throw new ConflictException(
            'Ya hay un apartado pendiente para esta cotización.',
          );
        }
        if (previousPayment?.status === DepositPaymentStatus.CAPTURING) {
          throw new ConflictException(
            'El pago anterior todavía se está verificando.',
          );
        }
        if (
          previousPayment?.status === DepositPaymentStatus.CAPTURED ||
          previousPayment?.status === DepositPaymentStatus.REFUNDING
        ) {
          throw new ConflictException(
            'La cita anterior conserva un apartado. Contacta al taller antes de reservar otra vez.',
          );
        }

        const mechanicIds = await this.getMechanicIds(tx);
        const sandboxUnassignedEnabled = this.sandboxUnassignedEnabled();
        if (mechanicIds.length === 0 && !sandboxUnassignedEnabled) {
          throw new ConflictException(
            'No hay mecánicos registrados para atender citas.',
          );
        }
        if (mechanicIds.length > 0) {
          await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
            SELECT \`id\`
            FROM \`User\`
            WHERE \`id\` IN (${Prisma.join(mechanicIds)})
            ORDER BY \`id\`
            FOR UPDATE
          `);
        }

        if (
          existing?.status === AppointmentStatus.PENDING_PAYMENT &&
          existing.holdExpiresAt &&
          existing.holdExpiresAt <= now &&
          previousPayment?.status === DepositPaymentStatus.PENDING
        ) {
          await tx.appointmentPayment.update({
            where: { id: previousPayment.id },
            data: { status: DepositPaymentStatus.EXPIRED },
          });
          await tx.appointment.update({
            where: { id: existing.id },
            data: {
              status: AppointmentStatus.CANCELLED,
              holdExpiresAt: null,
            },
          });
        }

        let availableMechanicId: string | null = null;
        if (mechanicIds.length > 0) {
          availableMechanicId = await this.getAvailableMechanic(
            tx,
            mechanicIds,
            startsAt,
            endsAt,
            now,
            existing?.id,
          );
        }
        let sandboxUnassignedBooking = false;
        if (!availableMechanicId) {
          if (!sandboxUnassignedEnabled) {
            throw new ConflictException(
              'Ese horario acaba de ocuparse. Elige otro horario disponible.',
            );
          }
          await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
            SELECT \`id\`
            FROM \`QuoteRequest\`
            ORDER BY \`id\`
            LIMIT 1
            FOR UPDATE
          `);
          const overlappingUnassignedAppointment =
            await tx.appointment.findFirst({
              where: {
                ...(existing ? { id: { not: existing.id } } : {}),
                mechanicId: null,
                startsAt: { lt: endsAt },
                endsAt: { gt: startsAt },
                OR: [
                  { status: AppointmentStatus.REQUESTED },
                  { status: AppointmentStatus.CONFIRMED },
                  {
                    status: AppointmentStatus.PENDING_PAYMENT,
                    OR: [
                      { holdExpiresAt: { gt: now } },
                      {
                        payments: {
                          some: {
                            status: DepositPaymentStatus.CAPTURING,
                          },
                        },
                      },
                    ],
                  },
                ],
              },
              select: { id: true },
            });
          if (overlappingUnassignedAppointment) {
            throw new ConflictException(
              'Ese horario de prueba acaba de ocuparse. Elige otra hora disponible.',
            );
          }
          sandboxUnassignedBooking = true;
        }

        const paymentAmount = new Prisma.Decimal(
          quote.quotedPrice?.toString() ?? '0',
        )
          .mul(20)
          .div(100)
          .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        if (paymentAmount.lessThanOrEqualTo(0)) {
          throw new BadRequestException(
            'La cotización no tiene un importe válido para calcular el apartado.',
          );
        }

        const appointment = existing
          ? await tx.appointment.update({
              where: { id: existing.id },
              data: {
                startsAt,
                endsAt,
                mechanicId: availableMechanicId,
                status: AppointmentStatus.PENDING_PAYMENT,
                holdExpiresAt,
                services: {
                  deleteMany: {},
                  create: quote.services.map((item) => ({
                    service: { connect: { id: item.serviceId } },
                  })),
                },
              },
            })
          : await tx.appointment.create({
              data: {
                clientId,
                vehicleId: quote.vehicleId,
                quoteRequestId: quote.id,
                mechanicId: availableMechanicId,
                startsAt,
                endsAt,
                status: AppointmentStatus.PENDING_PAYMENT,
                holdExpiresAt,
                services: {
                  create: quote.services.map((item) => ({
                    service: { connect: { id: item.serviceId } },
                  })),
                },
              },
            });
        const payment = await tx.appointmentPayment.create({
          data: {
            appointmentId: appointment.id,
            amount: paymentAmount,
            currency: 'MXN',
          },
        });
        return {
          appointmentId: appointment.id,
          paymentId: payment.id,
          amount: payment.amount.toFixed(2),
          holdExpiresAt,
          vehicle: quote.vehicle,
          clientEmail: quote.client.email,
          sandboxUnassigned: sandboxUnassignedBooking,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );

    let paypalOrderId: string;
    try {
      paypalOrderId = await this.paypal.createOrder({
        paymentId: booking.paymentId,
        appointmentId: booking.appointmentId,
        amount: booking.amount,
      });
      await this.prisma.appointmentPayment.update({
        where: { id: booking.paymentId },
        data: { paypalOrderId },
      });
    } catch (error) {
      await this.releaseFailedHold(booking.appointmentId, booking.paymentId);
      throw error;
    }

    return {
      appointmentId: booking.appointmentId,
      paymentId: booking.paymentId,
      paypalOrderId,
      clientId: this.paypal.publicClientId(),
      amount: booking.amount,
      currency: 'MXN',
      holdExpiresAt: booking.holdExpiresAt.toISOString(),
      startsAt: startsAt.toISOString(),
      sandboxUnassigned: booking.sandboxUnassigned,
      vehicle: booking.vehicle,
    };
  }

  async capturePayment(clientId: string, appointmentId: string) {
    const claim = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT \`id\` FROM \`Appointment\`
        WHERE \`id\` = ${appointmentId} AND \`clientId\` = ${clientId}
        FOR UPDATE
      `);
      const appointment = await tx.appointment.findFirst({
        where: { id: appointmentId, clientId },
        include: {
          payments: { orderBy: { createdAt: 'desc' }, take: 1 },
        },
      });
      if (!appointment) {
        throw new NotFoundException('No se encontró la cita.');
      }
      const payment = appointment.payments[0];
      if (!payment) {
        throw new ConflictException('La cita no tiene un pago asociado.');
      }
      if (
        payment.status === DepositPaymentStatus.CAPTURED &&
        appointment.status === AppointmentStatus.CONFIRMED
      ) {
        return { alreadyCaptured: true as const, payment };
      }
      if (payment.status === DepositPaymentStatus.CAPTURED) {
        throw new ConflictException(
          'El apartado ya fue capturado, pero la cita no está confirmada.',
        );
      }
      if (
        payment.status === DepositPaymentStatus.CAPTURING &&
        Date.now() - payment.updatedAt.getTime() < 60_000
      ) {
        throw new ConflictException(
          'El pago está en proceso de verificación. Espera un momento antes de reintentar.',
        );
      }
      if (
        payment.status !== DepositPaymentStatus.PENDING &&
        payment.status !== DepositPaymentStatus.CAPTURING
      ) {
        throw new ConflictException(
          'Este apartado ya no se puede cobrar. Vuelve a seleccionar un horario.',
        );
      }
      if (
        appointment.status !== AppointmentStatus.PENDING_PAYMENT ||
        (!appointment.holdExpiresAt && payment.status !== DepositPaymentStatus.CAPTURING)
      ) {
        throw new ConflictException(
          'La retención del horario ya no está activa. Selecciona otro horario.',
        );
      }
      if (
        payment.status === DepositPaymentStatus.PENDING &&
        appointment.holdExpiresAt &&
        appointment.holdExpiresAt <= new Date()
      ) {
        await tx.appointmentPayment.update({
          where: { id: payment.id },
          data: { status: DepositPaymentStatus.EXPIRED },
        });
        await tx.appointment.update({
          where: { id: appointment.id },
          data: {
            status: AppointmentStatus.CANCELLED,
            holdExpiresAt: null,
          },
        });
        return { expired: true as const, payment };
      }
      if (!payment.paypalOrderId) {
        throw new ConflictException('La orden de PayPal todavía no está lista.');
      }
      if (payment.status === DepositPaymentStatus.PENDING) {
        await tx.appointmentPayment.update({
          where: { id: payment.id },
          data: { status: DepositPaymentStatus.CAPTURING },
        });
      }
      return { payment };
    });

    if ('expired' in claim) {
      throw new ConflictException(
        'El minuto para completar el pago terminó y el horario fue liberado.',
      );
    }
    if ('alreadyCaptured' in claim) {
      return { appointmentId, status: AppointmentStatus.CONFIRMED };
    }
    const payment = claim.payment;
    if (!payment.paypalOrderId) {
      throw new ConflictException('La orden de PayPal no está disponible.');
    }

    const captured = await this.paypal.captureOrder(
      payment.paypalOrderId,
      payment.captureRequestId,
    );
    if (
      captured.currency !== 'MXN' ||
      !new Prisma.Decimal(captured.amount).equals(payment.amount)
    ) {
      this.logger.error(
        `El importe de captura no coincide para el pago ${payment.id}.`,
      );
      throw new ServiceUnavailableException(
        'PayPal devolvió un importe distinto al apartado esperado. El horario permanece retenido para revisión.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const appointment = await tx.appointment.findFirst({
        where: { id: appointmentId, clientId },
        include: {
          client: { select: { email: true } },
          vehicle: true,
        },
      });
      if (!appointment) {
        throw new NotFoundException('No se encontró la cita.');
      }
      const now = new Date();
      await tx.appointmentPayment.update({
        where: { id: payment.id },
        data: {
          status: DepositPaymentStatus.CAPTURED,
          paypalCaptureId: captured.captureId,
          capturedAt: now,
          failureReason: null,
        },
      });
      await tx.appointment.update({
        where: { id: appointment.id },
        data: {
          status: AppointmentStatus.CONFIRMED,
          holdExpiresAt: null,
        },
      });
      await this.notifications.enqueue(tx, {
        eventKey: `appointment:confirmed:${appointment.id}:${payment.id}`,
        appointmentId: appointment.id,
        recipient: appointment.client.email,
        subject: 'Cita confirmada en AutoServ',
        textBody: this.confirmationEmail(
          appointment.vehicle.make,
          appointment.vehicle.model,
          appointment.startsAt,
          payment.amount.toFixed(2),
        ),
      });
      if (appointment.startsAt.getTime() - now.getTime() >= REFUND_CUTOFF_MS) {
        await this.notifications.enqueue(tx, {
          eventKey: `appointment:reminder:${appointment.id}:${appointment.startsAt.toISOString()}`,
          appointmentId: appointment.id,
          recipient: appointment.client.email,
          subject: 'Recordatorio de tu cita en AutoServ',
          textBody: this.reminderEmail(
            appointment.vehicle.make,
            appointment.vehicle.model,
            appointment.startsAt,
          ),
          availableAt: new Date(
            appointment.startsAt.getTime() - REFUND_CUTOFF_MS,
          ),
        });
      }
      return {
        appointmentId: appointment.id,
        status: AppointmentStatus.CONFIRMED,
        startsAt: appointment.startsAt.toISOString(),
        depositAmount: payment.amount.toFixed(2),
        currency: payment.currency,
      };
    });
  }

  async cancel(clientId: string, appointmentId: string) {
    const cancellation = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT \`id\` FROM \`Appointment\`
        WHERE \`id\` = ${appointmentId} AND \`clientId\` = ${clientId}
        FOR UPDATE
      `);
      const appointment = await tx.appointment.findFirst({
        where: { id: appointmentId, clientId },
        include: {
          client: { select: { email: true } },
          payments: { orderBy: { createdAt: 'desc' }, take: 1 },
          workOrder: true,
        },
      });
      if (!appointment) {
        throw new NotFoundException('No se encontró la cita.');
      }
      const payment = appointment.payments[0];
      if (
        appointment.workOrder?.startedAt ||
        appointment.workOrder?.status === WorkOrderStatus.IN_PROGRESS ||
        appointment.workOrder?.status === WorkOrderStatus.COMPLETED ||
        appointment.startsAt <= new Date()
      ) {
        throw new ConflictException(
          'No se puede cancelar una cita cuya atención ya comenzó.',
        );
      }
      if (
        appointment.status === AppointmentStatus.CANCELLED &&
        payment?.status === DepositPaymentStatus.REFUNDING
      ) {
        return {
          appointment,
          payment,
          refund: true,
          notify: false,
        };
      }
      if (
        appointment.status !== AppointmentStatus.CONFIRMED &&
        appointment.status !== AppointmentStatus.PENDING_PAYMENT
      ) {
        throw new ConflictException('La cita ya no se puede cancelar.');
      }
      if (payment?.status === DepositPaymentStatus.CAPTURING) {
        throw new ConflictException(
          'El pago se está verificando; vuelve a intentar la cancelación en un momento.',
        );
      }

      const now = new Date();
      const refund =
        appointment.status === AppointmentStatus.CONFIRMED &&
        payment?.status === DepositPaymentStatus.CAPTURED &&
        appointment.startsAt.getTime() - now.getTime() >= REFUND_CUTOFF_MS;
      await tx.appointment.update({
        where: { id: appointment.id },
        data: {
          status: AppointmentStatus.CANCELLED,
          holdExpiresAt: null,
        },
      });
      if (appointment.status === AppointmentStatus.PENDING_PAYMENT && payment) {
        await tx.appointmentPayment.update({
          where: { id: payment.id },
          data: { status: DepositPaymentStatus.EXPIRED },
        });
      } else if (refund && payment) {
        await tx.appointmentPayment.update({
          where: { id: payment.id },
          data: { status: DepositPaymentStatus.REFUNDING },
        });
      }
      await this.notifications.enqueue(tx, {
        eventKey: `appointment:cancelled:${appointment.id}:${payment?.id ?? 'none'}`,
        appointmentId: appointment.id,
        recipient: appointment.client.email,
        subject: 'Cita cancelada en AutoServ',
        textBody: refund
          ? 'Tu cita fue cancelada. El reembolso del apartado fue solicitado a PayPal.'
          : payment?.status === DepositPaymentStatus.CAPTURED
            ? 'Tu cita fue cancelada con menos de 24 horas de anticipación. El apartado no es reembolsable según la política informada.'
            : 'Tu cita fue cancelada y el horario quedó liberado.',
      });
      return {
        appointment,
        payment,
        refund,
        notify: true,
      };
    });

    if (!cancellation.refund || !cancellation.payment) {
      return {
        appointmentId,
        status: AppointmentStatus.CANCELLED,
        refundIssued: false,
      };
    }
    const payment = cancellation.payment;
    if (!payment.paypalCaptureId) {
      throw new ConflictException(
        'No se encontró la captura de PayPal para procesar el reembolso.',
      );
    }

    try {
      const status = await this.paypal.refundCapture(
        payment.paypalCaptureId,
        payment.refundRequestId,
        payment.amount.toFixed(2),
      );
      if (status === 'COMPLETED') {
        await this.prisma.$transaction(async (tx) => {
          await tx.appointmentPayment.update({
            where: { id: payment.id },
            data: {
              status: DepositPaymentStatus.REFUNDED,
              refundedAt: new Date(),
              failureReason: null,
            },
          });
          await this.notifications.enqueue(tx, {
            eventKey: `appointment:refund:${payment.id}`,
            appointmentId,
            recipient: cancellation.appointment.client.email,
            subject: 'Reembolso del apartado procesado',
            textBody:
              'PayPal confirmó el reembolso completo del apartado. El tiempo de acreditación depende de PayPal y del medio de pago.',
          });
        });
      }
      return {
        appointmentId,
        status: AppointmentStatus.CANCELLED,
        refundIssued: status === 'COMPLETED',
        refundPending: status === 'PENDING',
      };
    } catch (error) {
      this.logger.error(
        `El reembolso del pago ${payment.id} requiere reintento.`,
        error instanceof Error ? error.stack : String(error),
      );
      throw new ServiceUnavailableException(
        'La cita quedó cancelada, pero PayPal no confirmó el reembolso. Vuelve a intentar o contacta al taller; el pago permanece pendiente de revisión.',
        { cause: error },
      );
    }
  }

  private async getAcceptedQuote(
    reader: AppointmentReader,
    clientId: string,
    quoteRequestId: string,
  ) {
    const quote = await reader.quoteRequest.findFirst({
      where: {
        id: quoteRequestId,
        clientId,
        status: QuoteStatus.ACCEPTED,
      },
      include: {
        client: { select: { email: true } },
        vehicle: true,
        services: { include: { service: true } },
      },
    });
    if (!quote) {
      throw new NotFoundException(
        'No se encontró una cotización aceptada para esta cuenta.',
      );
    }
    if (quote.quotedPrice === null || quote.services.length === 0) {
      throw new BadRequestException(
        'La cotización aceptada no tiene un importe o servicios reservables.',
      );
    }
    return quote;
  }

  private getDurationMinutes(quote: {
    services: { durationMinutesAtRequest: number }[];
  }): number {
    const serviceMinutes = quote.services.reduce(
      (total, item) => total + item.durationMinutesAtRequest,
      0,
    );
    return serviceMinutes + SERVICE_BUFFER_MINUTES;
  }

  private async getMechanicIds(reader: AppointmentReader): Promise<string[]> {
    const mechanics = await reader.user.findMany({
      where: { role: UserRole.MECHANIC },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    return mechanics.map(({ id }) => id);
  }

  private sandboxUnassignedEnabled(): boolean {
    return (
      this.paypal.isSandbox() &&
      this.config.get<string>('APPOINTMENT_SANDBOX_NO_MECHANIC_ENABLED') !==
        'false'
    );
  }

  private async getAvailableMechanic(
    reader: AppointmentReader,
    mechanicIds: string[],
    startsAt: Date,
    endsAt: Date,
    now: Date,
    excludeAppointmentId?: string,
  ): Promise<string | null> {
    const appointments = await reader.appointment.findMany({
      where: {
        ...(excludeAppointmentId ? { id: { not: excludeAppointmentId } } : {}),
        mechanicId: { in: mechanicIds },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
        OR: [
          { status: AppointmentStatus.REQUESTED },
          { status: AppointmentStatus.CONFIRMED },
          {
            status: AppointmentStatus.PENDING_PAYMENT,
            OR: [
              { holdExpiresAt: { gt: now } },
              {
                payments: {
                  some: { status: DepositPaymentStatus.CAPTURING },
                },
              },
            ],
          },
        ],
      },
      select: { mechanicId: true, startsAt: true, endsAt: true },
    });
    const timeOff = await reader.mechanicAvailability.findMany({
      where: {
        mechanicId: { in: mechanicIds },
        available: false,
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
      },
      select: { mechanicId: true, startsAt: true, endsAt: true },
    });
    return this.firstAvailableMechanic(
      mechanicIds,
      startsAt,
      endsAt,
      appointments,
      timeOff,
    );
  }

  private firstAvailableMechanic(
    mechanicIds: string[],
    startsAt: Date,
    endsAt: Date,
    appointments: BookedInterval[],
    timeOff: BookedInterval[],
  ): string | null {
    const unavailable = new Set(
      [...appointments, ...timeOff]
        .filter(
          (interval) =>
            interval.startsAt < endsAt && interval.endsAt > startsAt,
        )
        .map((interval) => interval.mechanicId)
        .filter((id): id is string => id !== null),
    );
    return mechanicIds.find((id) => !unavailable.has(id)) ?? null;
  }

  private async releaseFailedHold(
    appointmentId: string,
    paymentId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.appointmentPayment.update({
        where: { id: paymentId },
        data: {
          status: DepositPaymentStatus.FAILED,
          failureReason: 'No se pudo crear la orden de PayPal Sandbox.',
        },
      });
      await tx.appointment.updateMany({
        where: {
          id: appointmentId,
          status: AppointmentStatus.PENDING_PAYMENT,
        },
        data: {
          status: AppointmentStatus.CANCELLED,
          holdExpiresAt: null,
        },
      });
    });
  }

  private holdDurationMinutes(): number {
    const value = Number(this.config.get<string>('APPOINTMENT_HOLD_MINUTES') ?? 1);
    if (!Number.isInteger(value) || value < 1 || value > 15) {
      throw new ServiceUnavailableException(
        'APPOINTMENT_HOLD_MINUTES debe ser un número entero entre 1 y 15.',
      );
    }
    return value;
  }

  private confirmationEmail(
    make: string,
    model: string,
    startsAt: Date,
    amount: string,
  ): string {
    return [
      `Tu cita para ${make} ${model} está confirmada.`,
      `Fecha y hora local: ${this.formatAppointmentDate(startsAt)}.`,
      `Apartado pagado: $${amount} MXN.`,
      'Zona de servicio: Lázaro Cárdenas, Michoacán (ubicación aproximada de demostración).',
      'AutoServ',
    ].join('\n');
  }

  private reminderEmail(
    make: string,
    model: string,
    startsAt: Date,
  ): string {
    return [
      `Te recordamos tu cita de AutoServ para ${make} ${model}.`,
      `Fecha y hora local: ${this.formatAppointmentDate(startsAt)}.`,
      'Zona de servicio: Lázaro Cárdenas, Michoacán (ubicación aproximada de demostración).',
      'AutoServ',
    ].join('\n');
  }

  private formatAppointmentDate(date: Date): string {
    return new Intl.DateTimeFormat('es-MX', {
      timeZone: TIME_ZONE,
      dateStyle: 'full',
      timeStyle: 'short',
    }).format(date);
  }
}

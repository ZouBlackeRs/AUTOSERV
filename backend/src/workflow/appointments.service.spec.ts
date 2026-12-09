import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppointmentStatus, DepositPaymentStatus, Prisma } from '@prisma/client';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PayPalService } from '../payments/paypal.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { AppointmentsService } from './appointments.service.js';

describe('AppointmentsService', () => {
  const prismaMock = {
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
    quoteRequest: {
      findFirst: vi.fn(),
    },
    user: {
      findMany: vi.fn(),
    },
    mechanicAvailability: {
      findMany: vi.fn(),
    },
    appointment: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    appointmentPayment: {
      create: vi.fn(),
      update: vi.fn(),
    },
  };
  const paypalMock = {
    createOrder: vi.fn(),
    captureOrder: vi.fn(),
    isSandbox: vi.fn(),
    publicClientId: vi.fn(),
  };
  const notificationsMock = {
    enqueue: vi.fn(),
  };
  const configMock = {
    get: vi.fn(),
  };
  let appointmentsService: AppointmentsService;

  beforeEach(async () => {
    vi.clearAllMocks();
    paypalMock.isSandbox.mockReturnValue(true);
    prismaMock.$transaction.mockImplementation(
      (callback: (tx: typeof prismaMock) => unknown) => callback(prismaMock),
    );
    prismaMock.$queryRaw.mockResolvedValue([]);
    const moduleRef = await Test.createTestingModule({
      providers: [
        AppointmentsService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: PayPalService, useValue: paypalMock },
        { provide: NotificationsService, useValue: notificationsMock },
        { provide: ConfigService, useValue: configMock },
      ],
    }).compile();
    appointmentsService = moduleRef.get(AppointmentsService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('finds the first available date within the 90-day booking window', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-07T14:00:00.000Z'));
    prismaMock.quoteRequest.findFirst.mockResolvedValue({
      id: 'quote-id',
      quotedPrice: new Prisma.Decimal('1000.00'),
      services: [{ durationMinutesAtRequest: 60 }],
    });
    prismaMock.user.findMany.mockResolvedValue([{ id: 'mechanic-id' }]);
    prismaMock.appointment.findMany.mockResolvedValue([]);
    prismaMock.mechanicAvailability.findMany.mockResolvedValue([]);

    const result = await appointmentsService.getAvailability('client-id', {
      quoteRequestId: 'quote-id',
    });

    expect(result.date).toBe('2026-06-08');
    expect(result.slots[0]).toMatchObject({
      startsAt: '2026-06-08T15:00:00.000Z',
      label: expect.any(String),
    });
    expect(prismaMock.appointment.findMany).toHaveBeenCalledTimes(1);
    expect(prismaMock.mechanicAvailability.findMany).toHaveBeenCalledTimes(1);
  });

  it('offers unassigned slots only in PayPal Sandbox when no mechanics exist', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-07T14:00:00.000Z'));
    prismaMock.quoteRequest.findFirst.mockResolvedValue({
      id: 'quote-id',
      quotedPrice: new Prisma.Decimal('1000.00'),
      services: [{ durationMinutesAtRequest: 60 }],
    });
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.appointment.findMany.mockResolvedValue([]);

    const result = await appointmentsService.getAvailability('client-id', {
      quoteRequestId: 'quote-id',
    });

    expect(result.date).toBe('2026-06-08');
    expect(result.slots[0]).toMatchObject({
      startsAt: '2026-06-08T15:00:00.000Z',
      sandboxUnassigned: true,
    });
    expect(prismaMock.mechanicAvailability.findMany).not.toHaveBeenCalled();
  });

  it('uses a Sandbox-only unassigned slot when real mechanics are busy', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-07T14:00:00.000Z'));
    prismaMock.quoteRequest.findFirst.mockResolvedValue({
      id: 'quote-id',
      quotedPrice: new Prisma.Decimal('1000.00'),
      services: [{ durationMinutesAtRequest: 60 }],
    });
    prismaMock.user.findMany.mockResolvedValue([{ id: 'mechanic-id' }]);
    prismaMock.appointment.findMany.mockResolvedValue([
      {
        mechanicId: 'mechanic-id',
        startsAt: new Date('2026-06-08T15:00:00.000Z'),
        endsAt: new Date('2026-06-08T23:00:00.000Z'),
      },
    ]);
    prismaMock.mechanicAvailability.findMany.mockResolvedValue([]);

    const result = await appointmentsService.getAvailability('client-id', {
      quoteRequestId: 'quote-id',
    });

    expect(result.date).toBe('2026-06-08');
    expect(result.slots[0]).toMatchObject({
      startsAt: '2026-06-08T15:00:00.000Z',
      sandboxUnassigned: true,
    });
  });

  it('does not offer unassigned slots outside PayPal Sandbox', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-07T14:00:00.000Z'));
    paypalMock.isSandbox.mockReturnValue(false);
    prismaMock.quoteRequest.findFirst.mockResolvedValue({
      id: 'quote-id',
      quotedPrice: new Prisma.Decimal('1000.00'),
      services: [{ durationMinutesAtRequest: 60 }],
    });
    prismaMock.user.findMany.mockResolvedValue([]);

    const result = await appointmentsService.getAvailability('client-id', {
      quoteRequestId: 'quote-id',
    });

    expect(result.date).toBeNull();
    expect(result.slots).toEqual([]);
    expect(prismaMock.appointment.findMany).not.toHaveBeenCalled();
  });

  it('creates a Sandbox deposit order without assigning a mechanic when none exist', async () => {
    const startsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    startsAt.setUTCHours(16, 0, 0, 0);
    prismaMock.quoteRequest.findFirst.mockResolvedValue({
      id: 'quote-id',
      quotedPrice: new Prisma.Decimal('1000.00'),
      vehicleId: 'vehicle-id',
      client: { email: 'cliente@example.com' },
      vehicle: { id: 'vehicle-id', make: 'Toyota', model: 'Corolla' },
      services: [{ serviceId: 'service-id', durationMinutesAtRequest: 60 }],
    });
    prismaMock.appointment.findUnique.mockResolvedValue(null);
    prismaMock.appointment.findFirst.mockResolvedValue(null);
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.appointment.create.mockResolvedValue({ id: 'appointment-id' });
    prismaMock.appointmentPayment.create.mockImplementation(
      ({ data }: { data: { amount: Prisma.Decimal } }) =>
        Promise.resolve({ id: 'payment-id', amount: data.amount }),
    );
    prismaMock.appointmentPayment.update.mockResolvedValue({});
    paypalMock.createOrder.mockResolvedValue('sandbox-order-id');
    paypalMock.publicClientId.mockReturnValue('sandbox-client-id');

    const result = await appointmentsService.create('client-id', {
      quoteRequestId: 'quote-id',
      startsAt: startsAt.toISOString(),
    });

    expect(result).toMatchObject({
      appointmentId: 'appointment-id',
      paypalOrderId: 'sandbox-order-id',
      sandboxUnassigned: true,
      amount: '200.00',
    });
    expect(prismaMock.appointment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ mechanicId: null }),
      }),
    );
  });

  it('rejects direct booking requests beyond the 90-day window', async () => {
    const startsAt = new Date(
      Date.now() + 91 * 24 * 60 * 60 * 1000,
    ).toISOString();

    await expect(
      appointmentsService.create('client-id', {
        quoteRequestId: 'quote-id',
        startsAt,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('creates a Sandbox order for 20 percent after reserving an accepted quote', async () => {
    const startsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    startsAt.setUTCHours(16, 0, 0, 0);
    prismaMock.quoteRequest.findFirst.mockResolvedValue({
      id: 'quote-id',
      quotedPrice: new Prisma.Decimal('1000.00'),
      vehicleId: 'vehicle-id',
      client: { email: 'cliente@example.com' },
      vehicle: { id: 'vehicle-id', make: 'Toyota', model: 'Corolla' },
      services: [{ serviceId: 'service-id', durationMinutesAtRequest: 60 }],
    });
    prismaMock.appointment.findUnique.mockResolvedValue(null);
    prismaMock.user.findMany.mockResolvedValue([{ id: 'mechanic-id' }]);
    prismaMock.appointment.findMany.mockResolvedValue([]);
    prismaMock.mechanicAvailability.findMany.mockResolvedValue([]);
    prismaMock.appointment.create.mockResolvedValue({ id: 'appointment-id' });
    prismaMock.appointmentPayment.create.mockImplementation(
      ({ data }: { data: { amount: Prisma.Decimal } }) =>
        Promise.resolve({ id: 'payment-id', amount: data.amount }),
    );
    prismaMock.appointmentPayment.update.mockResolvedValue({});
    paypalMock.createOrder.mockResolvedValue('sandbox-order-id');
    paypalMock.publicClientId.mockReturnValue('sandbox-client-id');

    const result = await appointmentsService.create('client-id', {
      quoteRequestId: 'quote-id',
      startsAt: startsAt.toISOString(),
    });

    expect(result).toMatchObject({
      appointmentId: 'appointment-id',
      paymentId: 'payment-id',
      paypalOrderId: 'sandbox-order-id',
      clientId: 'sandbox-client-id',
      amount: '200.00',
      currency: 'MXN',
    });
    expect(paypalMock.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        appointmentId: 'appointment-id',
        amount: '200.00',
      }),
    );
  });

  it('confirms the appointment only after PayPal returns the exact Sandbox capture', async () => {
    const payment = {
      id: 'payment-id',
      status: DepositPaymentStatus.PENDING,
      updatedAt: new Date(),
      holdExpiresAt: new Date(Date.now() + 60_000),
      paypalOrderId: 'sandbox-order-id',
      captureRequestId: 'capture-request-id',
      amount: new Prisma.Decimal('200.00'),
      currency: 'MXN',
    };
    prismaMock.appointment.findFirst
      .mockResolvedValueOnce({
        id: 'appointment-id',
        clientId: 'client-id',
        status: AppointmentStatus.PENDING_PAYMENT,
        holdExpiresAt: payment.holdExpiresAt,
        payments: [payment],
      })
      .mockResolvedValueOnce({
        id: 'appointment-id',
        startsAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        client: { email: 'cliente@example.com' },
        vehicle: { make: 'Toyota', model: 'Corolla' },
      });
    prismaMock.appointmentPayment.update.mockResolvedValue({});
    prismaMock.appointment.update.mockResolvedValue({});
    paypalMock.captureOrder.mockResolvedValue({
      captureId: 'sandbox-capture-id',
      amount: '200.00',
      currency: 'MXN',
    });

    const result = await appointmentsService.capturePayment(
      'client-id',
      'appointment-id',
    );

    expect(result).toMatchObject({
      appointmentId: 'appointment-id',
      status: AppointmentStatus.CONFIRMED,
      depositAmount: '200.00',
      currency: 'MXN',
    });
    expect(paypalMock.captureOrder).toHaveBeenCalledWith(
      'sandbox-order-id',
      'capture-request-id',
    );
    expect(prismaMock.appointmentPayment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: DepositPaymentStatus.CAPTURED,
          paypalCaptureId: 'sandbox-capture-id',
        }),
      }),
    );
  });
});

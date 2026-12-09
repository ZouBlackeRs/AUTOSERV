import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { WorkflowService } from './workflow.service.js';

describe('WorkflowService', () => {
  const prismaMock = {
    $transaction: vi.fn(),
    vehicle: {
      findFirst: vi.fn(),
    },
    service: {
      findMany: vi.fn(),
    },
    quoteRequest: {
      create: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      updateMany: vi.fn(),
    },
  };
  const notificationsMock = {
    enqueue: vi.fn(),
  };
  let workflowService: WorkflowService;

  beforeEach(async () => {
    vi.clearAllMocks();
    prismaMock.$transaction.mockImplementation(
      (callback: (tx: typeof prismaMock) => unknown) => callback(prismaMock),
    );
    const moduleRef = await Test.createTestingModule({
      providers: [
        WorkflowService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: NotificationsService, useValue: notificationsMock },
      ],
    }).compile();
    workflowService = moduleRef.get(WorkflowService);
  });

  it('rejects quote requests for vehicles not owned by the client', async () => {
    prismaMock.vehicle.findFirst.mockResolvedValue(null);

    await expect(
      workflowService.createQuote('client-id', {
        vehicleId: 'vehicle-id',
        serviceIds: ['service-id'],
        description: 'Revisión general',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    expect(prismaMock.vehicle.findFirst).toHaveBeenCalledWith({
      where: { id: 'vehicle-id', clientId: 'client-id' },
      select: {
        id: true,
        make: true,
        model: true,
        client: { select: { email: true } },
      },
    });
    expect(prismaMock.service.findMany).not.toHaveBeenCalled();
    expect(prismaMock.quoteRequest.create).not.toHaveBeenCalled();
  });

  it('creates a quote only for the selected active services', async () => {
    prismaMock.vehicle.findFirst.mockResolvedValue({
      id: 'vehicle-id',
      make: 'Toyota',
      model: 'Corolla',
      client: { email: 'cliente@example.com' },
    });
    prismaMock.service.findMany.mockResolvedValue([
      { id: 'service-id', basePrice: 450, durationMinutes: 60 },
    ]);
    prismaMock.quoteRequest.create.mockResolvedValue({ id: 'quote-id' });

    await workflowService.createQuote('client-id', {
      vehicleId: 'vehicle-id',
      serviceIds: ['service-id'],
      description: 'Revisión general',
    });

    expect(prismaMock.service.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['service-id'] }, active: true },
      select: { id: true, basePrice: true, durationMinutes: true },
    });
    expect(prismaMock.quoteRequest.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          clientId: 'client-id',
          vehicleId: 'vehicle-id',
          services: {
            create: [
              {
                basePriceAtRequest: 450,
                durationMinutesAtRequest: 60,
                service: { connect: { id: 'service-id' } },
              },
            ],
          },
        }),
      }),
    );
  });

  it('automatically quotes eligible pending requests using their saved catalog prices', async () => {
    prismaMock.quoteRequest.findMany.mockResolvedValue([{ id: 'quote-id' }]);
    prismaMock.quoteRequest.findFirst.mockResolvedValue({
      id: 'quote-id',
      client: { email: 'cliente@example.com' },
      vehicle: { make: 'Toyota', model: 'Corolla' },
      services: [
        { basePriceAtRequest: 450 },
        { basePriceAtRequest: 125.5 },
      ],
    });
    prismaMock.quoteRequest.updateMany.mockResolvedValue({ count: 1 });

    await expect(workflowService.processPendingQuotes()).resolves.toBe(1);

    expect(prismaMock.quoteRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'PENDING',
          createdAt: { lte: expect.any(Date) },
        }),
        take: 50,
      }),
    );
    const update = prismaMock.quoteRequest.updateMany.mock.calls[0][0];
    expect(update.data.status).toBe('QUOTED');
    expect(update.data.quotedPrice.toFixed(2)).toBe('575.50');
    expect(update.data.adminNotes).toContain('apartado del 20 %');
    expect(notificationsMock.enqueue).toHaveBeenCalledWith(
      prismaMock,
      expect.objectContaining({
        eventKey: 'quote:offered:quote-id',
        recipient: 'cliente@example.com',
        subject: 'Tu cotización automática de AutoServ está lista',
      }),
    );
  });

  it('does not send an automatic quote if another request changed its status first', async () => {
    prismaMock.quoteRequest.findMany.mockResolvedValue([{ id: 'quote-id' }]);
    prismaMock.quoteRequest.findFirst.mockResolvedValue({
      id: 'quote-id',
      client: { email: 'cliente@example.com' },
      vehicle: { make: 'Toyota', model: 'Corolla' },
      services: [{ basePriceAtRequest: 450 }],
    });
    prismaMock.quoteRequest.updateMany.mockResolvedValue({ count: 0 });

    await expect(workflowService.processPendingQuotes()).resolves.toBe(0);

    expect(notificationsMock.enqueue).not.toHaveBeenCalled();
  });
});

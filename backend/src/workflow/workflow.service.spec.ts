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
});

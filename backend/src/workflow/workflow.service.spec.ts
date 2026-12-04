import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service.js';
import { WorkflowService } from './workflow.service.js';

describe('WorkflowService', () => {
  const prismaMock = {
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
  let workflowService: WorkflowService;

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        WorkflowService,
        { provide: PrismaService, useValue: prismaMock },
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
      select: { id: true },
    });
    expect(prismaMock.service.findMany).not.toHaveBeenCalled();
    expect(prismaMock.quoteRequest.create).not.toHaveBeenCalled();
  });

  it('creates a quote only for the selected active services', async () => {
    prismaMock.vehicle.findFirst.mockResolvedValue({ id: 'vehicle-id' });
    prismaMock.service.findMany.mockResolvedValue([
      { id: 'service-id', basePrice: 450 },
    ]);
    prismaMock.quoteRequest.create.mockResolvedValue({ id: 'quote-id' });

    await workflowService.createQuote('client-id', {
      vehicleId: 'vehicle-id',
      serviceIds: ['service-id'],
      description: 'Revisión general',
    });

    expect(prismaMock.service.findMany).toHaveBeenCalledWith({
      where: { id: { in: ['service-id'] }, active: true },
      select: { id: true, basePrice: true },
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
                service: { connect: { id: 'service-id' } },
              },
            ],
          },
        }),
      }),
    );
  });
});

import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PayPalService } from '../payments/paypal.service.js';
import { PrismaService } from '../database/prisma.service.js';
import { AppointmentsService } from './appointments.service.js';

describe('AppointmentsService', () => {
  const prismaMock = {
    $transaction: vi.fn(),
  };
  let appointmentsService: AppointmentsService;

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        AppointmentsService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: PayPalService, useValue: {} },
        { provide: NotificationsService, useValue: {} },
        { provide: ConfigService, useValue: {} },
      ],
    }).compile();
    appointmentsService = moduleRef.get(AppointmentsService);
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
});

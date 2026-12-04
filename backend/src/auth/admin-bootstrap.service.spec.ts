import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { UserRole } from '@prisma/client';
import { hash } from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service.js';
import { AdminBootstrapService } from './admin-bootstrap.service.js';

vi.mock('bcryptjs', () => ({
  hash: vi.fn().mockResolvedValue('stored-hash'),
}));

describe('AdminBootstrapService', () => {
  const prismaMock = {
    user: {
      create: vi.fn(),
      findUnique: vi.fn(),
    },
  };
  let bootstrapService: AdminBootstrapService;

  async function configureService(
    values: Record<string, string | undefined>,
  ): Promise<void> {
    const moduleRef = await Test.createTestingModule({
      providers: [
        AdminBootstrapService,
        {
          provide: ConfigService,
          useValue: { get: (key: string) => values[key] },
        },
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();
    bootstrapService = moduleRef.get(AdminBootstrapService);
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates a normalized administrator with a password hash', async () => {
    await configureService({
      ADMIN_BOOTSTRAP_EMAIL: ' Admin@Example.com ',
      ADMIN_BOOTSTRAP_PASSWORD: 'a-private-long-password',
    });
    prismaMock.user.findUnique.mockResolvedValue(null);

    await bootstrapService.onModuleInit();

    expect(hash).toHaveBeenCalledWith('a-private-long-password', 12);
    expect(prismaMock.user.create).toHaveBeenCalledWith({
      data: {
        email: 'admin@example.com',
        passwordHash: 'stored-hash',
        role: UserRole.ADMIN,
      },
    });
  });

  it('does not promote an existing client account', async () => {
    await configureService({
      ADMIN_BOOTSTRAP_EMAIL: 'client@example.com',
      ADMIN_BOOTSTRAP_PASSWORD: 'a-private-long-password',
    });
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'client-id',
      role: UserRole.CLIENT,
    });

    await expect(bootstrapService.onModuleInit()).rejects.toThrow(
      'no es administradora',
    );
    expect(prismaMock.user.create).not.toHaveBeenCalled();
    expect(hash).not.toHaveBeenCalled();
  });

  it('does nothing when bootstrap variables are absent', async () => {
    await configureService({});

    await bootstrapService.onModuleInit();

    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });
});

import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { UserRole } from '@prisma/client';
import { compare } from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '../database/prisma.service.js';
import { AuthService } from './auth.service.js';

vi.mock('bcryptjs', () => ({
  hash: vi.fn().mockResolvedValue('hashed-password'),
  compare: vi.fn().mockResolvedValue(true),
}));

describe('AuthService', () => {
  const prismaMock = {
    user: {
      create: vi.fn(),
      findUnique: vi.fn(),
    },
  };
  const jwtServiceMock = {
    signAsync: vi.fn().mockResolvedValue('signed-token'),
  };

  let authService: AuthService;

  beforeEach(async () => {
    vi.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: JwtService, useValue: jwtServiceMock },
      ],
    }).compile();

    authService = moduleRef.get(AuthService);
  });

  it('creates a normalized client account with a password hash', async () => {
    prismaMock.user.create.mockResolvedValue({
      id: 'user-id',
      email: 'client@example.com',
      passwordHash: 'hashed-password',
      role: UserRole.CLIENT,
    });

    const result = await authService.register(
      ' Client@Example.com ',
      'secure-password',
    );

    expect(prismaMock.user.create).toHaveBeenCalledWith({
      data: {
        email: 'client@example.com',
        passwordHash: 'hashed-password',
        role: UserRole.CLIENT,
      },
    });
    expect(result).toEqual({
      token: 'signed-token',
      user: {
        id: 'user-id',
        email: 'client@example.com',
        role: UserRole.CLIENT,
      },
    });
  });

  it('rejects credentials for an unknown account', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);

    await expect(
      authService.login('missing@example.com', 'secure-password'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects an incorrect password for an existing account', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-id',
      email: 'client@example.com',
      passwordHash: 'stored-hash',
      role: UserRole.CLIENT,
    });
    vi.mocked(compare).mockResolvedValueOnce(false);

    await expect(
      authService.login('client@example.com', 'incorrect-password'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects passwords that exceed bcrypt byte limits', async () => {
    await expect(
      authService.register('client@example.com', '🚗'.repeat(19)),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prismaMock.user.create).not.toHaveBeenCalled();
  });
});

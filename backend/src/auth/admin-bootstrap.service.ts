import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, UserRole } from '@prisma/client';
import { hash } from 'bcryptjs';
import { PrismaService } from '../database/prisma.service.js';

const BCRYPT_COST = 12;

@Injectable()
export class AdminBootstrapService implements OnModuleInit {
  private readonly logger = new Logger(AdminBootstrapService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
  ) {}

  async onModuleInit(): Promise<void> {
    const email = this.config
      .get<string>('ADMIN_BOOTSTRAP_EMAIL')
      ?.trim()
      .toLowerCase();
    const password = this.config.get<string>('ADMIN_BOOTSTRAP_PASSWORD');

    if (!email && !password) {
      return;
    }
    if (!email || !password) {
      throw new Error(
        'ADMIN_BOOTSTRAP_EMAIL y ADMIN_BOOTSTRAP_PASSWORD deben configurarse juntos.',
      );
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 191) {
      throw new Error('ADMIN_BOOTSTRAP_EMAIL no es válido.');
    }
    if (
      Buffer.byteLength(password, 'utf8') < 12 ||
      Buffer.byteLength(password, 'utf8') > 72
    ) {
      throw new Error(
        'ADMIN_BOOTSTRAP_PASSWORD debe tener entre 12 y 72 bytes.',
      );
    }

    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      if (existing.role !== UserRole.ADMIN) {
        throw new Error(
          'El correo de ADMIN_BOOTSTRAP_EMAIL ya pertenece a una cuenta que no es administradora; no se modificó.',
        );
      }

      this.logger.log('La cuenta administradora inicial ya existe; no se modificó.');
      return;
    }

    try {
      await this.prisma.user.create({
        data: {
          email,
          passwordHash: await hash(password, BCRYPT_COST),
          role: UserRole.ADMIN,
        },
      });
      this.logger.log('Se creó la cuenta administradora inicial.');
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const concurrentUser = await this.prisma.user.findUnique({
          where: { email },
        });
        if (concurrentUser?.role === UserRole.ADMIN) {
          this.logger.log(
            'La cuenta administradora inicial ya existe; no se modificó.',
          );
          return;
        }
      }

      throw error;
    }
  }
}

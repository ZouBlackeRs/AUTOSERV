import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AppointmentStatus,
  NotificationStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../database/prisma.service.js';

type OutboxWriter = Pick<Prisma.TransactionClient, 'notificationOutbox'>;

export interface QueuedEmail {
  eventKey: string;
  recipient: string;
  subject: string;
  textBody: string;
  availableAt?: Date;
  appointmentId?: string;
}

interface ResendError {
  message?: string;
}

@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private timer: NodeJS.Timeout | undefined;
  private processing = false;
  private missingConfigLogged = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.processNext().catch((error: unknown) => {
        this.logger.error(
          'Falló el ciclo de procesamiento del correo asíncrono.',
          error instanceof Error ? error.stack : String(error),
        );
      });
    }, 10_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async enqueue(
    writer: OutboxWriter,
    email: QueuedEmail,
  ): Promise<void> {
    await writer.notificationOutbox.upsert({
      where: { eventKey: email.eventKey },
      create: {
        ...email,
        availableAt: email.availableAt ?? new Date(),
      },
      update: {},
    });
  }

  private async processNext(): Promise<void> {
    if (this.processing) return;
    const apiKey = this.config.get<string>('RESEND_API_KEY');
    const from = this.config.get<string>('EMAIL_FROM');
    if (!apiKey || !from) {
      if (!this.missingConfigLogged) {
        this.logger.warn(
          'Correo pendiente: configura RESEND_API_KEY y EMAIL_FROM para activar el envío.',
        );
        this.missingConfigLogged = true;
      }
      return;
    }

    this.processing = true;
    try {
      const now = new Date();
      const staleLock = new Date(now.getTime() - 5 * 60_000);
      const candidate = await this.prisma.notificationOutbox.findFirst({
        where: {
          availableAt: { lte: now },
          OR: [
            { status: NotificationStatus.PENDING },
            {
              status: NotificationStatus.PROCESSING,
              lockedAt: { lt: staleLock },
            },
          ],
        },
        orderBy: [{ availableAt: 'asc' }, { createdAt: 'asc' }],
      });
      if (!candidate) return;

      const claimed = await this.prisma.notificationOutbox.updateMany({
        where: {
          id: candidate.id,
          status: candidate.status,
          lockedAt: candidate.lockedAt,
        },
        data: {
          status: NotificationStatus.PROCESSING,
          lockedAt: now,
          attempts: { increment: 1 },
        },
      });
      if (claimed.count !== 1) return;

      try {
        if (candidate.eventKey.startsWith('appointment:reminder:')) {
          const appointment = candidate.appointmentId
            ? await this.prisma.appointment.findUnique({
                where: { id: candidate.appointmentId },
                select: { id: true, startsAt: true, status: true },
              })
            : null;
          const expectedEventKey = appointment
            ? `appointment:reminder:${appointment.id}:${appointment.startsAt.toISOString()}`
            : '';
          if (
            !appointment ||
            appointment.status !== AppointmentStatus.CONFIRMED ||
            candidate.eventKey !== expectedEventKey
          ) {
            await this.prisma.notificationOutbox.update({
              where: { id: candidate.id },
              data: {
                status: NotificationStatus.FAILED,
                lockedAt: null,
                lastError:
                  'El recordatorio se descartó porque la cita fue cancelada o modificada.',
              },
            });
            return;
          }
        }
        await this.sendEmail(apiKey, from, candidate);
        await this.prisma.notificationOutbox.update({
          where: { id: candidate.id },
          data: {
            status: NotificationStatus.SENT,
            sentAt: new Date(),
            lockedAt: null,
            lastError: null,
          },
        });
      } catch (error) {
        const attempts = candidate.attempts + 1;
        const failed = attempts >= 5;
        const message =
          error instanceof Error ? error.message.slice(0, 1000) : String(error);
        await this.prisma.notificationOutbox.update({
          where: { id: candidate.id },
          data: {
            status: failed
              ? NotificationStatus.FAILED
              : NotificationStatus.PENDING,
            availableAt: new Date(
              Date.now() + Math.min(60 * 60_000, 30_000 * 2 ** attempts),
            ),
            lockedAt: null,
            lastError: message,
          },
        });
        this.logger.error(
          `No se pudo enviar el correo ${candidate.id} (intento ${attempts}).`,
          message,
        );
      }
    } finally {
      this.processing = false;
    }
  }

  private async sendEmail(
    apiKey: string,
    from: string,
    email: Pick<QueuedEmail, 'recipient' | 'subject' | 'textBody'>,
  ): Promise<void> {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [email.recipient],
        subject: email.subject,
        text: email.textBody,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return;

    let message = `Resend respondió HTTP ${response.status}.`;
    try {
      const result = (await response.json()) as ResendError;
      if (typeof result.message === 'string') message = result.message;
    } catch {
      // Keep the explicit HTTP error if the provider did not return JSON.
    }
    throw new Error(message);
  }
}

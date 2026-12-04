import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { PrismaService } from '../database/prisma.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import { RolesGuard } from '../auth/roles.guard.js';
import { DatabaseModule } from '../database/database.module.js';
import { WorkflowModule } from './workflow.module.js';

describe('WorkflowModule', () => {
  it('resolves role guards with the authentication module dependencies', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ JWT_SECRET: 'test-jwt-secret' })],
        }),
        DatabaseModule,
        AuthModule,
        WorkflowModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    expect(
      moduleRef.select(WorkflowModule).get(JwtAuthGuard),
    ).toBeInstanceOf(JwtAuthGuard);
    expect(moduleRef.select(WorkflowModule).get(RolesGuard)).toBeInstanceOf(
      RolesGuard,
    );

    await moduleRef.close();
  });
});

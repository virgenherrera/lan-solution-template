import { Module } from '@nestjs/common';
import { StderrLog } from './log/stderr-log.service.js';
import { HealthController } from './health/health.controller.js';
import { VectorsModule } from './vectors/vectors.module.js';

@Module({
  imports: [VectorsModule],
  controllers: [HealthController],
  providers: [StderrLog],
})
export class AppModule {}

import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';
import { VectorsModule } from './vectors/vectors.module.js';

@Module({
  imports: [VectorsModule],
  controllers: [HealthController],
  providers: [],
})
export class AppModule {}

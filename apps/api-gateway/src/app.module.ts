import { Module } from '@nestjs/common';
import { HealthController } from './health/health.controller.js';
import { VectorsController } from './vectors/vectors.controller.js';

@Module({
  imports: [],
  controllers: [HealthController, VectorsController],
  providers: [],
})
export class AppModule {}

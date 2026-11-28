// Spike entrypoint: the unmodified gateway AppModule + DI probe + ServeBlob (only when assets are embedded).
import { Module } from '@nestjs/common';
import { NestFactory, RouterModule } from '@nestjs/core';
import { AppModule } from '../../../../apps/api-gateway/src/app.module.js';
import { DiProbeModule } from './di-probe/di-probe.js';
import { ServeBlobModule } from './serve-blob/serve-blob.module.js';
import { ServeBlobProvider } from './serve-blob/serve-blob.provider.js';

@Module({
  imports: [
    AppModule,
    DiProbeModule,
    RouterModule.register([
      { path: 'api', module: AppModule },
      { path: 'api', module: DiProbeModule },
    ]),
    ...ServeBlobModule.register(),
  ],
})
class SpikeRootModule {}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(SpikeRootModule);
  await app.listen(Number(process.env['PORT'] ?? 41000), '127.0.0.1');
  console.error(`spike-ready assets=${ServeBlobProvider.assets.size}`);
}
await bootstrap();

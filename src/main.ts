import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { AppConfigService } from './config/app-config.service';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));

  // The UI is deployed on another origin and there is no sign-in, so any origin is fine.
  // CORS would not stop non-browser callers anyway; the rate limit is the real control.
  app.enableCors({ origin: true });

  // Lets LangSmithTracing flush batched traces on shutdown.
  app.enableShutdownHooks();

  const config = app.get(AppConfigService);

  // A hop count, not `true`: X-Forwarded-For is client-supplied. See TRUST_PROXY_HOPS.
  app.set('trust proxy', config.trustProxyHops);

  // 0.0.0.0, not loopback: inside a container 127.0.0.1 is unreachable from the port mapping.
  await app.listen(config.port, '0.0.0.0');
}
void bootstrap();

import { Module } from '@nestjs/common';
import { ConfigModule } from '../../config/config.module';
import { McpHostService } from './mcp-host.service';

@Module({
  imports: [ConfigModule],
  providers: [McpHostService],
  exports: [McpHostService],
})
export class McpModule {}

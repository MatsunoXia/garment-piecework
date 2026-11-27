import { Global, Module } from '@nestjs/common';

import { PrismaService } from './prisma.service.js';
import { SchemaCapabilitiesService } from './schema-capabilities.service.js';

@Global()
@Module({
  providers: [PrismaService, SchemaCapabilitiesService],
  exports: [PrismaService, SchemaCapabilitiesService],
})
export class PrismaModule {}

import { Module } from '@nestjs/common';

import { ProcessGroupsController } from './process-groups.controller.js';
import { ProcessGroupsService } from './process-groups.service.js';

@Module({
  controllers: [ProcessGroupsController],
  providers: [ProcessGroupsService],
})
export class ProcessGroupsModule {}

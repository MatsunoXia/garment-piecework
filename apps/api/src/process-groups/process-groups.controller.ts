import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Put,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import {
  CreateProcessGroupDto,
  UpdateProcessGroupDto,
} from './dto/process-group.dto.js';
import { ProcessGroupsService } from './process-groups.service.js';

@ApiTags('工序分组')
@Controller('process-groups')
@UseGuards(JwtAuthGuard)
@Roles('admin')
@ApiBearerAuth()
export class ProcessGroupsController {
  constructor(private readonly service: ProcessGroupsService) {}

  @Get()
  @ApiOperation({ summary: '工序分组列表（公司级，含引用数量）' })
  list(@CurrentUser() user: AuthUser) {
    return this.service.list(user);
  }

  @Post()
  @ApiOperation({ summary: '创建工序分组' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateProcessGroupDto) {
    return this.service.create(user, dto);
  }

  @Put(':id')
  @ApiOperation({ summary: '修改工序分组' })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateProcessGroupDto,
  ) {
    return this.service.update(user, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: '删除工序分组（先解除工序关联，工序保留）' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.remove(user, id);
  }
}

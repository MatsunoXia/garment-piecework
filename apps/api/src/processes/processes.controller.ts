import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import type { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { Roles } from '../common/decorators/roles.decorator.js';
import {
  ApplyProcessTemplateDto,
  AssignProcessGroupDto,
  BatchCreateProcessesDto,
  BatchProcessTextDto,
  ChangePriceDto,
  CreateProcessTemplateDto,
  CreateStyleProcessDto,
  ReorderProcessesDto,
  UpdateProcessTemplateDto,
  UpdateStyleProcessDto,
} from './dto/process.dto.js';
import { ProcessesService } from './processes.service.js';

@ApiTags('工序与工价')
@Controller()
@UseGuards(JwtAuthGuard)
@Roles('admin')
@ApiBearerAuth()
export class ProcessesController {
  constructor(private readonly service: ProcessesService) {}

  @Get('styles/:styleId/processes')
  @ApiOperation({ summary: '款式工序列表' })
  list(@CurrentUser() user: AuthUser, @Param('styleId') styleId: string) {
    return this.service.listStyleProcesses(user, styleId);
  }

  @Post('styles/:styleId/processes')
  @ApiOperation({ summary: '款式新增工序' })
  create(
    @CurrentUser() user: AuthUser,
    @Param('styleId') styleId: string,
    @Body() dto: CreateStyleProcessDto,
  ) {
    return this.service.createStyleProcess(user, styleId, dto);
  }

  @Post('styles/:styleId/processes/batch/preview')
  @ApiOperation({ summary: '工序文本批量解析预览（不写库）' })
  previewBatch(
    @CurrentUser() user: AuthUser,
    @Param('styleId') styleId: string,
    @Body() dto: BatchProcessTextDto,
  ) {
    return this.service.previewBatchProcesses(user, styleId, dto.text);
  }

  @Post('styles/:styleId/processes/batch')
  @ApiOperation({ summary: '批量保存工序（使用预览返回的 items）' })
  createBatch(
    @CurrentUser() user: AuthUser,
    @Param('styleId') styleId: string,
    @Body() dto: BatchCreateProcessesDto,
  ) {
    return this.service.createProcessesBatch(user, styleId, dto.items);
  }

  @Put('styles/:styleId/processes/reorder')
  @ApiOperation({ summary: '批量调整工序顺序' })
  reorder(
    @CurrentUser() user: AuthUser,
    @Param('styleId') styleId: string,
    @Body() dto: ReorderProcessesDto,
  ) {
    return this.service.reorderProcesses(user, styleId, dto.items);
  }

  @Post('styles/:styleId/processes/apply-template')
  @ApiOperation({ summary: '给已有款式套用工序模板（跳过同名）' })
  applyTemplate(
    @CurrentUser() user: AuthUser,
    @Param('styleId') styleId: string,
    @Body() dto: ApplyProcessTemplateDto,
  ) {
    return this.service.applyTemplate(user, styleId, dto.templateId);
  }

  @Put('processes/:id')
  @ApiOperation({ summary: '修改工序名称 / 分组 / 排序' })
  update(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateStyleProcessDto,
  ) {
    return this.service.updateStyleProcess(user, id, dto);
  }

  @Put('processes/:id/group')
  @ApiOperation({ summary: '设置 / 取消工序分组（groupId 为空表示取消）' })
  assignGroup(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: AssignProcessGroupDto,
  ) {
    return this.service.assignProcessGroup(user, id, dto.groupId ?? null);
  }

  @Post('processes/:id/change-price')
  @ApiOperation({ summary: '修改工价（只影响未结算工资；已结算金额不变）' })
  changePrice(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ChangePriceDto,
  ) {
    return this.service.changePrice(user, id, dto);
  }

  @Delete('processes/:id')
  @ApiOperation({ summary: '删除工序（有报工历史后禁止删除）' })
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.deleteStyleProcess(user, id);
  }

  @Get('process-templates')
  @ApiOperation({ summary: '工序模板列表（含明细）' })
  templates(@CurrentUser() user: AuthUser) {
    return this.service.listTemplates(user);
  }

  @Post('process-templates')
  @ApiOperation({ summary: '创建工序模板' })
  createTemplate(
    @CurrentUser() user: AuthUser,
    @Body() dto: CreateProcessTemplateDto,
  ) {
    return this.service.createTemplate(user, dto);
  }

  @Put('process-templates/:id')
  @ApiOperation({ summary: '修改工序模板' })
  updateTemplate(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateProcessTemplateDto,
  ) {
    return this.service.updateTemplate(user, id, dto);
  }

  @Delete('process-templates/:id')
  @ApiOperation({ summary: '删除工序模板' })
  deleteTemplate(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.deleteTemplate(user, id);
  }
}

import { HttpStatus, Injectable } from '@nestjs/common';

import { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { AccessService } from '../common/auth/access.service.js';
import { BusinessException } from '../common/http/business.exception.js';
import { OperationLogService } from '../common/logging/operation-log.service.js';
import { formatUnitPrice, toDecimal } from '../common/utils/money.js';
import { newId } from '../common/utils/token.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SchemaCapabilitiesService } from '../prisma/schema-capabilities.service.js';
import {
  BatchProcessItemDto,
  ChangePriceDto,
  CreateProcessTemplateDto,
  CreateStyleProcessDto,
  ReorderProcessesDto,
  TemplateItemDto,
  UpdateProcessTemplateDto,
  UpdateStyleProcessDto,
} from './dto/process.dto.js';
import { parseProcessText } from './process-text.parser.js';

const PRICE_SETTLED_WARNING =
  '该款已有结算记录。已结算工资保持不变，未结算工资按新工价计算。';

@Injectable()
export class ProcessesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly capabilities: SchemaCapabilitiesService,
    private readonly operationLog: OperationLogService,
  ) {}

  private priceView(unitPrice: Prisma.Decimal | null) {
    if (unitPrice === null) {
      return {
        unitPrice: null,
        priceStatus: 'unpriced' as const,
        isZeroPrice: false,
        isUnpriced: true,
      };
    }

    return {
      unitPrice: formatUnitPrice(unitPrice),
      priceStatus: unitPrice.equals(0)
        ? ('zero' as const)
        : ('priced' as const),
      isZeroPrice: unitPrice.equals(0),
      isUnpriced: false,
    };
  }

  private async assertNullablePriceAllowed(hasUnpriced: boolean): Promise<void> {
    if (!hasUnpriced) return;
    const capabilities = await this.capabilities.get();
    if (!capabilities.nullableProcessPrice) {
      throw new BusinessException(
        'PRICE_NULL_MIGRATION_REQUIRED',
        '当前数据库尚未允许工序单价为空，需先执行迁移 0002 后才能保存“暂未定价”工序',
        HttpStatus.CONFLICT,
      );
    }
  }

  async listStyleProcesses(user: AuthUser, styleId: string) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.access.getStyleOrThrow(admin.companyId, styleId);

    const processes = await this.prisma.style_processes.findMany({
      where: { company_id: admin.companyId, style_id: style.id },
      select: {
        id: true,
        name: true,
        group_name: true,
        unit_price: true,
        sort_order: true,
        has_reported: true,
      },
      orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }],
    });

    return {
      style,
      items: processes.map((process) => ({
        id: process.id,
        name: process.name,
        groupName: process.group_name,
        ...this.priceView(process.unit_price),
        sortOrder: process.sort_order,
        hasReported: process.has_reported,
      })),
      unpricedCount: processes.filter((process) => process.unit_price === null)
        .length,
    };
  }

  async createStyleProcess(
    user: AuthUser,
    styleId: string,
    dto: CreateStyleProcessDto,
  ) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.access.assertStyleProduction(
      admin.companyId,
      styleId,
    );
    const name = dto.name.trim();

    const duplicate = await this.prisma.style_processes.findFirst({
      where: {
        company_id: admin.companyId,
        style_id: style.id,
        name,
      },
      select: { id: true },
    });

    if (duplicate) {
      throw BusinessException.conflict(
        'STYLE_PROCESS_NAME_EXISTS',
        '同一款式内工序名称不能重复',
      );
    }

    const unitPrice =
      dto.unitPrice === undefined || dto.unitPrice === ''
        ? null
        : toDecimal(dto.unitPrice);

    if (unitPrice?.isNegative()) {
      throw BusinessException.badRequest(
        'INVALID_UNIT_PRICE',
        '工序单价不能为负数',
      );
    }

    await this.assertNullablePriceAllowed(unitPrice === null);

    const maxSort = await this.prisma.style_processes.aggregate({
      where: { company_id: admin.companyId, style_id: style.id },
      _max: { sort_order: true },
    });

    const id = newId();
    const priceText = unitPrice ? unitPrice.toFixed(3) : '未定价';

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.style_processes.create({
          data: {
            id,
            company_id: admin.companyId,
            style_id: style.id,
            name,
            group_name: dto.groupName?.trim() || null,
            unit_price: unitPrice,
            sort_order: dto.sortOrder ?? (maxSort._max.sort_order ?? 0) + 1,
          },
        });

        await this.operationLog.record(
          {
            companyId: admin.companyId,
            operatorType: 'admin',
            operatorId: admin.id,
            actionType: 'style_process.create',
            targetType: 'style_process',
            targetId: id,
            summary: `款式 ${style.name} 新增工序：${name}，单价 ${priceText}`,
            detail: {
              styleId: style.id,
              name,
              unitPrice: unitPrice ? unitPrice.toFixed(3) : null,
              priceStatus: unitPrice === null ? 'unpriced' : 'priced',
            },
          },
          tx,
        );
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        (error as { code?: string }).code === 'P2011'
      ) {
        throw new BusinessException(
          'PRICE_NULL_MIGRATION_REQUIRED',
          '当前数据库尚未允许工序单价为空，需先执行迁移 0002 后才能保存“暂未定价”工序',
          HttpStatus.CONFLICT,
        );
      }
      throw error;
    }

    return {
      id,
      name,
      unitPrice: unitPrice ? unitPrice.toFixed(3) : null,
      priceStatus: unitPrice === null ? 'unpriced' : unitPrice.equals(0) ? 'zero' : 'priced',
      isZeroPrice: unitPrice?.equals(0) ?? false,
      isUnpriced: unitPrice === null,
      warning:
        unitPrice === null
          ? '该工序暂未定价，款式完成前必须补录工价（可以为 0）'
          : unitPrice.equals(0)
            ? '工序单价为 0，请确认这是明确的零工价'
            : undefined,
    };
  }

  async updateStyleProcess(
    user: AuthUser,
    processId: string,
    dto: UpdateStyleProcessDto,
  ) {
    const admin = await this.access.requireAdmin(user);

    const process = await this.prisma.style_processes.findFirst({
      where: { id: processId, company_id: admin.companyId },
      select: {
        id: true,
        name: true,
        group_name: true,
        sort_order: true,
        unit_price: true,
        style_id: true,
        styles: { select: { name: true, status: true } },
      },
    });

    if (!process) {
      throw BusinessException.notFound(
        'STYLE_PROCESS_NOT_FOUND',
        '工序不存在',
      );
    }

    if (dto.name !== undefined && process.styles.status !== 'production') {
      throw BusinessException.conflict(
        'STYLE_NOT_PRODUCTION',
        '款式已完成或已结算，不能修改工序名称等生产配置（工价仍可修改）',
      );
    }

    if (dto.name !== undefined) {
      const name = dto.name.trim();
      const duplicate = await this.prisma.style_processes.findFirst({
        where: {
          company_id: admin.companyId,
          style_id: process.style_id,
          name,
          id: { not: process.id },
        },
        select: { id: true },
      });

      if (duplicate) {
        throw BusinessException.conflict(
          'STYLE_PROCESS_NAME_EXISTS',
          '同一款式内工序名称不能重复',
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.style_processes.update({
        where: { id: process.id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.groupName !== undefined
            ? { group_name: dto.groupName.trim() || null }
            : {}),
          ...(dto.sortOrder !== undefined ? { sort_order: dto.sortOrder } : {}),
          updated_at: new Date(),
        },
      });

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'style_process.update',
          targetType: 'style_process',
          targetId: process.id,
          summary: `修改工序：${process.styles.name} · ${process.name}`,
          detail: {
            before: {
              name: process.name,
              groupName: process.group_name,
              sortOrder: process.sort_order,
            },
            after: {
              name: dto.name !== undefined ? dto.name.trim() : null,
              groupName:
                dto.groupName !== undefined
                  ? dto.groupName.trim() || null
                  : null,
              sortOrder: dto.sortOrder ?? null,
            },
          },
        },
        tx,
      );
    });

    return { message: '工序已更新' };
  }

  /**
   * 修改工价：同一个款式同一个工序始终只有一套当前有效工价。
   * 只影响未结算工资；已结算金额保持不变，不执行任何结算重算。
   */
  async changePrice(
    user: AuthUser,
    processId: string,
    dto: ChangePriceDto,
  ) {
    const admin = await this.access.requireAdmin(user);

    const process = await this.prisma.style_processes.findFirst({
      where: { id: processId, company_id: admin.companyId },
      select: {
        id: true,
        name: true,
        unit_price: true,
        style_id: true,
        styles: { select: { id: true, name: true, style_no: true, status: true } },
      },
    });

    if (!process) {
      throw BusinessException.notFound(
        'STYLE_PROCESS_NOT_FOUND',
        '工序不存在',
      );
    }

    const nextPrice = toDecimal(dto.unitPrice);
    if (nextPrice.isNegative()) {
      throw BusinessException.badRequest(
        'INVALID_UNIT_PRICE',
        '工价不能为负数',
      );
    }

    if (process.styles.status === 'settled' || process.styles.status === 'archived') {
      throw BusinessException.conflict(
        'PRICE_CHANGE_LOCKED',
        '已结算或已归档的款式不允许修改工价',
      );
    }

    if (process.unit_price && nextPrice.equals(process.unit_price)) {
      return { message: '工价未发生变化', unitPrice: formatUnitPrice(nextPrice) };
    }

    const settlementCount = await this.prisma.settlements.count({
      where: {
        company_id: admin.companyId,
        style_id: process.style_id,
      },
    });

    const before = process.unit_price
      ? formatUnitPrice(process.unit_price)
      : null;

    await this.prisma.$transaction(async (tx) => {
      await tx.style_processes.update({
        where: { id: process.id },
        data: { unit_price: nextPrice, updated_at: new Date() },
      });

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'style_process.change_price',
          targetType: 'style_process',
          targetId: process.id,
          summary: `修改工价：${process.styles.name}（${process.styles.style_no}）· ${process.name}，${before ?? '未定价'} → ${formatUnitPrice(nextPrice)}`,
          detail: {
            before,
            after: formatUnitPrice(nextPrice),
            reason: dto.reason ?? null,
            settledCount: settlementCount,
            settlementPolicy: 'settled_amount_unchanged',
            styleStatus: process.styles.status,
          },
        },
        tx,
      );
    });

    return {
      unitPrice: formatUnitPrice(nextPrice),
      before,
      affectedSettlements: 0,
      affectedEmployees: [] as string[],
      warning: settlementCount > 0 ? PRICE_SETTLED_WARNING : undefined,
      message:
        '工价已更新。未结算工资按新工价计算，已结算工资保持不变。',
    };
  }

  async deleteStyleProcess(user: AuthUser, processId: string) {
    const admin = await this.access.requireAdmin(user);

    const process = await this.prisma.style_processes.findFirst({
      where: { id: processId, company_id: admin.companyId },
      select: {
        id: true,
        name: true,
        has_reported: true,
        style_id: true,
        styles: { select: { name: true, status: true } },
      },
    });

    if (!process) {
      throw BusinessException.notFound('STYLE_PROCESS_NOT_FOUND', '工序不存在');
    }

    if (process.styles.status !== 'production') {
      throw BusinessException.conflict(
        'STYLE_NOT_PRODUCTION',
        '款式已完成或已结算，不能删除工序',
      );
    }

    if (process.has_reported) {
      throw BusinessException.conflict(
        'DELETE_FORBIDDEN',
        '该工序已经产生报工历史，永久禁止删除',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.style_processes.delete({ where: { id: process.id } });

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'style_process.delete',
          targetType: 'style_process',
          targetId: process.id,
          summary: `删除工序：${process.styles.name} · ${process.name}`,
        },
        tx,
      );
    });

    return { message: '工序已删除' };
  }

  async previewBatchProcesses(
    user: AuthUser,
    styleId: string,
    text: string,
  ) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.access.getStyleOrThrow(admin.companyId, styleId);

    const parsed = parseProcessText(text);
    const existing = await this.prisma.style_processes.findMany({
      where: { company_id: admin.companyId, style_id: style.id },
      select: { name: true },
    });
    const existingNames = new Set(existing.map((item) => item.name));

    const items = parsed.items.map((item) => ({
      lineNo: item.lineNo,
      name: item.name,
      unitPrice: item.unitPrice,
      priceStatus:
        item.unitPrice === null
          ? 'unpriced'
          : Number(item.unitPrice) === 0
            ? 'zero'
            : 'priced',
      exists: existingNames.has(item.name),
    }));

    const errors = [
      ...parsed.errors,
      ...items
        .filter((item) => item.exists)
        .map((item) => ({
          lineNo: item.lineNo,
          raw: '',
          message: `该款式已存在工序：${item.name}`,
        })),
    ];

    return {
      style: { id: style.id, name: style.name, status: style.status },
      items,
      errors,
      total: items.length,
      unpricedCount: items.filter((item) => item.priceStatus === 'unpriced')
        .length,
      canSave: errors.length === 0 && items.length > 0,
    };
  }

  async createProcessesBatch(
    user: AuthUser,
    styleId: string,
    items: BatchProcessItemDto[],
  ) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.access.assertStyleProduction(
      admin.companyId,
      styleId,
    );

    if (items.length === 0) {
      throw BusinessException.badRequest('EMPTY_PROCESS_BATCH', '没有可保存的工序');
    }

    if (items.length > 200) {
      throw BusinessException.badRequest(
        'PROCESS_BATCH_TOO_LARGE',
        '单次最多保存 200 道工序',
      );
    }

    const normalized = items.map((item) => ({
      name: item.name.trim(),
      unitPrice:
        item.unitPrice === undefined || item.unitPrice === null || item.unitPrice === ''
          ? null
          : toDecimal(item.unitPrice),
    }));

    if (normalized.some((item) => !item.name)) {
      throw BusinessException.badRequest('INVALID_PROCESS_NAME', '工序名称不能为空');
    }

    const seen = new Set<string>();
    for (const item of normalized) {
      if (seen.has(item.name)) {
        throw BusinessException.conflict(
          'STYLE_PROCESS_NAME_EXISTS',
          `工序名称重复：${item.name}`,
        );
      }
      seen.add(item.name);
    }

    const existing = await this.prisma.style_processes.findMany({
      where: { company_id: admin.companyId, style_id: style.id },
      select: { name: true },
    });
    const existingNames = new Set(existing.map((item) => item.name));
    const duplicate = normalized.find((item) => existingNames.has(item.name));
    if (duplicate) {
      throw BusinessException.conflict(
        'STYLE_PROCESS_NAME_EXISTS',
        `该款式已存在工序：${duplicate.name}`,
      );
    }

    await this.assertNullablePriceAllowed(
      normalized.some((item) => item.unitPrice === null),
    );

    for (const item of normalized) {
      if (item.unitPrice?.isNegative()) {
        throw BusinessException.badRequest(
          'INVALID_UNIT_PRICE',
          '工序单价不能为负数',
        );
      }
    }

    const maxSort = await this.prisma.style_processes.aggregate({
      where: { company_id: admin.companyId, style_id: style.id },
      _max: { sort_order: true },
    });
    const startSort = (maxSort._max.sort_order ?? 0) + 1;

    await this.prisma.$transaction(async (tx) => {
      await tx.style_processes.createMany({
        data: normalized.map((item, index) => ({
          id: newId(),
          company_id: admin.companyId,
          style_id: style.id,
          name: item.name,
          unit_price: item.unitPrice,
          sort_order: startSort + index,
          has_reported: false,
        })),
      });

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'style_process.batch_create',
          targetType: 'style',
          targetId: style.id,
          summary: `款式 ${style.name} 批量新增 ${normalized.length} 道工序`,
          detail: {
            items: normalized.map((item) => ({
              name: item.name,
              unitPrice: item.unitPrice ? item.unitPrice.toFixed(3) : null,
            })),
            unpricedCount: normalized.filter((item) => item.unitPrice === null)
              .length,
          },
        },
        tx,
      );
    });

    return {
      count: normalized.length,
      unpricedCount: normalized.filter((item) => item.unitPrice === null).length,
      message: `已保存 ${normalized.length} 道工序`,
    };
  }

  async reorderProcesses(
    user: AuthUser,
    styleId: string,
    items: Array<{ id: string; sortOrder: number }>,
  ) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.access.assertStyleProduction(
      admin.companyId,
      styleId,
    );

    const ids = items.map((item) => item.id);
    if (new Set(ids).size !== ids.length) {
      throw BusinessException.badRequest('DUPLICATE_PROCESS_ID', '工序排序中存在重复项');
    }

    const owned = await this.prisma.style_processes.findMany({
      where: {
        company_id: admin.companyId,
        style_id: style.id,
        id: { in: ids },
      },
      select: { id: true },
    });

    if (owned.length !== ids.length) {
      throw BusinessException.badRequest(
        'PROCESS_NOT_IN_STYLE',
        '存在不属于当前款式的工序',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      for (const item of items) {
        await tx.style_processes.update({
          where: { id: item.id },
          data: { sort_order: item.sortOrder, updated_at: new Date() },
        });
      }

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'style_process.reorder',
          targetType: 'style',
          targetId: style.id,
          summary: `调整款式 ${style.name} 工序排序`,
          detail: { items },
        },
        tx,
      );
    });

    return { message: '工序顺序已更新' };
  }

  async applyTemplate(
    user: AuthUser,
    styleId: string,
    templateId: string,
  ) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.access.assertStyleProduction(
      admin.companyId,
      styleId,
    );

    const template = await this.prisma.process_templates.findFirst({
      where: { id: templateId, company_id: admin.companyId },
      select: {
        id: true,
        name: true,
        process_template_items: {
          select: { name: true, group_name: true, sort_order: true },
          orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }],
        },
      },
    });

    if (!template) {
      throw BusinessException.notFound('PROCESS_TEMPLATE_NOT_FOUND', '工序模板不存在');
    }

    const existing = await this.prisma.style_processes.findMany({
      where: { company_id: admin.companyId, style_id: style.id },
      select: { name: true },
    });
    const existingNames = new Set(existing.map((item) => item.name));

    const missing = template.process_template_items.filter(
      (item) => !existingNames.has(item.name),
    );

    if (missing.length === 0) {
      return { added: 0, skipped: template.process_template_items.length, message: '模板工序已全部存在' };
    }

    const capabilities = await this.capabilities.get();
    const unitPrice = capabilities.nullableProcessPrice ? null : toDecimal('0');

    const maxSort = await this.prisma.style_processes.aggregate({
      where: { company_id: admin.companyId, style_id: style.id },
      _max: { sort_order: true },
    });
    const startSort = (maxSort._max.sort_order ?? 0) + 1;

    await this.prisma.$transaction(async (tx) => {
      await tx.style_processes.createMany({
        data: missing.map((item, index) => ({
          id: newId(),
          company_id: admin.companyId,
          style_id: style.id,
          name: item.name,
          group_name: item.group_name,
          unit_price: unitPrice,
          sort_order: startSort + index,
          has_reported: false,
        })),
      });

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'style_process.apply_template',
          targetType: 'style',
          targetId: style.id,
          summary: `款式 ${style.name} 套用模板 ${template.name}，新增 ${missing.length} 道工序`,
          detail: {
            templateId: template.id,
            added: missing.map((item) => item.name),
            skipped: template.process_template_items.length - missing.length,
            unitPrice: unitPrice ? unitPrice.toFixed(3) : null,
          },
        },
        tx,
      );
    });

    return {
      added: missing.length,
      skipped: template.process_template_items.length - missing.length,
      unpricedCount: unitPrice === null ? missing.length : 0,
      message: `已新增 ${missing.length} 道工序`,
    };
  }

  async assignProcessGroup(
    user: AuthUser,
    processId: string,
    groupId: string | null,
  ) {
    const admin = await this.access.requireAdmin(user);
    const capabilities = await this.capabilities.get();

    if (!capabilities.processGroups || !capabilities.processGroupColumn) {
      throw new BusinessException(
        'PROCESS_GROUP_MIGRATION_REQUIRED',
        '工序分组功能需要先执行迁移 0002',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const process = await this.prisma.style_processes.findFirst({
      where: { id: processId, company_id: admin.companyId },
      select: {
        id: true,
        name: true,
        style_id: true,
        styles: { select: { status: true } },
      },
    });

    if (!process) {
      throw BusinessException.notFound('STYLE_PROCESS_NOT_FOUND', '工序不存在');
    }

    if (process.styles.status !== 'production') {
      throw BusinessException.conflict(
        'STYLE_NOT_PRODUCTION',
        '只有生产中的款式可以调整工序分组',
      );
    }

    let groupName: string | null = null;

    if (groupId) {
      const groups = await this.prisma.$queryRaw<Array<{ name: string }>>(
        Prisma.sql`
          SELECT name FROM process_groups
          WHERE company_id = ${admin.companyId}::uuid AND id = ${groupId}::uuid
          LIMIT 1
        `,
      );
      if (!groups[0]) {
        throw BusinessException.notFound('PROCESS_GROUP_NOT_FOUND', '工序分组不存在');
      }
      groupName = groups[0].name;
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`
          UPDATE style_processes
          SET group_id = ${groupId}::uuid,
              group_name = ${groupName},
              updated_at = now()
          WHERE company_id = ${admin.companyId}::uuid
            AND id = ${process.id}::uuid
        `,
      );

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'style_process.assign_group',
          targetType: 'style_process',
          targetId: process.id,
          summary: `设置工序 ${process.name} 分组为 ${groupName ?? '未分组'}`,
          detail: { groupId, groupName },
        },
        tx,
      );
    });

    return { message: groupName ? `已归入分组：${groupName}` : '已取消分组' };
  }

  async listTemplates(user: AuthUser) {
    const admin = await this.access.requireAdmin(user);

    const rows = await this.prisma.process_templates.findMany({
      where: { company_id: admin.companyId },
      select: {
        id: true,
        name: true,
        remark: true,
        created_at: true,
        process_template_items: {
          select: {
            id: true,
            name: true,
            group_name: true,
            sort_order: true,
          },
          orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }],
        },
      },
      orderBy: { created_at: 'desc' },
    });

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      remark: row.remark,
      createdAt: row.created_at,
      items: row.process_template_items.map((item) => ({
        id: item.id,
        name: item.name,
        groupName: item.group_name,
        sortOrder: item.sort_order,
      })),
    }));
  }

  private normalizeTemplateItems(items: TemplateItemDto[]) {
    const seen = new Set<string>();

    return items.map((item, index) => {
      const name = item.name.trim();
      if (seen.has(name)) {
        throw BusinessException.badRequest(
          'TEMPLATE_ITEM_DUPLICATED',
          `模板内工序名称不能重复：${name}`,
        );
      }
      seen.add(name);

      return {
        name,
        groupName: item.groupName?.trim() || null,
        sortOrder: item.sortOrder ?? index,
      };
    });
  }

  async createTemplate(user: AuthUser, dto: CreateProcessTemplateDto) {
    const admin = await this.access.requireAdmin(user);
    const name = dto.name.trim();
    const items = this.normalizeTemplateItems(dto.items);

    const duplicate = await this.prisma.process_templates.findFirst({
      where: { company_id: admin.companyId, name },
      select: { id: true },
    });

    if (duplicate) {
      throw BusinessException.conflict(
        'TEMPLATE_NAME_EXISTS',
        '同一公司内工序模板名称不能重复',
      );
    }

    const templateId = newId();

    await this.prisma.$transaction(async (tx) => {
      await tx.process_templates.create({
        data: {
          id: templateId,
          company_id: admin.companyId,
          name,
          remark: dto.remark?.trim() || null,
        },
      });

      if (items.length > 0) {
        await tx.process_template_items.createMany({
          data: items.map((item) => ({
            id: newId(),
            company_id: admin.companyId,
            template_id: templateId,
            name: item.name,
            group_name: item.groupName,
            sort_order: item.sortOrder,
          })),
        });
      }

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'process_template.create',
          targetType: 'process_template',
          targetId: templateId,
          summary: `创建工序模板：${name}（${items.length} 道工序）`,
          detail: { items: items.map((item) => item.name) },
        },
        tx,
      );
    });

    return { id: templateId, name, itemCount: items.length };
  }

  async updateTemplate(
    user: AuthUser,
    templateId: string,
    dto: UpdateProcessTemplateDto,
  ) {
    const admin = await this.access.requireAdmin(user);

    const template = await this.prisma.process_templates.findFirst({
      where: { id: templateId, company_id: admin.companyId },
      select: { id: true, name: true, remark: true },
    });

    if (!template) {
      throw BusinessException.notFound(
        'PROCESS_TEMPLATE_NOT_FOUND',
        '工序模板不存在',
      );
    }

    const items =
      dto.items !== undefined ? this.normalizeTemplateItems(dto.items) : null;

    await this.prisma.$transaction(async (tx) => {
      await tx.process_templates.update({
        where: { id: template.id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.remark !== undefined
            ? { remark: dto.remark.trim() || null }
            : {}),
          updated_at: new Date(),
        },
      });

      if (items) {
        await tx.process_template_items.deleteMany({
          where: { company_id: admin.companyId, template_id: template.id },
        });

        if (items.length > 0) {
          await tx.process_template_items.createMany({
            data: items.map((item) => ({
              id: newId(),
              company_id: admin.companyId,
              template_id: template.id,
              name: item.name,
              group_name: item.groupName,
              sort_order: item.sortOrder,
            })),
          });
        }
      }

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'process_template.update',
          targetType: 'process_template',
          targetId: template.id,
          summary: `修改工序模板：${template.name}`,
          detail: items ? { items: items.map((item) => item.name) } : undefined,
        },
        tx,
      );
    });

    return { message: '工序模板已更新' };
  }

  async deleteTemplate(user: AuthUser, templateId: string) {
    const admin = await this.access.requireAdmin(user);

    const template = await this.prisma.process_templates.findFirst({
      where: { id: templateId, company_id: admin.companyId },
      select: { id: true, name: true },
    });

    if (!template) {
      throw BusinessException.notFound(
        'PROCESS_TEMPLATE_NOT_FOUND',
        '工序模板不存在',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.process_template_items.deleteMany({
        where: { company_id: admin.companyId, template_id: template.id },
      });
      await tx.process_templates.delete({ where: { id: template.id } });

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'process_template.delete',
          targetType: 'process_template',
          targetId: template.id,
          summary: `删除工序模板：${template.name}`,
        },
        tx,
      );
    });

    return { message: '工序模板已删除' };
  }
}

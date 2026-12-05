import { Injectable } from '@nestjs/common';

import { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { AccessService } from '../common/auth/access.service.js';
import { pageResult } from '../common/dto/pagination.dto.js';
import { BusinessException } from '../common/http/business.exception.js';
import { OperationLogService } from '../common/logging/operation-log.service.js';
import { chinaYearMonth } from '../common/utils/dates.js';
import { formatUnitPrice, toDecimal } from '../common/utils/money.js';
import { newId } from '../common/utils/token.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SchemaCapabilitiesService } from '../prisma/schema-capabilities.service.js';
import {
  CreateStyleDto,
  CreateStyleOtherCostDto,
  ListStylesQueryDto,
  StyleProcessInputDto,
  UpdateStyleDto,
  UpdateStyleOtherCostDto,
} from './dto/style.dto.js';
import {
  buildStyleReference,
  computeOtherCostTotal,
  formatDecimal3,
  isValidIsoDate,
} from './style-reference.js';

/** 单款其他成本条数上限（增量 PRD R5） */
const OTHER_COST_LIMIT = 20;

/** 新增成本时的排序步长：追加到末尾，留出中间插入空间 */
const OTHER_COST_SORT_STEP = 10;

/** 常用工序统计窗口：近 30 天 */
const RECENT_PROCESS_DAYS = 30;

/** 常用工序返回条数 */
const RECENT_PROCESS_LIMIT = 5;

/** 款式经营信息（四个可空字段，出参统一驼峰） */
type StyleBasicInfo = {
  customerName: string | null;
  orderQuantity: number | null;
  wholeGarmentPrice: string | null;
  expectedDeliveryDate: string | null;
};

interface StyleBasicInfoRow {
  customer_name: string | null;
  order_quantity: number | null;
  whole_garment_price: string | null;
  expected_delivery_date: string | null;
}

interface StyleOtherCostRow {
  id: string;
  name: string;
  amount: string;
  sort_order: number;
}

/** 其他成本出参：金额统一 3 位小数字符串 */
export type StyleOtherCostItem = {
  id: string;
  name: string;
  amount: string;
  sortOrder: number;
};

interface StyleBasicInfoValues {
  customerName: string | null;
  orderQuantity: number | null;
  wholeGarmentPrice: string | null;
  expectedDeliveryDate: string | null;
}

@Injectable()
export class StylesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly capabilities: SchemaCapabilitiesService,
    private readonly operationLog: OperationLogService,
  ) {}

  // ---------------------------------------------------------------------------
  // 款式经营信息（迁移 0004）：schema.prisma 未同步，全部走 $queryRaw/$executeRaw
  // ---------------------------------------------------------------------------

  /** 迁移 0004 未执行时的统一错误（写接口 409，文案含“执行迁移 0004”） */
  private basicMigrationRequired(): BusinessException {
    return BusinessException.conflict(
      'STYLE_BASIC_MIGRATION_REQUIRED',
      '当前数据库尚未执行迁移 0004，暂时无法保存客户公司/订单件数/整件报价/预计交期。请先执行迁移 0004 后重试。',
    );
  }

  private emptyBasicInfo(): StyleBasicInfo {
    return {
      customerName: null,
      orderQuantity: null,
      wholeGarmentPrice: null,
      expectedDeliveryDate: null,
    };
  }

  /** 入参是否携带经营信息（缺省=不改；null 在更新语义中=显式清空，也算携带） */
  private hasBasicInfoInput(dto: {
    customerName?: string | null;
    orderQuantity?: number | null;
    wholeGarmentPrice?: string | null;
    expectedDeliveryDate?: string | null;
  }): boolean {
    return (
      dto.customerName !== undefined ||
      dto.orderQuantity !== undefined ||
      dto.wholeGarmentPrice !== undefined ||
      dto.expectedDeliveryDate !== undefined
    );
  }

  /** 交期必须是真实存在的 YYYY-MM-DD（允许早于今天，补录场景） */
  private assertValidDeliveryDate(value: string | null | undefined): void {
    if (value === null || value === undefined) return;
    if (!isValidIsoDate(value)) {
      throw BusinessException.badRequest(
        'STYLE_DELIVERY_DATE_INVALID',
        '预计交期不是有效日期，请使用 YYYY-MM-DD 格式',
      );
    }
  }

  /**
   * 读取款式经营信息。
   * 日期用 to_char 转字符串，避免 DATE→JS Date 的时区偏移把 2026-01-01 变成 2025-12-31。
   */
  private async readStyleBasicInfo(
    companyId: string,
    styleId: string,
  ): Promise<StyleBasicInfo> {
    const rows = await this.prisma.$queryRaw<StyleBasicInfoRow[]>(Prisma.sql`
      SELECT
        customer_name,
        order_quantity,
        whole_garment_price::text AS whole_garment_price,
        to_char(expected_delivery_date, 'YYYY-MM-DD') AS expected_delivery_date
      FROM styles
      WHERE company_id = ${companyId}::uuid
        AND id = ${styleId}::uuid
    `);

    const row = rows[0];
    if (!row) return this.emptyBasicInfo();

    return {
      customerName: row.customer_name,
      orderQuantity:
        row.order_quantity === null || row.order_quantity === undefined
          ? null
          : Number(row.order_quantity),
      wholeGarmentPrice:
        row.whole_garment_price === null
          ? null
          : formatDecimal3(row.whole_garment_price),
      expectedDeliveryDate: row.expected_delivery_date,
    };
  }

  /** 批量读取经营信息（列表页用，一次查询避免 N+1） */
  private async readStyleBasicInfoBatch(
    companyId: string,
    styleIds: string[],
  ): Promise<Map<string, StyleBasicInfo>> {
    const result = new Map<string, StyleBasicInfo>();
    if (styleIds.length === 0) return result;

    const idList = Prisma.join(
      styleIds.map((styleId) => Prisma.sql`${styleId}::uuid`),
    );

    const rows = await this.prisma.$queryRaw<
      Array<StyleBasicInfoRow & { id: string }>
    >(Prisma.sql`
      SELECT
        id,
        customer_name,
        order_quantity,
        whole_garment_price::text AS whole_garment_price,
        to_char(expected_delivery_date, 'YYYY-MM-DD') AS expected_delivery_date
      FROM styles
      WHERE company_id = ${companyId}::uuid
        AND id IN (${idList})
    `);

    rows.forEach((row) => {
      result.set(row.id, {
        customerName: row.customer_name,
        orderQuantity:
          row.order_quantity === null || row.order_quantity === undefined
            ? null
            : Number(row.order_quantity),
        wholeGarmentPrice:
          row.whole_garment_price === null
            ? null
            : formatDecimal3(row.whole_garment_price),
        expectedDeliveryDate: row.expected_delivery_date,
      });
    });

    return result;
  }

  /** 创建款式时写入四个字段（能力可用时才会调用，必须传入完整四值） */
  private async writeStyleBasicInfo(
    tx: Prisma.TransactionClient,
    companyId: string,
    styleId: string,
    values: StyleBasicInfoValues,
  ): Promise<void> {
    await tx.$executeRaw(Prisma.sql`
      UPDATE styles
      SET
        customer_name = ${values.customerName},
        order_quantity = ${values.orderQuantity}::int,
        whole_garment_price = ${values.wholeGarmentPrice}::numeric,
        expected_delivery_date = ${values.expectedDeliveryDate}::date,
        updated_at = now()
      WHERE company_id = ${companyId}::uuid
        AND id = ${styleId}::uuid
    `);
  }

  /** 更新款式时按“缺省=不改、null=清空”拼装 SET，只写传了的字段 */
  private async patchStyleBasicInfo(
    tx: Prisma.TransactionClient,
    companyId: string,
    styleId: string,
    dto: UpdateStyleDto,
  ): Promise<void> {
    const assignments: Prisma.Sql[] = [];

    if (dto.customerName !== undefined) {
      assignments.push(
        Prisma.sql`customer_name = ${dto.customerName}`,
      );
    }
    if (dto.orderQuantity !== undefined) {
      assignments.push(
        Prisma.sql`order_quantity = ${dto.orderQuantity}::int`,
      );
    }
    if (dto.wholeGarmentPrice !== undefined) {
      assignments.push(
        Prisma.sql`whole_garment_price = ${dto.wholeGarmentPrice}::numeric`,
      );
    }
    if (dto.expectedDeliveryDate !== undefined) {
      assignments.push(
        Prisma.sql`expected_delivery_date = ${dto.expectedDeliveryDate}::date`,
      );
    }

    if (assignments.length === 0) return;

    await tx.$executeRaw(Prisma.sql`
      UPDATE styles
      SET ${Prisma.join(assignments, ', ')}, updated_at = now()
      WHERE company_id = ${companyId}::uuid
        AND id = ${styleId}::uuid
    `);
  }

  /** 读取其他成本明细（金额转 3 位小数字符串） */
  private async readOtherCosts(
    companyId: string,
    styleId: string,
  ): Promise<StyleOtherCostItem[]> {
    const rows = await this.prisma.$queryRaw<StyleOtherCostRow[]>(Prisma.sql`
      SELECT id, name, amount::text AS amount, sort_order
      FROM style_other_costs
      WHERE company_id = ${companyId}::uuid
        AND style_id = ${styleId}::uuid
      ORDER BY sort_order ASC, created_at ASC
    `);

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      amount: formatDecimal3(row.amount),
      sortOrder: row.sort_order,
    }));
  }

  /** 已归档只读、已结算冻结成本（PRD D6 / AC-17） */
  private assertCostWritable(status: string): void {
    if (status === 'archived') {
      throw BusinessException.conflict(
        'STYLE_ARCHIVED_READONLY',
        '款式已归档，所有信息只读，无法修改其他成本',
      );
    }
    if (status === 'settled') {
      throw BusinessException.conflict(
        'STYLE_PRICE_FROZEN',
        '款式已结算，报价与成本已冻结，无法修改其他成本',
      );
    }
  }

  /** 唯一约束冲突（成本重名）：兼容 Prisma 包装错误与原生 pg 错误 */
  private isUniqueViolation(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) return false;

    const candidate = error as {
      code?: unknown;
      meta?: { code?: unknown; message?: unknown };
      message?: unknown;
    };

    if (candidate.code === '23505' || candidate.code === 'P2002') return true;
    if (candidate.meta?.code === '23505') return true;

    return (
      typeof candidate.message === 'string' &&
      candidate.message.includes('uq_style_other_costs_name')
    );
  }

  /** 原子分配款式编号 KYYYYMMNNN（按公司 + 年月递增，三位上限 999） */
  private async nextStyleNo(
    tx: Prisma.TransactionClient,
    companyId: string,
  ): Promise<string> {
    const yearMonth = chinaYearMonth();
    const rows = await tx.$queryRaw<Array<{ last_number: number }>>(
      Prisma.sql`
        INSERT INTO style_number_counters (id, company_id, year_month, last_number)
        VALUES (${newId()}::uuid, ${companyId}::uuid, ${yearMonth}, 1)
        ON CONFLICT (company_id, year_month)
        DO UPDATE SET last_number = style_number_counters.last_number + 1
        RETURNING last_number
      `,
    );

    const value = rows[0]?.last_number;

    if (!value) {
      throw BusinessException.conflict(
        'STYLE_NUMBER_GENERATE_FAILED',
        '款式编号生成失败，请重试',
      );
    }

    if (value > 999) {
      throw BusinessException.conflict(
        'STYLE_NUMBER_EXHAUSTED',
        `本月款式编号已达到上限 999（${yearMonth}），无法继续创建款式。请联系系统管理员处理。`,
      );
    }

    return `K${yearMonth}${String(value).padStart(3, '0')}`;
  }

  private async resolveWorkshops(companyId: string, workshopIds: string[]) {
    if (workshopIds.length === 0) return [];

    const workshops = await this.prisma.workshops.findMany({
      where: { company_id: companyId, id: { in: workshopIds } },
      select: { id: true, name: true, status: true },
    });

    if (workshops.length !== workshopIds.length) {
      throw BusinessException.badRequest(
        'WORKSHOP_NOT_FOUND',
        '部分车间不存在或不属于当前公司',
      );
    }

    return workshops;
  }

  private normalizeProcesses(
    processes: StyleProcessInputDto[],
  ): Array<{ name: string; groupName: string | null; unitPrice: string | null; sortOrder: number }> {
    const seen = new Set<string>();

    return processes.map((process, index) => {
      const name = process.name.trim();
      if (seen.has(name)) {
        throw BusinessException.badRequest(
          'STYLE_PROCESS_NAME_EXISTS',
          `同一款式内工序名称不能重复：${name}`,
        );
      }
      seen.add(name);

      if (process.unitPrice === undefined || process.unitPrice === '') {
        return {
          name,
          groupName: process.groupName?.trim() || null,
          unitPrice: null,
          sortOrder: process.sortOrder ?? index,
        };
      }

      const decimal = toDecimal(process.unitPrice);
      if (decimal.isNegative()) {
        throw BusinessException.badRequest(
          'INVALID_UNIT_PRICE',
          `工序「${name}」的单价不能为负数`,
        );
      }

      return {
        name,
        groupName: process.groupName?.trim() || null,
        unitPrice: decimal.toFixed(3),
        sortOrder: process.sortOrder ?? index,
      };
    });
  }

  async createStyle(user: AuthUser, dto: CreateStyleDto) {
    const admin = await this.access.requireAdmin(user);
    const name = dto.name.trim();

    const exists = await this.prisma.styles.findFirst({
      where: { company_id: admin.companyId, name },
      select: { id: true },
    });

    if (exists) {
      throw BusinessException.conflict(
        'STYLE_NAME_EXISTS',
        '同一公司内款式名称不能重复',
      );
    }

    const productionScope = dto.productionScope ?? 'all';
    const workshopIds = dto.workshopIds ?? [];

    if (productionScope === 'workshops' && workshopIds.length === 0) {
      throw BusinessException.badRequest(
        'INVALID_WORKSHOP_SCOPE',
        '生产范围为指定车间时，必须至少选择一个车间',
      );
    }

    const workshops =
      productionScope === 'workshops'
        ? await this.resolveWorkshops(admin.companyId, workshopIds)
        : [];

    let processes: StyleProcessInputDto[] = dto.processes ?? [];

    if (dto.templateId) {
      const template = await this.prisma.process_templates.findFirst({
        where: { id: dto.templateId, company_id: admin.companyId },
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
        throw BusinessException.notFound(
          'PROCESS_TEMPLATE_NOT_FOUND',
          '工序模板不存在',
        );
      }

      if (processes.length === 0) {
        processes = template.process_template_items.map((item) => ({
          name: item.name,
          groupName: item.group_name ?? undefined,
          sortOrder: item.sort_order,
        }));
      }
    }

    const normalized = this.normalizeProcesses(processes);

    // 迁移 0002 前 unit_price 仍为 NOT NULL：模板/空价临时按 0 保存并明确告知
    const capabilities = await this.capabilities.get();
    const hasUnpriced = normalized.some((item) => item.unitPrice === null);
    const unpricedFallback = hasUnpriced && !capabilities.nullableProcessPrice;

    // 迁移 0004 前不允许写入经营信息，避免“保存成功但字段丢失”
    const wantsBasicInfo = this.hasBasicInfoInput(dto);
    if (wantsBasicInfo && !capabilities.styleBasicInfo) {
      throw this.basicMigrationRequired();
    }
    this.assertValidDeliveryDate(dto.expectedDeliveryDate);

    if (unpricedFallback) {
      normalized.forEach((item) => {
        if (item.unitPrice === null) item.unitPrice = '0.000';
      });
    }
    const styleId = newId();

    const created = await this.prisma.$transaction(async (tx) => {
      const styleNo = await this.nextStyleNo(tx, admin.companyId);

      await tx.styles.create({
        data: {
          id: styleId,
          company_id: admin.companyId,
          style_no: styleNo,
          name,
          remark: dto.remark?.trim() || null,
          production_scope: productionScope,
          status: 'production',
          created_by_admin_id: admin.id,
        },
      });

      if (normalized.length > 0) {
        await tx.style_processes.createMany({
          data: normalized.map((process) => ({
            id: newId(),
            company_id: admin.companyId,
            style_id: styleId,
            name: process.name,
            group_name: process.groupName,
            unit_price:
              process.unitPrice === null
                ? null
                : new Prisma.Decimal(process.unitPrice),
            sort_order: process.sortOrder,
            has_reported: false,
          })),
        });
      }

      if (workshops.length > 0) {
        await tx.style_workshops.createMany({
          data: workshops.map((workshop) => ({
            id: newId(),
            company_id: admin.companyId,
            style_id: styleId,
            workshop_id: workshop.id,
          })),
        });
      }

      // 能力可用时在同一事务内补齐四个经营信息字段（$executeRaw 不走 @updatedAt）
      if (wantsBasicInfo) {
        await this.writeStyleBasicInfo(tx, admin.companyId, styleId, {
          customerName: dto.customerName ?? null,
          orderQuantity: dto.orderQuantity ?? null,
          wholeGarmentPrice: dto.wholeGarmentPrice ?? null,
          expectedDeliveryDate: dto.expectedDeliveryDate ?? null,
        });
      }

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'style.create',
          targetType: 'style',
          targetId: styleId,
          summary: `创建款式：${name}（${styleNo}）`,
          detail: {
            styleNo,
            productionScope,
            workshops: workshops.map((item) => item.name),
            processes: normalized.map((item) => ({
              name: item.name,
              unitPrice: item.unitPrice,
            })),
            basicInfo: wantsBasicInfo
              ? {
                  customerName: dto.customerName ?? null,
                  orderQuantity: dto.orderQuantity ?? null,
                  wholeGarmentPrice: dto.wholeGarmentPrice ?? null,
                  expectedDeliveryDate: dto.expectedDeliveryDate ?? null,
                }
              : null,
          },
        },
        tx,
      );

      return { id: styleId, styleNo };
    });

    return {
      ...created,
      name,
      productionScope,
      message: unpricedFallback
        ? '款式创建成功。注意：当前数据库尚未执行迁移 0002，未定价工序已临时按 0 保存，请尽快补价或执行迁移。'
        : '款式创建成功',
      unpricedFallback,
    };
  }

  async listStyles(user: AuthUser, query: ListStylesQueryDto) {
    const admin = await this.access.requireAdmin(user);
    const capabilities = await this.capabilities.get();

    const where: Prisma.stylesWhereInput = {
      company_id: admin.companyId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.keyword
        ? {
            OR: [
              { name: { contains: query.keyword, mode: 'insensitive' } },
              { style_no: { contains: query.keyword, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(query.workshopId
        ? { style_workshops: { some: { workshop_id: query.workshopId } } }
        : {}),
    };

    const [rows, total] = await this.prisma.$transaction([
      this.prisma.styles.findMany({
        where,
        select: {
          id: true,
          style_no: true,
          name: true,
          status: true,
          production_scope: true,
          created_at: true,
          completed_at: true,
          settled_at: true,
          _count: {
            select: {
              bundles: true,
              style_processes: true,
              style_workshops: true,
              settlements: true,
            },
          },
          style_processes: {
            select: { unit_price: true },
          },
        },
        orderBy: [{ created_at: 'desc' }],
        skip: query.skip,
        take: query.take,
      }),
      this.prisma.styles.count({ where }),
    ]);

    const styleIds = rows.map((row) => row.id);
    const pendingCounts =
      styleIds.length > 0
        ? await this.prisma.reports.groupBy({
            by: ['style_id'],
            where: {
              company_id: admin.companyId,
              style_id: { in: styleIds },
              status: 'pending',
            },
            _count: { _all: true },
          })
        : [];

    const pendingMap = new Map(
      pendingCounts.map((row) => [row.style_id, row._count._all]),
    );

    // 当前页批量补经营信息（一次查询），未迁移时全部为 null 并标记 basicInfoEnabled=false
    const basicInfoEnabled = capabilities.styleBasicInfo;
    const basicInfoMap = basicInfoEnabled
      ? await this.readStyleBasicInfoBatch(admin.companyId, styleIds)
      : new Map<string, StyleBasicInfo>();

    return pageResult(
      rows.map((row) => ({
        id: row.id,
        styleNo: row.style_no,
        name: row.name,
        status: row.status,
        productionScope: row.production_scope,
        createdAt: row.created_at,
        completedAt: row.completed_at,
        settledAt: row.settled_at,
        bundleCount: row._count.bundles,
        processCount: row._count.style_processes,
        workshopCount: row._count.style_workshops,
        settlementCount: row._count.settlements,
        pendingReportCount: pendingMap.get(row.id) ?? 0,
        hasZeroPrice: row.style_processes.some(
          (process) => process.unit_price?.equals(0) ?? false,
        ),
        hasUnpriced: row.style_processes.some(
          (process) => process.unit_price === null,
        ),
        unpricedCount: row.style_processes.filter(
          (process) => process.unit_price === null,
        ).length,
        ...(basicInfoMap.get(row.id) ?? this.emptyBasicInfo()),
        basicInfoEnabled,
      })),
      total,
      query,
    );
  }

  async getStyleDetail(user: AuthUser, styleId: string) {
    const admin = await this.access.requireAdmin(user);

    const style = await this.prisma.styles.findFirst({
      where: { id: styleId, company_id: admin.companyId },
      select: {
        id: true,
        style_no: true,
        name: true,
        status: true,
        production_scope: true,
        remark: true,
        created_at: true,
        completed_at: true,
        settled_at: true,
        archived_at: true,
        admins: { select: { name: true } },
        style_processes: {
          select: {
            id: true,
            name: true,
            group_name: true,
            unit_price: true,
            sort_order: true,
            has_reported: true,
          },
          orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }],
        },
        style_workshops: {
          select: { workshops: { select: { id: true, name: true } } },
        },
        _count: { select: { bundles: true, settlements: true } },
      },
    });

    if (!style) {
      throw BusinessException.notFound('STYLE_NOT_FOUND', '款式不存在');
    }

    // 迁移 0004 未执行时降级：四字段为 null、成本为空、合计 "0.000"、flags 为 false
    const capabilities = await this.capabilities.get();
    const basicInfoEnabled = capabilities.styleBasicInfo;
    const otherCostsEnabled = capabilities.styleOtherCosts;

    const basicInfo = basicInfoEnabled
      ? await this.readStyleBasicInfo(admin.companyId, styleId)
      : this.emptyBasicInfo();
    const otherCosts = otherCostsEnabled
      ? await this.readOtherCosts(admin.companyId, styleId)
      : [];

    const processTotalPrice = style.style_processes
      .filter((process) => process.unit_price !== null)
      .reduce(
        (sum, process) => sum.add(process.unit_price as Prisma.Decimal),
        new Prisma.Decimal(0),
      );

    const reference = buildStyleReference({
      wholeGarmentPrice: basicInfo.wholeGarmentPrice,
      processTotalPrice,
      // 其他成本是整单金额，必须按件数摊到单件再比较
      orderQuantity: basicInfo.orderQuantity,
      otherCostAmounts: otherCosts.map((cost) => cost.amount),
    });

    const [
      reportCounts,
      approvedEmployees,
      bundleQuantity,
    ] = await this.prisma.$transaction([
      this.prisma.reports.groupBy({
        by: ['status'],
        where: { company_id: admin.companyId, style_id: styleId },
        _count: { _all: true },
      }),
      this.prisma.reports.groupBy({
        by: ['employee_id'],
        where: {
          company_id: admin.companyId,
          style_id: styleId,
          status: 'approved',
        },
      }),
      this.prisma.bundles.aggregate({
        where: { company_id: admin.companyId, style_id: styleId },
        _sum: { quantity: true },
      }),
    ]);

    return {
      id: style.id,
      styleNo: style.style_no,
      name: style.name,
      status: style.status,
      productionScope: style.production_scope,
      remark: style.remark,
      createdAt: style.created_at,
      completedAt: style.completed_at,
      settledAt: style.settled_at,
      archivedAt: style.archived_at,
      createdBy: style.admins?.name ?? null,
      processes: style.style_processes.map((process) => ({
        id: process.id,
        name: process.name,
        groupName: process.group_name,
        unitPrice: process.unit_price
          ? formatUnitPrice(process.unit_price)
          : null,
        priceStatus:
          process.unit_price === null
            ? 'unpriced'
            : process.unit_price.equals(0)
              ? 'zero'
              : 'priced',
        sortOrder: process.sort_order,
        hasReported: process.has_reported,
      })),
      workshops: style.style_workshops.map((item) => item.workshops),
      // 经营信息（迁移 0004）：未迁移时四字段为 null
      ...basicInfo,
      otherCosts,
      otherCostTotal: reference.otherCostTotal,
      otherCostPerPiece: reference.otherCostPerPiece,
      quoteDiff: reference.quoteDiff,
      referenceMargin: reference.referenceMargin,
      referenceMarginTotal: reference.referenceMarginTotal,
      basicInfoEnabled,
      otherCostsEnabled,
      stats: {
        bundleCount: style._count.bundles,
        bundleQuantity: bundleQuantity._sum.quantity ?? 0,
        settlementCount: style._count.settlements,
        employeeCount: approvedEmployees.length,
        reports: Object.fromEntries(
          reportCounts.map((row) => [row.status, row._count._all]),
        ),
        unpricedProcessCount: style.style_processes.filter(
          (process) => process.unit_price === null,
        ).length,
        unpricedProcessNames: style.style_processes
          .filter((process) => process.unit_price === null)
          .map((process) => process.name),
        processTotalPrice: processTotalPrice.toFixed(3),
      },
    };
  }

  async updateStyle(user: AuthUser, styleId: string, dto: UpdateStyleDto) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.prisma.styles.findFirst({
      where: { id: styleId, company_id: admin.companyId },
      select: {
        id: true,
        name: true,
        status: true,
        production_scope: true,
        remark: true,
      },
    });

    if (!style) {
      throw BusinessException.notFound('STYLE_NOT_FOUND', '款式不存在');
    }

    const capabilities = await this.capabilities.get();
    const changingBasicInfo = this.hasBasicInfoInput(dto);
    const changingProfile =
      dto.name !== undefined ||
      dto.remark !== undefined ||
      dto.productionScope !== undefined ||
      dto.workshopIds !== undefined;
    const hasAnyEdit = changingBasicInfo || changingProfile;

    // 已归档：任何编辑都拒绝（PRD D6 / AC-17）
    if (hasAnyEdit && style.status === 'archived') {
      throw BusinessException.conflict(
        'STYLE_ARCHIVED_READONLY',
        `款式「${style.name}」已归档，所有信息只读，无法修改`,
      );
    }

    // 已结算：报价冻结，仅客户公司/订单件数/预计交期可改
    if (style.status === 'settled' && dto.wholeGarmentPrice !== undefined) {
      throw BusinessException.conflict(
        'STYLE_PRICE_FROZEN',
        '款式已结算，整件报价已冻结，只能修改客户公司、订单件数与预计交期',
      );
    }

    // 迁移 0004 前不允许写入经营信息
    if (changingBasicInfo && !capabilities.styleBasicInfo) {
      throw this.basicMigrationRequired();
    }

    this.assertValidDeliveryDate(dto.expectedDeliveryDate);

    const basicInfoBefore = changingBasicInfo
      ? await this.readStyleBasicInfo(admin.companyId, style.id)
      : null;
    const basicInfoAfter = {
      customerName:
        dto.customerName !== undefined
          ? dto.customerName
          : (basicInfoBefore?.customerName ?? null),
      orderQuantity:
        dto.orderQuantity !== undefined
          ? dto.orderQuantity
          : (basicInfoBefore?.orderQuantity ?? null),
      wholeGarmentPrice:
        dto.wholeGarmentPrice !== undefined
          ? dto.wholeGarmentPrice
          : (basicInfoBefore?.wholeGarmentPrice ?? null),
      expectedDeliveryDate:
        dto.expectedDeliveryDate !== undefined
          ? dto.expectedDeliveryDate
          : (basicInfoBefore?.expectedDeliveryDate ?? null),
    };

    const changingScope =
      dto.productionScope !== undefined &&
      dto.productionScope !== style.production_scope;
    const changingWorkshops = dto.workshopIds !== undefined;

    if ((changingScope || changingWorkshops) && style.status !== 'production') {
      throw BusinessException.conflict(
        'STYLE_NOT_PRODUCTION',
        '款式已完成或已结算，不能调整生产范围',
      );
    }

    if (dto.name !== undefined) {
      const name = dto.name.trim();
      const duplicate = await this.prisma.styles.findFirst({
        where: {
          company_id: admin.companyId,
          name,
          id: { not: style.id },
        },
        select: { id: true },
      });

      if (duplicate) {
        throw BusinessException.conflict(
          'STYLE_NAME_EXISTS',
          '同一公司内款式名称不能重复',
        );
      }
    }

    const productionScope = dto.productionScope ?? style.production_scope;
    const workshopIds = dto.workshopIds;

    let workshops: Array<{ id: string; name: string }> = [];

    if (productionScope === 'workshops') {
      if (workshopIds !== undefined) {
        if (workshopIds.length === 0) {
          throw BusinessException.badRequest(
            'INVALID_WORKSHOP_SCOPE',
            '生产范围为指定车间时，必须至少选择一个车间',
          );
        }
        workshops = await this.resolveWorkshops(admin.companyId, workshopIds);
      } else {
        const existing = await this.prisma.style_workshops.count({
          where: { company_id: admin.companyId, style_id: style.id },
        });
        if (existing === 0) {
          throw BusinessException.badRequest(
            'INVALID_WORKSHOP_SCOPE',
            '生产范围为指定车间时，必须至少选择一个车间',
          );
        }
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.styles.update({
        where: { id: style.id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.remark !== undefined
            ? { remark: dto.remark.trim() || null }
            : {}),
          ...(dto.productionScope !== undefined
            ? { production_scope: productionScope }
            : {}),
          updated_at: new Date(),
        },
      });

      if (workshopIds !== undefined || dto.productionScope !== undefined) {
        await tx.style_workshops.deleteMany({
          where: { company_id: admin.companyId, style_id: style.id },
        });

        if (productionScope === 'workshops' && workshops.length > 0) {
          await tx.style_workshops.createMany({
            data: workshops.map((workshop) => ({
              id: newId(),
              company_id: admin.companyId,
              style_id: style.id,
              workshop_id: workshop.id,
            })),
          });
        }
      }

      // 经营信息走 raw UPDATE（schema.prisma 未同步），null 显式清空
      if (changingBasicInfo) {
        await this.patchStyleBasicInfo(tx, admin.companyId, style.id, dto);

        await this.operationLog.record(
          {
            companyId: admin.companyId,
            operatorType: 'admin',
            operatorId: admin.id,
            actionType: 'style_basic_update',
            targetType: 'style',
            targetId: style.id,
            summary: `修改款式经营信息：${style.name}`,
            detail: {
              before: basicInfoBefore,
              after: basicInfoAfter,
            },
          },
          tx,
        );
      }

      // 只改经营信息时不再写 style.update，避免同一操作产生两条无意义日志
      if (changingProfile || !changingBasicInfo) {
        await this.operationLog.record(
          {
            companyId: admin.companyId,
            operatorType: 'admin',
            operatorId: admin.id,
            actionType: 'style.update',
            targetType: 'style',
            targetId: style.id,
            summary: `修改款式：${style.name}`,
            detail: {
              before: {
                name: style.name,
                remark: style.remark,
                productionScope: style.production_scope,
              },
              after: {
                name: dto.name?.trim() ?? style.name,
                remark:
                  dto.remark !== undefined
                    ? dto.remark.trim() || null
                    : style.remark,
                productionScope,
              },
              workshops: workshops.map((item) => item.name),
            },
          },
          tx,
        );
      }
    });

    return { message: '款式已更新' };
  }

  async completeStyle(user: AuthUser, styleId: string) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.access.assertStyleProduction(
      admin.companyId,
      styleId,
    );

    const pendingReports = await this.prisma.reports.count({
      where: {
        company_id: admin.companyId,
        style_id: style.id,
        status: 'pending',
      },
    });

    if (pendingReports > 0) {
      throw BusinessException.conflict(
        'PENDING_REPORTS_EXIST',
        `该款式还有 ${pendingReports} 条待审核报工，必须全部处理后才能标记完成`,
        { pendingReports },
      );
    }

    const disputeRows = await this.prisma.$queryRaw<Array<{ count: bigint }>>(
      Prisma.sql`
        SELECT COUNT(*)::bigint AS count
        FROM report_disputes d
        JOIN reports r ON r.company_id = d.company_id AND r.id = d.report_id
        WHERE d.company_id = ${admin.companyId}::uuid
          AND d.status = 'pending'
          AND r.style_id = ${style.id}::uuid
      `,
    );

    const disputeCount = Number(disputeRows[0]?.count ?? 0);
    if (disputeCount > 0) {
      throw BusinessException.conflict(
        'PENDING_DISPUTES_EXIST',
        `该款式还有 ${disputeCount} 条待处理报工争议，必须全部处理后才能标记完成`,
        { pendingDisputes: disputeCount },
      );
    }

    const unpriced = await this.prisma.style_processes.findMany({
      where: {
        company_id: admin.companyId,
        style_id: style.id,
        unit_price: null,
      },
      select: { id: true, name: true },
      orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }],
    });

    if (unpriced.length > 0) {
      throw BusinessException.conflict(
        'UNPRICED_PROCESSES_EXIST',
        `该款式还有 ${unpriced.length} 道工序未定价，必须补录工价（可以为 0）后才能标记完成：${unpriced
          .map((item) => item.name)
          .join('、')}`,
        { processes: unpriced.map((item) => item.name) },
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.styles.update({
        where: { id: style.id },
        data: {
          status: 'completed',
          completed_at: new Date(),
          updated_at: new Date(),
        },
      });

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'style.complete',
          targetType: 'style',
          targetId: style.id,
          summary: `标记款式完成：${style.name}（${style.style_no}）`,
        },
        tx,
      );
    });

    return {
      message:
        '款式已标记完成。完成后不再允许新增报工和捆号，但仍可按规则修改工价。',
    };
  }

  async archiveStyle(user: AuthUser, styleId: string) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.access.getStyleOrThrow(admin.companyId, styleId);

    if (style.status !== 'settled') {
      throw BusinessException.conflict(
        'STYLE_NOT_SETTLED',
        '只有已结算的款式可以归档',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.styles.update({
        where: { id: style.id },
        data: {
          status: 'archived',
          archived_at: new Date(),
          updated_at: new Date(),
        },
      });

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'style.archive',
          targetType: 'style',
          targetId: style.id,
          summary: `归档款式：${style.name}（${style.style_no}）`,
        },
        tx,
      );
    });

    return { message: '款式已归档' };
  }

  /**
   * 检查该款所有存在已通过报工的员工是否都已结算，满足条件时推进为“已结算”。
   * 由结算服务在创建结算后调用，必须在同一事务内执行。
   */
  async tryMarkStyleSettled(
    tx: Prisma.TransactionClient,
    companyId: string,
    styleId: string,
    operatorAdminId: string,
  ): Promise<boolean> {
    const style = await tx.styles.findFirst({
      where: { id: styleId, company_id: companyId },
      select: { id: true, name: true, style_no: true, status: true },
    });

    if (!style || style.status !== 'completed') return false;

    const employees = await tx.reports.groupBy({
      by: ['employee_id'],
      where: { company_id: companyId, style_id: styleId, status: 'approved' },
    });

    if (employees.length === 0) return false;

    const settledCount = await tx.settlements.count({
      where: {
        company_id: companyId,
        style_id: styleId,
        employee_id: { in: employees.map((row) => row.employee_id) },
      },
    });

    if (settledCount < employees.length) return false;

    await tx.styles.update({
      where: { id: styleId },
      data: {
        status: 'settled',
        settled_at: new Date(),
        updated_at: new Date(),
      },
    });

    await this.operationLog.record(
      {
        companyId,
        operatorType: 'admin',
        operatorId: operatorAdminId,
        actionType: 'style.settled',
        targetType: 'style',
        targetId: styleId,
        summary: `款式全部员工已结算，自动标记为已结算：${style.name}（${style.style_no}）`,
        detail: { employeeCount: employees.length },
      },
      tx,
    );

    return true;
  }

  /** 员工可报工的款式（生产范围包含其所属车间） */
  async listReportableStyles(user: AuthUser) {
    const employee = await this.access.requireEmployee(user);

    const workshopRows = await this.prisma.employee_workshops.findMany({
      where: { company_id: employee.companyId, employee_id: employee.id },
      select: { workshop_id: true },
    });
    const workshopIds = workshopRows.map((row) => row.workshop_id);

    const styles = await this.prisma.styles.findMany({
      where: {
        company_id: employee.companyId,
        status: 'production',
        OR: [
          { production_scope: 'all' },
          { style_workshops: { some: { workshop_id: { in: workshopIds } } } },
        ],
      },
      select: {
        id: true,
        style_no: true,
        name: true,
        created_at: true,
        _count: { select: { bundles: true, style_processes: true } },
      },
      orderBy: { created_at: 'desc' },
    });

    const styleIds = styles.map((style) => style.id);
    const pendingBundleMap = await this.countPendingBundlesByStyle(
      employee.companyId,
      styleIds,
    );

    return styles.map((style) => ({
      id: style.id,
      styleNo: style.style_no,
      name: style.name,
      createdAt: style.created_at,
      bundleCount: style._count.bundles,
      processCount: style._count.style_processes,
      pendingBundleCount: pendingBundleMap.get(style.id) ?? 0,
    }));
  }

  /**
   * 按款式统计「待报捆号数」。
   *
   * 口径：某捆号只要还有至少一道工序没有 pending/approved 报工，就算待报。
   * 即：该捆已报工序数 < 该款工序总数。因此
   * - 没有任何报工的捆号 → 待报；
   * - 只被驳回的捆号 → 待报（驳回不算已报）；
   * - 全部工序都已报（pending/approved）→ 不计入；
   * - 款式一道工序都没有 → 无法报工，不计入待报。
   *
   * 一次查询按 style_id 聚合，避免按款式循环造成 N+1。返回 0 表示该款没有待报捆号。
   */
  private async countPendingBundlesByStyle(
    companyId: string,
    styleIds: string[],
  ): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    if (styleIds.length === 0) return result;

    const idList = Prisma.join(
      styleIds.map((styleId) => Prisma.sql`${styleId}::uuid`),
    );

    const rows = await this.prisma.$queryRaw<
      Array<{ style_id: string; pending_count: number }>
    >(Prisma.sql`
      SELECT
        b.style_id AS style_id,
        COUNT(*)::int AS pending_count
      FROM bundles b
      WHERE b.company_id = ${companyId}::uuid
        AND b.style_id IN (${idList})
        AND (
          SELECT COUNT(DISTINCT r.style_process_id)
          FROM reports r
          WHERE r.company_id = b.company_id
            AND r.style_id = b.style_id
            AND r.bundle_id = b.id
            AND r.status IN ('pending', 'approved')
        ) < (
          SELECT COUNT(*)
          FROM style_processes sp
          WHERE sp.company_id = b.company_id
            AND sp.style_id = b.style_id
        )
      GROUP BY b.style_id
    `);

    rows.forEach((row) => {
      result.set(row.style_id, Number(row.pending_count));
    });

    return result;
  }

  /** 员工报工选项：工序列表 + 指定工序下捆号是否已被报工 */
  async getReportOptions(user: AuthUser, styleId: string, styleProcessId?: string) {
    const employee = await this.access.requireEmployee(user);
    const style = await this.assertEmployeeStyleScope(
      employee.companyId,
      employee.id,
      styleId,
    );

    const processes = await this.prisma.style_processes.findMany({
      where: { company_id: employee.companyId, style_id: styleId },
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

    // 常用工序：该员工近 30 天在该款式报工次数 Top5（只加字段，不改原有语义）
    const recentProcessIds = await this.listRecentProcessIds(
      employee.companyId,
      employee.id,
      styleId,
    );

    if (!styleProcessId) {
      return {
        style: { id: style.id, name: style.name, styleNo: style.style_no },
        recentProcessIds,
        processes: processes.map((process) => ({
          id: process.id,
          name: process.name,
          groupName: process.group_name,
          unitPrice: process.unit_price
            ? formatUnitPrice(process.unit_price)
            : null,
          priced: process.unit_price !== null,
          priceStatus:
            process.unit_price === null
              ? 'unpriced'
              : process.unit_price.equals(0)
                ? 'zero'
                : 'priced',
          hasReported: process.has_reported,
        })),
        bundles: [],
      };
    }

    const process = processes.find((item) => item.id === styleProcessId);
    if (!process) {
      throw BusinessException.notFound(
        'STYLE_PROCESS_NOT_FOUND',
        '该工序不属于当前款式',
      );
    }

    const [bundles, activeReports] = await this.prisma.$transaction([
      this.prisma.bundles.findMany({
        where: { company_id: employee.companyId, style_id: styleId },
        select: {
          id: true,
          bundle_no: true,
          size: true,
          quantity: true,
          remark: true,
          has_reported: true,
        },
        orderBy: { bundle_no: 'asc' },
      }),
      this.prisma.reports.findMany({
        where: {
          company_id: employee.companyId,
          style_id: styleId,
          style_process_id: styleProcessId,
          status: { in: ['pending', 'approved'] },
        },
        select: {
          id: true,
          bundle_id: true,
          employee_id: true,
          status: true,
          employees: { select: { name: true } },
        },
      }),
    ]);

    const activeMap = new Map(
      activeReports.map((report) => [report.bundle_id, report]),
    );

    return {
      style: { id: style.id, name: style.name, styleNo: style.style_no },
      recentProcessIds,
      process: {
        id: process.id,
        name: process.name,
        unitPrice: process.unit_price
          ? formatUnitPrice(process.unit_price)
          : null,
        priced: process.unit_price !== null,
      },
      bundles: bundles.map((bundle) => {
        const active = activeMap.get(bundle.id);
        return {
          id: bundle.id,
          bundleNo: bundle.bundle_no,
          size: bundle.size,
          quantity: bundle.quantity,
          remark: bundle.remark,
          reported: Boolean(active),
          reportedByMe: active?.employee_id === employee.id,
          reportedStatus: active?.status ?? null,
          activeReportId: active?.id ?? null,
          reportedByName: active
            ? active.employee_id === employee.id
              ? employee.name
              : active.employees.name
            : null,
        };
      }),
    };
  }

  /** 款式新能力开关：两端据此决定是否展示经营信息/成本区块（迁移 0004） */
  async getStyleFeatures(user: AuthUser) {
    await this.access.requireAdmin(user);

    const capabilities = await this.capabilities.get();

    return {
      basicInfoEnabled: capabilities.styleBasicInfo,
      otherCostsEnabled: capabilities.styleOtherCosts,
    };
  }

  /** 其他成本列表：未迁移时返回空列表 + enabled=false，不报错（AC-09） */
  async listOtherCosts(user: AuthUser, styleId: string) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.access.getStyleOrThrow(admin.companyId, styleId);
    const capabilities = await this.capabilities.get();

    if (!capabilities.styleOtherCosts) {
      return { items: [], total: '0.000', enabled: false };
    }

    const items = await this.readOtherCosts(admin.companyId, style.id);

    return {
      items,
      total: computeOtherCostTotal(items.map((item) => item.amount)).toFixed(3),
      enabled: true,
    };
  }

  async createOtherCost(
    user: AuthUser,
    styleId: string,
    dto: CreateStyleOtherCostDto,
  ) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.access.getStyleOrThrow(admin.companyId, styleId);
    const capabilities = await this.capabilities.get();

    if (!capabilities.styleOtherCosts) throw this.basicMigrationRequired();
    this.assertCostWritable(style.status);

    const count = await this.countOtherCosts(admin.companyId, style.id);
    if (count >= OTHER_COST_LIMIT) {
      throw BusinessException.conflict(
        'STYLE_OTHER_COST_LIMIT',
        `单个款式最多添加 ${OTHER_COST_LIMIT} 条其他成本，请先删除不用的记录`,
        { limit: OTHER_COST_LIMIT, current: count },
      );
    }

    const costId = newId();
    const sortOrder = dto.sortOrder ?? null;

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO style_other_costs (
            id, company_id, style_id, name, amount, sort_order, created_at, updated_at
          )
          VALUES (
            ${costId}::uuid,
            ${admin.companyId}::uuid,
            ${style.id}::uuid,
            ${dto.name},
            ${dto.amount}::numeric,
            COALESCE(
              ${sortOrder}::int,
              (
                SELECT COALESCE(MAX(sort_order), 0) + ${OTHER_COST_SORT_STEP}
                FROM style_other_costs
                WHERE company_id = ${admin.companyId}::uuid
                  AND style_id = ${style.id}::uuid
              )
            ),
            now(),
            now()
          )
        `);

        await this.operationLog.record(
          {
            companyId: admin.companyId,
            operatorType: 'admin',
            operatorId: admin.id,
            actionType: 'style_cost_change',
            targetType: 'style',
            targetId: style.id,
            summary: `新增其他成本：${style.name} / ${dto.name}`,
            detail: {
              action: 'create',
              costId,
              name: dto.name,
              amount: formatDecimal3(dto.amount),
            },
          },
          tx,
        );
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw BusinessException.conflict(
          'STYLE_OTHER_COST_DUPLICATE',
          '该成本名称已存在，请换一个名称',
        );
      }
      throw error;
    }

    const item = await this.findOtherCost(
      admin.companyId,
      style.id,
      costId,
    );

    return { message: '其他成本已添加', item };
  }

  async updateOtherCost(
    user: AuthUser,
    styleId: string,
    costId: string,
    dto: UpdateStyleOtherCostDto,
  ) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.access.getStyleOrThrow(admin.companyId, styleId);
    const capabilities = await this.capabilities.get();

    if (!capabilities.styleOtherCosts) throw this.basicMigrationRequired();
    this.assertCostWritable(style.status);

    const before = await this.findOtherCost(admin.companyId, style.id, costId);

    const assignments: Prisma.Sql[] = [];
    if (dto.name !== undefined) {
      assignments.push(Prisma.sql`name = ${dto.name}`);
    }
    if (dto.amount !== undefined) {
      assignments.push(Prisma.sql`amount = ${dto.amount}::numeric`);
    }
    if (dto.sortOrder !== undefined) {
      assignments.push(Prisma.sql`sort_order = ${dto.sortOrder}::int`);
    }

    if (assignments.length === 0) {
      return { message: '其他成本未变更', item: before };
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw(Prisma.sql`
          UPDATE style_other_costs
          SET ${Prisma.join(assignments, ', ')}, updated_at = now()
          WHERE company_id = ${admin.companyId}::uuid
            AND style_id = ${style.id}::uuid
            AND id = ${costId}::uuid
        `);

        await this.operationLog.record(
          {
            companyId: admin.companyId,
            operatorType: 'admin',
            operatorId: admin.id,
            actionType: 'style_cost_change',
            targetType: 'style',
            targetId: style.id,
            summary: `修改其他成本：${style.name} / ${dto.name ?? before.name}`,
            detail: {
              action: 'update',
              costId,
              before,
              after: {
                name: dto.name ?? before.name,
                amount:
                  dto.amount !== undefined
                    ? formatDecimal3(dto.amount)
                    : before.amount,
                sortOrder: dto.sortOrder ?? before.sortOrder,
              },
            },
          },
          tx,
        );
      });
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw BusinessException.conflict(
          'STYLE_OTHER_COST_DUPLICATE',
          '该成本名称已存在，请换一个名称',
        );
      }
      throw error;
    }

    const item = await this.findOtherCost(admin.companyId, style.id, costId);

    return { message: '其他成本已更新', item };
  }

  async deleteOtherCost(user: AuthUser, styleId: string, costId: string) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.access.getStyleOrThrow(admin.companyId, styleId);
    const capabilities = await this.capabilities.get();

    if (!capabilities.styleOtherCosts) throw this.basicMigrationRequired();
    this.assertCostWritable(style.status);

    const before = await this.findOtherCost(admin.companyId, style.id, costId);

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`
        DELETE FROM style_other_costs
        WHERE company_id = ${admin.companyId}::uuid
          AND style_id = ${style.id}::uuid
          AND id = ${costId}::uuid
      `);

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'style_cost_change',
          targetType: 'style',
          targetId: style.id,
          summary: `删除其他成本：${style.name} / ${before.name}`,
          detail: { action: 'delete', costId, before },
        },
        tx,
      );
    });

    return { message: '其他成本已删除', deletedId: costId };
  }

  /** 该员工近 30 天在该款式的报工次数 Top5 工序（供小程序「常用」分组） */
  private async listRecentProcessIds(
    companyId: string,
    employeeId: string,
    styleId: string,
  ): Promise<string[]> {
    const since = new Date(
      Date.now() - RECENT_PROCESS_DAYS * 24 * 60 * 60 * 1000,
    );

    const rows = await this.prisma.reports.groupBy({
      by: ['style_process_id'],
      where: {
        company_id: companyId,
        employee_id: employeeId,
        style_id: styleId,
        status: { in: ['pending', 'approved'] },
        created_at: { gte: since },
      },
      _count: { _all: true },
      orderBy: { _count: { style_process_id: 'desc' } },
      take: RECENT_PROCESS_LIMIT,
    });

    return rows.map((row) => row.style_process_id);
  }

  private async countOtherCosts(
    companyId: string,
    styleId: string,
  ): Promise<number> {
    const rows = await this.prisma.$queryRaw<Array<{ count: number }>>(
      Prisma.sql`
        SELECT COUNT(*)::int AS count
        FROM style_other_costs
        WHERE company_id = ${companyId}::uuid
          AND style_id = ${styleId}::uuid
      `,
    );

    return Number(rows[0]?.count ?? 0);
  }

  private async findOtherCost(
    companyId: string,
    styleId: string,
    costId: string,
  ): Promise<StyleOtherCostItem> {
    const rows = await this.prisma.$queryRaw<StyleOtherCostRow[]>(Prisma.sql`
      SELECT id, name, amount::text AS amount, sort_order
      FROM style_other_costs
      WHERE company_id = ${companyId}::uuid
        AND style_id = ${styleId}::uuid
        AND id = ${costId}::uuid
    `);

    const row = rows[0];
    if (!row) {
      throw BusinessException.notFound(
        'STYLE_OTHER_COST_NOT_FOUND',
        '其他成本记录不存在',
      );
    }

    return {
      id: row.id,
      name: row.name,
      amount: formatDecimal3(row.amount),
      sortOrder: row.sort_order,
    };
  }

  /** 校验收货范围：员工所属车间必须被款式允许 */
  async assertEmployeeStyleScope(
    companyId: string,
    employeeId: string,
    styleId: string,
  ) {
    const style = await this.prisma.styles.findFirst({
      where: { id: styleId, company_id: companyId },
      select: {
        id: true,
        name: true,
        style_no: true,
        status: true,
        production_scope: true,
        style_workshops: { select: { workshop_id: true } },
      },
    });

    if (!style) {
      throw BusinessException.notFound('STYLE_NOT_FOUND', '款式不存在');
    }

    if (style.status !== 'production') {
      throw BusinessException.conflict(
        'STYLE_NOT_PRODUCTION',
        '该款式已不在生产中，不能继续报工',
      );
    }

    if (style.production_scope === 'workshops') {
      const workshopRows = await this.prisma.employee_workshops.findMany({
        where: { company_id: companyId, employee_id: employeeId },
        select: { workshop_id: true },
      });

      const allowed = new Set(
        style.style_workshops.map((item) => item.workshop_id),
      );
      const matched = workshopRows.some((row) => allowed.has(row.workshop_id));

      if (!matched) {
        throw BusinessException.forbidden(
          'INVALID_WORKSHOP_SCOPE',
          '你所属的车间不在该款式的生产范围内，无法报工。如需参与请联系管理员调整车间或款式生产范围。',
        );
      }
    }

    return style;
  }
}

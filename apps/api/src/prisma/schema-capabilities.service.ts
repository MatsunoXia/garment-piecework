import { Injectable } from '@nestjs/common';

import { PrismaService } from './prisma.service.js';

/** 能力探测结果缓存时长：迁移执行后最多 60 秒自动生效，无需重启服务 */
export const SCHEMA_CAPABILITIES_TTL_MS = 60_000;

export interface SchemaCapabilities {
  /** style_processes.unit_price 是否已允许 NULL（迁移 0002） */
  nullableProcessPrice: boolean;
  /** process_groups 表是否存在（迁移 0002） */
  processGroups: boolean;
  /** style_processes.group_id 列是否存在（迁移 0002） */
  processGroupColumn: boolean;
  /** bundle_number_counters 表是否存在（迁移 0003） */
  bundleNumberCounter: boolean;
  /** styles 四个经营信息列是否【全部】存在（迁移 0004） */
  styleBasicInfo: boolean;
  /** style_other_costs 表是否存在（迁移 0004） */
  styleOtherCosts: boolean;
}

interface CapabilityRow {
  nullable_price: boolean;
  process_groups: boolean;
  group_column: boolean;
  bundle_counter: boolean;
  style_basic_columns: number | string | null;
  style_other_costs: boolean;
}

/**
 * 数据库结构能力探测。
 * 迁移未执行时新功能应返回明确的“需要迁移”错误，不能让旧功能崩溃。
 *
 * 结果缓存 {@link SCHEMA_CAPABILITIES_TTL_MS}（60 秒）：既要避免每个请求都查
 * information_schema，又要保证迁移执行后无需重启即可自动生效。
 */
@Injectable()
export class SchemaCapabilitiesService {
  private cached: SchemaCapabilities | null = null;

  private cachedAt = 0;

  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<SchemaCapabilities> {
    if (this.cached && Date.now() - this.cachedAt < SCHEMA_CAPABILITIES_TTL_MS) {
      return this.cached;
    }

    // 单条查询探测全部能力，减少一次请求内的往返
    const rows = await this.prisma.$queryRaw<CapabilityRow[]>`
      SELECT
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'style_processes'
            AND column_name = 'unit_price'
            AND is_nullable = 'YES'
        ) AS nullable_price,
        EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'process_groups'
        ) AS process_groups,
        EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'style_processes'
            AND column_name = 'group_id'
        ) AS group_column,
        EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'bundle_number_counters'
        ) AS bundle_counter,
        (
          SELECT COUNT(*)::int FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'styles'
            AND column_name IN (
              'customer_name',
              'order_quantity',
              'whole_garment_price',
              'expected_delivery_date'
            )
        ) AS style_basic_columns,
        EXISTS (
          SELECT 1 FROM information_schema.tables
          WHERE table_schema = 'public' AND table_name = 'style_other_costs'
        ) AS style_other_costs
    `;

    const row = rows[0];
    const basicColumnCount = Number(row?.style_basic_columns ?? 0);

    this.cached = {
      nullableProcessPrice: Boolean(row?.nullable_price),
      processGroups: Boolean(row?.process_groups),
      processGroupColumn: Boolean(row?.group_column),
      bundleNumberCounter: Boolean(row?.bundle_counter),
      // 四列必须同时存在，只查 customer_name 会把半个迁移当成已完成
      styleBasicInfo: basicColumnCount >= 4,
      styleOtherCosts: Boolean(row?.style_other_costs),
    };
    this.cachedAt = Date.now();

    return this.cached;
  }

  /** 测试或迁移后需要重新探测时调用 */
  reset(): void {
    this.cached = null;
    this.cachedAt = 0;
  }
}

import { HttpStatus, Injectable } from '@nestjs/common';

import { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { AccessService } from '../common/auth/access.service.js';
import { BusinessException } from '../common/http/business.exception.js';
import { OperationLogService } from '../common/logging/operation-log.service.js';
import { newId } from '../common/utils/token.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SchemaCapabilitiesService } from '../prisma/schema-capabilities.service.js';
import {
  CreateProcessGroupDto,
  UpdateProcessGroupDto,
} from './dto/process-group.dto.js';

/**
 * 公司级工序分组（迁移 0002 新增表）。
 * 分组只是辅助浏览，不是工序创建的前置条件。
 */
@Injectable()
export class ProcessGroupsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly capabilities: SchemaCapabilitiesService,
    private readonly operationLog: OperationLogService,
  ) {}

  private async assertAvailable(): Promise<void> {
    const capabilities = await this.capabilities.get();
    if (!capabilities.processGroups) {
      throw new BusinessException(
        'PROCESS_GROUP_MIGRATION_REQUIRED',
        '工序分组功能需要先执行迁移 0002（process_groups 表尚未创建）',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  async list(user: AuthUser) {
    const admin = await this.access.requireAdmin(user);
    await this.assertAvailable();

    const rows = await this.prisma.$queryRaw<
      Array<{
        id: string;
        name: string;
        sort_order: number;
        usage_count: number;
      }>
    >(Prisma.sql`
      SELECT g.id,
             g.name,
             g.sort_order,
             COUNT(sp.id)::int AS usage_count
      FROM process_groups g
      LEFT JOIN style_processes sp
        ON sp.company_id = g.company_id AND sp.group_id = g.id
      WHERE g.company_id = ${admin.companyId}::uuid
      GROUP BY g.id, g.name, g.sort_order
      ORDER BY g.sort_order ASC, g.name ASC
    `);

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      sortOrder: row.sort_order,
      usageCount: row.usage_count,
    }));
  }

  async create(user: AuthUser, dto: CreateProcessGroupDto) {
    const admin = await this.access.requireAdmin(user);
    await this.assertAvailable();

    const name = dto.name.trim();

    const duplicate = await this.prisma.$queryRaw<Array<{ id: string }>>(
      Prisma.sql`
        SELECT id FROM process_groups
        WHERE company_id = ${admin.companyId}::uuid AND name = ${name}
        LIMIT 1
      `,
    );

    if (duplicate[0]) {
      throw BusinessException.conflict(
        'PROCESS_GROUP_NAME_EXISTS',
        '同一公司内工序分组名称不能重复',
      );
    }

    const id = newId();

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO process_groups (id, company_id, name, sort_order, created_at, updated_at)
        VALUES (${id}::uuid, ${admin.companyId}::uuid, ${name}, ${dto.sortOrder ?? 0}, now(), now())
      `);

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'process_group.create',
          targetType: 'process_group',
          targetId: id,
          summary: `创建工序分组：${name}`,
        },
        tx,
      );
    });

    return { id, name, message: '工序分组已创建' };
  }

  async update(user: AuthUser, groupId: string, dto: UpdateProcessGroupDto) {
    const admin = await this.access.requireAdmin(user);
    await this.assertAvailable();

    const groups = await this.prisma.$queryRaw<
      Array<{ id: string; name: string }>
    >(Prisma.sql`
      SELECT id, name FROM process_groups
      WHERE company_id = ${admin.companyId}::uuid AND id = ${groupId}::uuid
      LIMIT 1
    `);

    const group = groups[0];
    if (!group) {
      throw BusinessException.notFound('PROCESS_GROUP_NOT_FOUND', '工序分组不存在');
    }

    const name = dto.name?.trim() ?? group.name;

    if (dto.name !== undefined) {
      const duplicate = await this.prisma.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`
          SELECT id FROM process_groups
          WHERE company_id = ${admin.companyId}::uuid
            AND name = ${name}
            AND id <> ${group.id}::uuid
          LIMIT 1
        `,
      );
      if (duplicate[0]) {
        throw BusinessException.conflict(
          'PROCESS_GROUP_NAME_EXISTS',
          '同一公司内工序分组名称不能重复',
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`
        UPDATE process_groups
        SET name = ${name},
            sort_order = COALESCE(${dto.sortOrder ?? null}::int, sort_order),
            updated_at = now()
        WHERE company_id = ${admin.companyId}::uuid AND id = ${group.id}::uuid
      `);

      if (dto.name !== undefined && dto.name.trim() !== group.name) {
        await tx.$executeRaw(Prisma.sql`
          UPDATE style_processes
          SET group_name = ${name}, updated_at = now()
          WHERE company_id = ${admin.companyId}::uuid AND group_id = ${group.id}::uuid
        `);
      }

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'process_group.update',
          targetType: 'process_group',
          targetId: group.id,
          summary: `修改工序分组：${group.name} → ${name}`,
          detail: { before: group.name, after: name },
        },
        tx,
      );
    });

    return { message: '工序分组已更新' };
  }

  async remove(user: AuthUser, groupId: string) {
    const admin = await this.access.requireAdmin(user);
    await this.assertAvailable();

    const groups = await this.prisma.$queryRaw<
      Array<{ id: string; name: string }>
    >(Prisma.sql`
      SELECT id, name FROM process_groups
      WHERE company_id = ${admin.companyId}::uuid AND id = ${groupId}::uuid
      LIMIT 1
    `);

    const group = groups[0];
    if (!group) {
      throw BusinessException.notFound('PROCESS_GROUP_NOT_FOUND', '工序分组不存在');
    }

    await this.prisma.$transaction(async (tx) => {
      const unlinked = await tx.$executeRaw(Prisma.sql`
        UPDATE style_processes
        SET group_id = NULL, group_name = NULL, updated_at = now()
        WHERE company_id = ${admin.companyId}::uuid AND group_id = ${group.id}::uuid
      `);

      await tx.$executeRaw(Prisma.sql`
        DELETE FROM process_groups
        WHERE company_id = ${admin.companyId}::uuid AND id = ${group.id}::uuid
      `);

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'process_group.delete',
          targetType: 'process_group',
          targetId: group.id,
          summary: `删除工序分组：${group.name}（解除 ${unlinked} 道工序关联）`,
          detail: { unlinkedProcesses: unlinked },
        },
        tx,
      );
    });

    return { message: '工序分组已删除，原工序保留' };
  }
}

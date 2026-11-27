import { Injectable } from '@nestjs/common';

import { AuthUser } from '../auth/interfaces/auth-user.interface.js';
import { AccessService } from '../common/auth/access.service.js';
import { pageResult } from '../common/dto/pagination.dto.js';
import { BusinessException } from '../common/http/business.exception.js';
import { OperationLogService } from '../common/logging/operation-log.service.js';
import { dateRangeFilter } from '../common/utils/dates.js';
import {
  formatAmount,
  toDecimal,
} from '../common/utils/money.js';
import { newId } from '../common/utils/token.js';
import { Prisma } from '../generated/prisma/client.js';
import { PayrollService } from '../payroll/payroll.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StylesService } from '../styles/styles.service.js';
import {
  CreateSettlementDto,
  ListSettlementsQueryDto,
  UpdateSettlementDto,
} from './dto/settlement.dto.js';

@Injectable()
export class SettlementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly payroll: PayrollService,
    private readonly styles: StylesService,
    private readonly operationLog: OperationLogService,
  ) {}

  /** 创建结算：员工 + 款式，只统计已通过报工，金额由后端精确计算 */
  async createSettlement(user: AuthUser, dto: CreateSettlementDto) {
    const admin = await this.access.requireAdmin(user);

    const style = await this.prisma.styles.findFirst({
      where: { id: dto.styleId, company_id: admin.companyId },
      select: { id: true, name: true, style_no: true, status: true },
    });

    if (!style) {
      throw BusinessException.notFound('STYLE_NOT_FOUND', '款式不存在');
    }

    if (style.status !== 'completed' && style.status !== 'settled') {
      throw BusinessException.conflict(
        'STYLE_NOT_COMPLETED',
        '款式尚未标记完成，不能进行结算。请先处理完待审核报工与争议并标记款式完成。',
      );
    }

    const employee = await this.access.getEmployeeOrThrow(
      admin.companyId,
      dto.employeeId,
    );

    const existing = await this.prisma.settlements.findFirst({
      where: {
        company_id: admin.companyId,
        style_id: style.id,
        employee_id: employee.id,
      },
      select: { id: true },
    });

    if (existing) {
      throw BusinessException.conflict(
        'SETTLEMENT_ALREADY_EXISTS',
        '该员工该款式已经结算，不能重复结算',
        { settlementId: existing.id },
      );
    }

    const detail = await this.payroll.computeDetail(
      admin.companyId,
      style.id,
      employee.id,
    );

    if (detail.reports.length === 0) {
      throw BusinessException.badRequest(
        'NO_APPROVED_REPORTS',
        '该员工在该款式下没有已审核通过的报工，无需结算',
      );
    }

    const settlementId = newId();
    const totalAmount = toDecimal(detail.totalAmount);

    const result = await this.prisma.$transaction(async (tx) => {
      await tx.settlements.create({
        data: {
          id: settlementId,
          company_id: admin.companyId,
          style_id: style.id,
          employee_id: employee.id,
          total_amount: totalAmount,
          payment_method: dto.paymentMethod,
          operator_admin_id: admin.id,
          remark: dto.remark?.trim() || null,
        },
      });

      if (detail.processes.length > 0) {
        await tx.settlement_process_items.createMany({
          data: detail.processes.map((process) => ({
            id: newId(),
            company_id: admin.companyId,
            settlement_id: settlementId,
            process_name: process.processName,
            group_name: process.groupName,
            quantity: process.quantity,
            unit_price: toDecimal(process.unitPrice),
            amount: toDecimal(process.amount),
          })),
        });
      }

      await tx.settlement_report_items.createMany({
        data: detail.reports.map((report) => ({
          id: newId(),
          company_id: admin.companyId,
          settlement_id: settlementId,
          report_id: report.reportId,
          process_name: report.processName,
          bundle_no: report.bundleNo,
          size: report.size,
          quantity: report.quantity,
          unit_price: toDecimal(report.unitPrice),
          amount: toDecimal(report.amount),
        })),
      });

      await this.operationLog.record(
        {
          companyId: admin.companyId,
          operatorType: 'admin',
          operatorId: admin.id,
          actionType: 'settlement.create',
          targetType: 'settlement',
          targetId: settlementId,
          summary: `创建结算：${employee.name}（${employee.employee_no}） · ${style.name}（${style.style_no}），金额 ¥${detail.totalAmount}`,
          detail: {
            employeeId: employee.id,
            styleId: style.id,
            totalAmount: detail.totalAmount,
            paymentMethod: dto.paymentMethod,
            reportCount: detail.reports.length,
            processCount: detail.processes.length,
          },
        },
        tx,
      );

      const settled = await this.styles.tryMarkStyleSettled(
        tx,
        admin.companyId,
        style.id,
        admin.id,
      );

      return { settled };
    });

    return {
      id: settlementId,
      totalAmount: detail.totalAmount,
      styleSettled: result.settled,
      notice:
        '结算表示已在线下完成工资发放，系统不执行实际付款。如后续修改工价，系统金额会同步更新，实际已发放金额请线下核对差额。',
    };
  }

  async listSettlements(user: AuthUser, query: ListSettlementsQueryDto) {
    const admin = await this.access.requireAdmin(user);
    const settledAtRange = dateRangeFilter(query.dateFrom, query.dateTo);

    const where: Prisma.settlementsWhereInput = {
      company_id: admin.companyId,
      ...(query.styleId ? { style_id: query.styleId } : {}),
      ...(query.employeeId ? { employee_id: query.employeeId } : {}),
      ...(query.paymentMethod ? { payment_method: query.paymentMethod } : {}),
      ...(query.keyword
        ? {
            OR: [
              { employees: { name: { contains: query.keyword, mode: 'insensitive' } } },
              { styles: { name: { contains: query.keyword, mode: 'insensitive' } } },
              { styles: { style_no: { contains: query.keyword, mode: 'insensitive' } } },
            ],
          }
        : {}),
      ...(settledAtRange ? { settled_at: settledAtRange } : {}),
    };

    const [rows, total, aggregate] = await this.prisma.$transaction([
      this.prisma.settlements.findMany({
        where,
        select: {
          id: true,
          total_amount: true,
          payment_method: true,
          settled_at: true,
          remark: true,
          employees: { select: { id: true, name: true, employee_no: true } },
          styles: { select: { id: true, name: true, style_no: true, status: true } },
          admins: { select: { name: true } },
          _count: { select: { settlement_report_items: true } },
        },
        orderBy: { settled_at: 'desc' },
        skip: query.skip,
        take: query.take,
      }),
      this.prisma.settlements.count({ where }),
      this.prisma.settlements.aggregate({
        where,
        _sum: { total_amount: true },
      }),
    ]);

    return {
      ...pageResult(
        rows.map((row) => ({
          id: row.id,
          totalAmount: row.total_amount.toFixed(2),
          paymentMethod: row.payment_method,
          settledAt: row.settled_at,
          remark: row.remark,
          employee: row.employees,
          style: row.styles,
          operator: row.admins?.name ?? null,
          reportCount: row._count.settlement_report_items,
        })),
        total,
        query,
      ),
      summary: {
        totalAmount: formatAmount(aggregate._sum.total_amount ?? 0),
      },
    };
  }

  /** 待结算员工：该款有已通过报工但尚未结算的员工 */
  async listPendingSettlements(user: AuthUser, styleId: string) {
    const admin = await this.access.requireAdmin(user);
    const style = await this.access.getStyleOrThrow(admin.companyId, styleId);

    const rows = await this.payroll.getStyleEmployeeSummaries(
      admin.companyId,
      style.id,
    );
    const pending = rows.filter((row) => !row.settled);

    return {
      style: {
        id: style.id,
        name: style.name,
        styleNo: style.style_no,
        status: style.status,
      },
      items: pending,
      settledCount: rows.length - pending.length,
      totalCount: rows.length,
      canSettle: style.status === 'completed' || style.status === 'settled',
    };
  }

  async getSettlement(user: AuthUser, settlementId: string) {    const admin = await this.access.requireAdmin(user);

    const settlement = await this.prisma.settlements.findFirst({
      where: { id: settlementId, company_id: admin.companyId },
      select: {
        id: true,
        total_amount: true,
        payment_method: true,
        settled_at: true,
        remark: true,
        created_at: true,
        employees: { select: { id: true, name: true, employee_no: true, status: true } },
        styles: { select: { id: true, name: true, style_no: true, status: true } },
        admins: { select: { name: true } },
        settlement_process_items: {
          select: {
            id: true,
            process_name: true,
            group_name: true,
            quantity: true,
            unit_price: true,
            amount: true,
          },
          orderBy: { process_name: 'asc' },
        },
        settlement_report_items: {
          select: {
            id: true,
            report_id: true,
            process_name: true,
            bundle_no: true,
            size: true,
            quantity: true,
            unit_price: true,
            amount: true,
          },
          orderBy: [{ process_name: 'asc' }, { bundle_no: 'asc' }],
        },
      },
    });

    if (!settlement) {
      throw BusinessException.notFound('SETTLEMENT_NOT_FOUND', '结算记录不存在');
    }

    const [current, adjustments] = await Promise.all([
      this.payroll.computeDetail(
        admin.companyId,
        settlement.styles.id,
        settlement.employees.id,
      ),
      this.prisma.operation_logs.findMany({
        where: {
          company_id: admin.companyId,
          action_type: { in: ['settlement.adjust', 'settlement.recalculate'] },
          target_type: 'settlement',
          target_id: settlement.id,
        },
        select: {
          id: true,
          action_type: true,
          summary: true,
          detail: true,
          created_at: true,
          operator_id: true,
        },
        orderBy: { created_at: 'desc' },
        take: 50,
      }),
    ]);

    return {
      id: settlement.id,
      totalAmount: settlement.total_amount.toFixed(2),
      paymentMethod: settlement.payment_method,
      settledAt: settlement.settled_at,
      remark: settlement.remark,
      createdAt: settlement.created_at,
      employee: settlement.employees,
      style: settlement.styles,
      operator: settlement.admins?.name ?? null,
      processItems: settlement.settlement_process_items.map((item) => ({
        id: item.id,
        processName: item.process_name,
        groupName: item.group_name,
        quantity: item.quantity,
        unitPrice: item.unit_price.toFixed(3),
        amount: item.amount.toFixed(3),
      })),
      reportItems: settlement.settlement_report_items.map((item) => ({
        id: item.id,
        reportId: item.report_id,
        processName: item.process_name,
        bundleNo: item.bundle_no,
        size: item.size,
        quantity: item.quantity,
        unitPrice: item.unit_price.toFixed(3),
        amount: item.amount.toFixed(3),
      })),
      currentAmount: current.totalAmount,
      difference: formatAmount(
        toDecimal(current.totalAmount).sub(
          toDecimal(settlement.total_amount),
        ),
      ),
      adjustments: adjustments.map((item) => ({
        id: item.id,
        actionType: item.action_type,
        summary: item.summary,
        detail: item.detail,
        createdAt: item.created_at,
      })),
    };
  }

  /** 修正结算记录：保留修改前后内容、操作者、时间与原因 */
  async createBatchSettlements(
    user: AuthUser,
    dto: {
      styleId: string;
      employeeIds: string[];
      paymentMethod: 'cash' | 'wechat_transfer' | 'other';
      remark?: string;
    },
  ) {
    const admin = await this.access.requireAdmin(user);

    const style = await this.prisma.styles.findFirst({
      where: { id: dto.styleId, company_id: admin.companyId },
      select: { id: true, name: true, style_no: true, status: true },
    });

    if (!style) {
      throw BusinessException.notFound('STYLE_NOT_FOUND', '款式不存在');
    }

    if (style.status !== 'completed' && style.status !== 'settled') {
      throw BusinessException.conflict(
        'STYLE_NOT_COMPLETED',
        '款式尚未标记完成，不能进行结算。请先处理完待审核报工、待处理争议和未定价工序，并标记款式完成。',
      );
    }

    const employeeIds = Array.from(new Set(dto.employeeIds));
    if (employeeIds.length === 0) {
      throw BusinessException.badRequest('EMPTY_EMPLOYEES', '请选择要结算的员工');
    }

    const existing = await this.prisma.settlements.findMany({
      where: {
        company_id: admin.companyId,
        style_id: style.id,
        employee_id: { in: employeeIds },
      },
      select: { employee_id: true },
    });

    if (existing.length > 0) {
      throw BusinessException.conflict(
        'SETTLEMENT_ALREADY_EXISTS',
        `有 ${existing.length} 名员工已结算该款式，请刷新后重新选择未结算员工`,
        { employeeIds: existing.map((item) => item.employee_id) },
      );
    }

    const prepared: Array<{
      employee: { id: string; name: string; employee_no: string };
      detail: Awaited<ReturnType<PayrollService['computeDetail']>>;
    }> = [];

    for (const employeeId of employeeIds) {
      const employee = await this.access.getEmployeeOrThrow(
        admin.companyId,
        employeeId,
      );

      if (employee.status !== 'active') {
        throw BusinessException.conflict(
          'EMPLOYEE_DISABLED',
          `员工「${employee.name}」已停用，不能结算`,
        );
      }

      const detail = await this.payroll.computeDetail(
        admin.companyId,
        style.id,
        employee.id,
      );

      if (detail.reports.length === 0) {
        throw BusinessException.badRequest(
          'NO_APPROVED_REPORTS',
          `员工「${employee.name}」在该款式下没有已审核通过的报工，无法结算`,
        );
      }

      prepared.push({ employee, detail });
    }

    const created = await this.prisma.$transaction(async (tx) => {
      const results: Array<{ employeeId: string; settlementId: string; totalAmount: string }> = [];

      for (const item of prepared) {
        const settlementId = newId();

        await tx.settlements.create({
          data: {
            id: settlementId,
            company_id: admin.companyId,
            style_id: style.id,
            employee_id: item.employee.id,
            total_amount: toDecimal(item.detail.totalAmount),
            payment_method: dto.paymentMethod,
            operator_admin_id: admin.id,
            remark: dto.remark?.trim() || null,
          },
        });

        if (item.detail.processes.length > 0) {
          await tx.settlement_process_items.createMany({
            data: item.detail.processes.map((process) => ({
              id: newId(),
              company_id: admin.companyId,
              settlement_id: settlementId,
              process_name: process.processName,
              group_name: process.groupName,
              quantity: process.quantity,
              unit_price: toDecimal(process.unitPrice),
              amount: toDecimal(process.amount),
            })),
          });
        }

        await tx.settlement_report_items.createMany({
          data: item.detail.reports.map((report) => ({
            id: newId(),
            company_id: admin.companyId,
            settlement_id: settlementId,
            report_id: report.reportId,
            process_name: report.processName,
            bundle_no: report.bundleNo,
            size: report.size,
            quantity: report.quantity,
            unit_price: toDecimal(report.unitPrice),
            amount: toDecimal(report.amount),
          })),
        });

        await this.operationLog.record(
          {
            companyId: admin.companyId,
            operatorType: 'admin',
            operatorId: admin.id,
            actionType: 'settlement.create',
            targetType: 'settlement',
            targetId: settlementId,
            summary: `批量结算：${item.employee.name}（${item.employee.employee_no}） · ${style.name}（${style.style_no}），金额 ¥${item.detail.totalAmount}`,
            detail: {
              employeeId: item.employee.id,
              styleId: style.id,
              totalAmount: item.detail.totalAmount,
              paymentMethod: dto.paymentMethod,
              batch: true,
            },
          },
          tx,
        );

        results.push({
          employeeId: item.employee.id,
          settlementId,
          totalAmount: item.detail.totalAmount,
        });
      }

      const settled = await this.styles.tryMarkStyleSettled(
        tx,
        admin.companyId,
        style.id,
        admin.id,
      );

      return { results, settled };
    });

    return {
      count: created.results.length,
      items: created.results,
      styleSettled: created.settled,
      message: `已结算 ${created.results.length} 名员工`,
    };
  }

  async updateSettlement(
    user: AuthUser,
    settlementId: string,
    dto: UpdateSettlementDto,
  ) {
    await this.access.requireAdmin(user);
    throw BusinessException.conflict(
      'SETTLEMENT_ADJUST_DISABLED',
      '结算修正、重新开启和差额补发暂未开放。已结算金额保持不变。',
    );
  }
}

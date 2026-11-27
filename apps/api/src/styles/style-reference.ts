import { Prisma } from '../generated/prisma/client.js';
import { toDecimal } from '../common/utils/money.js';

/**
 * 款式经营参考的纯计算函数（与 IO 无关，便于单测）。
 *
 * 口径（见增量 PRD 4.3）：
 *   工序总价   = Σ 非 NULL 的 unit_price（含 0）
 *   成本合计   = Σ amount
 *   差额       = 整件报价 − 工序总价
 *   毛利参考   = 整件报价 − 工序总价 − 成本合计
 * 报价为空时差额与毛利参考均为 null（前端展示“—”）。
 *
 * 全部使用 Prisma.Decimal 计算，出参统一 toFixed(3) 字符串，避免浮点误差。
 */

export type DecimalInput =
  | string
  | number
  | Prisma.Decimal
  | null
  | undefined;

export interface StyleReferenceInput {
  /** 整件报价，null/undefined 表示未填写 */
  wholeGarmentPrice: DecimalInput;
  /** 工序总价（Σ 非 NULL 单价），未传按 0 处理 */
  processTotalPrice: DecimalInput;
  /** 其他成本明细金额，未传按空数组处理 */
  otherCostAmounts?: readonly DecimalInput[];
}

export interface StyleReference {
  /** 工序总价，3 位小数字符串 */
  processTotalPrice: string;
  /** 其他成本合计，3 位小数字符串 */
  otherCostTotal: string;
  /** 报价 − 工序总价；报价为空时为 null */
  quoteDiff: string | null;
  /** 报价 − 工序总价 − 成本合计；报价为空时为 null */
  referenceMargin: string | null;
}

/** 三位小数字符串（与 NUMERIC(12,3) 一致） */
export function formatDecimal3(value: DecimalInput): string {
  return toDecimal(value).toFixed(3);
}

/** 其他成本合计（金额可为 0，null/undefined 视为 0） */
export function computeOtherCostTotal(
  amounts: readonly DecimalInput[] = [],
): Prisma.Decimal {
  return amounts.reduce<Prisma.Decimal>(
    (total, amount) => total.add(toDecimal(amount)),
    new Prisma.Decimal(0),
  );
}

/** 差额 = 报价 − 工序总价；报价为空返回 null */
export function computeQuoteDiff(
  wholeGarmentPrice: DecimalInput,
  processTotalPrice: DecimalInput,
): string | null {
  if (wholeGarmentPrice === null || wholeGarmentPrice === undefined) {
    return null;
  }

  return toDecimal(wholeGarmentPrice)
    .minus(toDecimal(processTotalPrice))
    .toFixed(3);
}

/** 毛利参考 = 报价 − 工序总价 − 成本合计；报价为空返回 null */
export function computeReferenceMargin(
  wholeGarmentPrice: DecimalInput,
  processTotalPrice: DecimalInput,
  otherCostTotal: DecimalInput,
): string | null {
  if (wholeGarmentPrice === null || wholeGarmentPrice === undefined) {
    return null;
  }

  return toDecimal(wholeGarmentPrice)
    .minus(toDecimal(processTotalPrice))
    .minus(toDecimal(otherCostTotal))
    .toFixed(3);
}

/** 一次性计算经营参考的全部指标 */
export function buildStyleReference(
  input: StyleReferenceInput,
): StyleReference {
  const processTotal = toDecimal(input.processTotalPrice);
  const otherCostTotal = computeOtherCostTotal(input.otherCostAmounts ?? []);

  return {
    processTotalPrice: processTotal.toFixed(3),
    otherCostTotal: otherCostTotal.toFixed(3),
    quoteDiff: computeQuoteDiff(input.wholeGarmentPrice, processTotal),
    referenceMargin: computeReferenceMargin(
      input.wholeGarmentPrice,
      processTotal,
      otherCostTotal,
    ),
  };
}

/**
 * 校验 YYYY-MM-DD 是否为真实存在的日期。
 * 允许早于今天（补录历史交期），但拒绝 2026-02-30 这类不存在的日期。
 */
export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

  const [year, month, day] = value.split('-').map((part) => Number(part));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

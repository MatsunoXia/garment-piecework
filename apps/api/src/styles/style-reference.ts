import { Prisma } from '../generated/prisma/client.js';
import { toDecimal } from '../common/utils/money.js';

/**
 * 款式经营参考的纯计算函数（与 IO 无关，便于单测）。
 *
 * 口径（2026-12-04 修正第二版，按「整单」为主口径）：
 *   工序总价     = Σ 非 NULL 的 unit_price（含 0）—— **单件**成本
 *   成本合计     = Σ amount —— **整单**成本（面料/辅料/印染等按单填写）
 *   差额         = 整件报价 − 工序总价（单件口径，不涉及件数）
 *   整单毛利参考 = (整件报价 − 工序总价) × 订单件数 − 成本合计
 *   单件毛利参考 = 整单毛利参考 ÷ 订单件数（仅展示用）
 *
 * 为什么先乘件数再减成本，而不是「先算单件成本再乘回去」：
 *   前者全程只有一次四舍五入，后者要先做一次除法（其他成本 ÷ 件数），
 *   除不尽时（如 100 ÷ 7）误差会被乘回去放大。两条公式在数学上等价，
 *   但整单口径不丢精度。
 *
 * 边界：
 *   报价为空  → 差额与毛利均为 null；
 *   件数为空/0 → 整单毛利、单件毛利、单件成本为 null（前端提示补件数）；
 *   差额只与报价、工序总价有关，不受件数影响。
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
  /** 单件工序总价（Σ 非 NULL 单价），未传按 0 处理 */
  processTotalPrice: DecimalInput;
  /** 订单件数，用于把整单其他成本摊到单件；null/0 表示未填写 */
  orderQuantity?: number | null;
  /** 其他成本明细金额（每项是整单金额），未传按空数组处理 */
  otherCostAmounts?: readonly DecimalInput[];
}

export interface StyleReference {
  /** 单件工序总价，3 位小数字符串 */
  processTotalPrice: string;
  /** 其他成本合计（整单），3 位小数字符串 */
  otherCostTotal: string;
  /** 单件分摊的其他成本（仅展示）= 成本合计 ÷ 件数；件数缺失时为 null */
  otherCostPerPiece: string | null;
  /** 报价 − 工序总价（单件）；报价为空时为 null */
  quoteDiff: string | null;
  /** 整单毛利参考 = (报价 − 工序总价) × 件数 − 成本合计；报价或件数缺失时为 null */
  referenceMarginTotal: string | null;
  /** 单件毛利参考 = 整单毛利 ÷ 件数（仅展示）；报价或件数缺失时为 null */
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

/** 是否为有效件数（正整数） */
function isValidQuantity(qty: number | null | undefined): qty is number {
  return qty !== null && qty !== undefined && Number.isFinite(qty) && qty > 0;
}

/** 单件分摊成本 = 成本合计 ÷ 件数（仅展示用）；件数缺失或 ≤0 返回 null */
export function computeOtherCostPerPiece(
  otherCostTotal: DecimalInput,
  orderQuantity: number | null | undefined,
): string | null {
  if (!isValidQuantity(orderQuantity)) return null;

  return toDecimal(otherCostTotal)
    .div(orderQuantity)
    .toDecimalPlaces(3)
    .toFixed(3);
}

/**
 * 整单毛利参考 = (整件报价 − 工序总价) × 件数 − 成本合计。
 * 只在最后做一次四舍五入，避免「先分摊再乘回」的精度损耗。
 * 报价为空或件数缺失返回 null。
 */
export function computeReferenceMarginTotal(
  wholeGarmentPrice: DecimalInput,
  processTotalPrice: DecimalInput,
  otherCostTotal: DecimalInput,
  orderQuantity: number | null | undefined,
): string | null {
  if (wholeGarmentPrice === null || wholeGarmentPrice === undefined) {
    return null;
  }
  if (!isValidQuantity(orderQuantity)) return null;

  return toDecimal(wholeGarmentPrice)
    .minus(toDecimal(processTotalPrice))
    .mul(orderQuantity)
    .minus(toDecimal(otherCostTotal))
    .toDecimalPlaces(3)
    .toFixed(3);
}

/** 单件毛利参考 = 整单毛利 ÷ 件数（仅展示）；任一缺失返回 null */
export function computeReferenceMargin(
  referenceMarginTotal: string | null,
  orderQuantity: number | null | undefined,
): string | null {
  if (referenceMarginTotal === null) return null;
  if (!isValidQuantity(orderQuantity)) return null;

  return toDecimal(referenceMarginTotal)
    .div(orderQuantity)
    .toDecimalPlaces(3)
    .toFixed(3);
}

/** 一次性计算经营参考的全部指标 */
export function buildStyleReference(
  input: StyleReferenceInput,
): StyleReference {
  const processTotal = toDecimal(input.processTotalPrice);
  const otherCostTotal = computeOtherCostTotal(input.otherCostAmounts ?? []);
  const referenceMarginTotal = computeReferenceMarginTotal(
    input.wholeGarmentPrice,
    processTotal,
    otherCostTotal,
    input.orderQuantity,
  );

  return {
    processTotalPrice: processTotal.toFixed(3),
    otherCostTotal: otherCostTotal.toFixed(3),
    otherCostPerPiece: computeOtherCostPerPiece(
      otherCostTotal,
      input.orderQuantity,
    ),
    quoteDiff: computeQuoteDiff(input.wholeGarmentPrice, processTotal),
    referenceMarginTotal,
    referenceMargin: computeReferenceMargin(
      referenceMarginTotal,
      input.orderQuantity,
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

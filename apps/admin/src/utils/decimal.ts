/**
 * 金额工具（Web 后台）。
 *
 * 设计约束（增量 PRD 4.3）：
 *  - 金额精度与数据库 NUMERIC(12,3) 一致，统一按「千分位整数（×1000）」处理；
 *  - 运算全部使用 BigInt，**禁止**用 JS Number 累加金额（0.1 + 0.2 的浮点误差会让
 *    「报价 − 工序总价」出现 0.001 级偏差）；
 *  - Number 仅用于整数件数等无精度要求的展示场景。
 */

/** 允许的金额入参类型：后端返回 3 位小数字符串，表单里是字符串，历史数据可能是数字 */
export type DecimalInput = string | number | null | undefined;

/** 小数位数（与 NUMERIC(12,3) 对齐） */
const SCALE = 3;
/** 放大倍数 1000（BigInt） */
const FACTOR = 10n ** BigInt(SCALE);
/** 宽松解析：允许整数、小数、正负号（如 "35.8" / "-0.001" / ".5"） */
const DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
/** 严格金额输入：0 ≤ x < 1,000,000，最多三位小数（与后端 MONEY_PATTERN 一致） */
const MONEY_INPUT_PATTERN = /^\d{1,6}(?:\.\d{1,3})?$/;
/** 件数输入：1–999999 的整数 */
const QUANTITY_INPUT_PATTERN = /^\d{1,6}$/;

/** 单款其他成本条数上限（PRD 4.2，与后端 OTHER_COST_LIMIT 一致） */
export const OTHER_COST_LIMIT = 20;

/** Number → 定点字符串（避免 1e-7 这类科学计数法进入解析分支） */
function numberToPlainString(value: number): string {
  if (!Number.isFinite(value)) return '';
  const abs = Math.abs(value);
  if (abs !== 0 && abs < 1e-6) return value.toFixed(SCALE);
  if (abs >= 1e15) return value.toFixed(0);
  return value.toFixed(SCALE);
}

/** 带千分位的规范格式（如 "1,200.000" / "-1,234"），仅用于把展示字符串重新喂回运算 */
const GROUPED_PATTERN = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;

/**
 * 把金额解析为「整数千分位」。
 *
 * 容错：先识别「严格千分位格式」并去掉逗号，再按普通小数解析。
 * 这样 formatDecimal3 / sumDecimal3 产出的展示值可以直接参与后续运算，
 * 避免「1,200.000 被当成非法值 → 返回 null → 界面显示 —」这类问题；
 * 注意只有符合 3 位分组规律的字符串才会被接受（"1,2" 仍然非法）。
 *
 * @returns 千分位 BigInt；空值或非法格式返回 null。
 */
export function toScaled(value: DecimalInput): bigint | null {
  if (value === null || value === undefined) return null;

  const raw = typeof value === 'number' ? numberToPlainString(value) : value.trim();
  if (raw === '') return null;

  const text = GROUPED_PATTERN.test(raw) ? raw.replace(/,/g, '') : raw;
  if (!DECIMAL_PATTERN.test(text)) return null;

  const negative = text.startsWith('-');
  const unsigned = text.replace(/^[+-]/, '');
  const [intPartRaw, fracPartRaw = ''] = unsigned.split('.');
  const intPart = intPartRaw === '' ? '0' : intPartRaw;
  // 超过 3 位的小数直接截断（后端不会返回，前端输入已被校验拦截）
  const fracPart = (fracPartRaw + '000').slice(0, SCALE);
  const scaled = BigInt(intPart + fracPart);

  return negative ? -scaled : scaled;
}

/** 整数千分位 → 字符串；fractionDigits=0 表示只输出整数部分（四舍五入到元） */
function scaledToString(
  scaled: bigint,
  fractionDigits: number,
  grouping: boolean,
): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const intValue = abs / FACTOR;
  const fracValue = abs % FACTOR;

  const intText = grouping ? groupThousands(intValue.toString()) : intValue.toString();
  const fracText = fracValue.toString().padStart(SCALE, '0').slice(0, fractionDigits);
  const body = fractionDigits > 0 ? `${intText}.${fracText}` : intText;

  return negative && /[1-9]/.test(body) ? `-${body}` : body;
}

/** 给整数部分加千分位分隔符 */
function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * 固定 3 位小数输出（如 "31.250"），金额合计类指标使用。
 * 空值/非法值按 "0.000" 处理，与后端「工序总价空态 0.000」口径一致。
 */
export function formatDecimal3(value: DecimalInput, grouping = true): string {
  const scaled = toScaled(value) ?? 0n;
  return scaledToString(scaled, SCALE, grouping);
}

/**
 * 金额展示（¥ 后的数字部分）：最多 3 位小数且去掉尾部零（"35.800" → "35.8"）。
 * 空值/非法值返回 "—"。
 */
export function formatAmount3(value: DecimalInput, grouping = true): string {
  const scaled = toScaled(value);
  if (scaled === null) return '—';

  let text = scaledToString(scaled, SCALE, grouping);
  if (text.includes('.')) {
    text = text.replace(/0+$/, '').replace(/\.$/, '');
  }
  return text === '-0' ? '0' : text;
}

/**
 * 金额求和（空值忽略），返回固定 3 位小数字符串；空数组返回 "0.000"。
 * grouping=false 用于「还要继续参与运算」的中间值 —— 带千分位的字符串无法被 toScaled 解析。
 */
export function sumDecimal3(
  values: readonly DecimalInput[],
  grouping = true,
): string {
  const total = values.reduce<bigint>((acc, item) => {
    const scaled = toScaled(item);
    return scaled === null ? acc : acc + scaled;
  }, 0n);
  return scaledToString(total, SCALE, grouping);
}

/**
 * 减法：left − right。
 * left 为空（如「整件报价未填写」）时返回 null，由调用方展示 "—"。
 */
export function subDecimal3(left: DecimalInput, right: DecimalInput): string | null {
  const leftScaled = toScaled(left);
  if (leftScaled === null) return null;
  const rightScaled = toScaled(right) ?? 0n;
  return scaledToString(leftScaled - rightScaled, SCALE, true);
}

/** 比较两个金额：left < right → -1；相等 → 0；left > right → 1 */
export function compareDecimal3(left: DecimalInput, right: DecimalInput): -1 | 0 | 1 {
  const leftScaled = toScaled(left) ?? 0n;
  const rightScaled = toScaled(right) ?? 0n;
  if (leftScaled < rightScaled) return -1;
  if (leftScaled > rightScaled) return 1;
  return 0;
}

/**
 * 除法（用于「整单成本 ÷ 订单件数」求单件分摊）。
 * 全程 BigInt，四舍五入到 0.001，避免浮点误差；件数缺失/≤0 返回 null。
 * 返回值**不带千分位**，便于继续参与运算，展示时再交给 formatAmount3。
 */
export function divDecimal3(
  value: DecimalInput,
  divisor: number | null | undefined,
): string | null {
  const scaled = toScaled(value);
  if (scaled === null) return null;
  if (divisor === null || divisor === undefined) return null;
  if (!Number.isFinite(divisor) || divisor <= 0) return null;

  const d = BigInt(Math.trunc(divisor));
  if (d === 0n) return null;

  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  // round half up：先做 2 倍放大，分子加一个除数，再整除 2d
  const quotient = (abs * 2n + d) / (2n * d);

  return scaledToString(negative ? -quotient : quotient, SCALE, false);
}

/**
 * 乘法（用于「单件毛利 × 件数」求整单参考）。
 * factor 为件数等整数；缺失/≤0 返回 null。返回值不带千分位。
 */
export function mulDecimal3(
  value: DecimalInput,
  factor: number | null | undefined,
): string | null {
  const scaled = toScaled(value);
  if (scaled === null) return null;
  if (factor === null || factor === undefined) return null;
  if (!Number.isFinite(factor) || factor <= 0) return null;

  return scaledToString(scaled * BigInt(Math.trunc(factor)), SCALE, false);
}

/** 金额是否为负（用于「负毛利」红色展示） */
export function isNegativeDecimal(value: DecimalInput): boolean {
  const scaled = toScaled(value);
  return scaled !== null && scaled < 0n;
}

/** 件数展示：千分位整数；空值返回 "—" */
export function formatQuantity(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—';
  if (!Number.isFinite(value)) return '—';
  const rounded = Math.trunc(value);
  const sign = rounded < 0 ? '-' : '';
  return `${sign}${groupThousands(Math.abs(rounded).toString())}`;
}

/** 表单金额校验结果 */
export interface MoneyInputResult {
  /** 归一化后的金额字符串；空输入为 null */
  value: string | null;
  /** 校验失败原因；通过时为 null */
  error: string | null;
}

/**
 * 校验并归一化表单金额输入。
 * 空串/纯空格 → { value: null, error: null }，语义为「未填写」。
 */
export function parseMoneyInput(raw: string): MoneyInputResult {
  const text = (raw ?? '').trim();
  if (text === '') return { value: null, error: null };
  if (!MONEY_INPUT_PATTERN.test(text)) {
    return { value: null, error: '金额需为 0 ~ 999999.999 之间的数字，最多三位小数' };
  }
  return { value: text, error: null };
}

/**
 * 校验并归一化表单件数输入。
 * 空串 → { value: null, error: null }。
 */
export function parseQuantityInput(raw: string): { value: number | null; error: string | null } {
  const text = (raw ?? '').trim();
  if (text === '') return { value: null, error: null };
  if (!QUANTITY_INPUT_PATTERN.test(text) || Number(text) < 1) {
    return { value: null, error: '订单件数需为 1 ~ 999999 的整数' };
  }
  return { value: Number(text), error: null };
}

/**
 * 金额字符串工具（禁止用 Number 做金额累加，避免 0.1 + 0.2 类浮点误差）。
 *
 * 后端金额均为字符串，最多三位小数（NUMERIC(12,3)）。这里以「千分之一元」为
 * 最小单位（BigInt）做精确加减，再格式化输出。
 */

const SCALE = 3;
const UNIT = 1000n;

/** 把金额字符串解析为「千分之一元」的 BigInt */
export function toMilli(value: string | number | null | undefined): bigint {
  if (value === null || value === undefined || value === '') return 0n;

  const text = typeof value === 'number' ? String(value) : value.trim();
  const matched = /^(-?)(\d+)(?:\.(\d{1,3}))?$/.exec(text);
  if (!matched) return 0n;

  const sign = matched[1] === '-' ? -1n : 1n;
  const integer = BigInt(matched[2]);
  const fraction = (matched[3] ?? '').padEnd(SCALE, '0');

  return sign * (integer * UNIT + BigInt(fraction === '' ? '0' : fraction));
}

/** 「千分之一元」的 BigInt 转三位小数字符串 */
export function fromMilli(value: bigint): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const integer = abs / UNIT;
  const fraction = (abs % UNIT).toString().padStart(SCALE, '0');
  return `${negative ? '-' : ''}${integer}.${fraction}`;
}

/** 精确求和，返回三位小数字符串 */
export function sumAmounts(values: Array<string | number | null | undefined>): string {
  const total = values.reduce<bigint>((sum, value) => sum + toMilli(value), 0n);
  return fromMilli(total);
}

/** 统一三位小数（用于与后端对齐展示） */
export function formatAmount3(value: string | number | null | undefined): string {
  return fromMilli(toMilli(value));
}

/**
 * 展示用金额：整数部分千分位，去掉无意义的末尾 0，但至少保留两位小数。
 * 例：1.500 → 1.50；1234.5 → 1,234.50；0.005 → 0.005
 */
export function formatMoney(value: string | number | null | undefined): string {
  const fixed = formatAmount3(value);
  const [integerPart, decimals = '00'] = fixed.split('.');
  const negative = integerPart.startsWith('-');
  const digits = negative ? integerPart.slice(1) : integerPart;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const trimmed = decimals.replace(/0+$/, '');
  const kept = trimmed.length >= 2 ? trimmed : trimmed.padEnd(2, '0');
  return `${negative ? '-' : ''}${grouped}.${kept}`;
}

/** 千分位展示（整数部分加逗号），金额仍保留原精度 */
export function withThousands(value: string | number | null | undefined): string {
  const text = formatAmount3(value);
  const [integer, decimals] = text.split('.');
  const negative = integer.startsWith('-');
  const digits = negative ? integer.slice(1) : integer;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}${grouped}.${decimals}`;
}

/** 件数千分位 */
export function formatQuantity(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '0';
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

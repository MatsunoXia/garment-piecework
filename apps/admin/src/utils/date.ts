/**
 * 日期工具（Web 后台）。
 *
 * 约束：经营信息里的「预计交付日期」统一按 `YYYY-MM-DD` 字符串处理，
 * 不经过 `new Date(value)`（会按本地时区解析，2026-01-01 可能显示成 2025-12-31）。
 */

/** 严格的 YYYY-MM-DD */
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * 校验是否为真实存在的日期（拒绝 2026-02-30），使用 UTC 构造避免时区偏移。
 * 允许早于今天（补录历史交期）。
 */
export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) return false;

  const [year, month, day] = value.split('-').map((part) => Number(part));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** 展示交期：原样输出字符串，空值返回占位符 */
export function formatIsoDate(value: string | null | undefined, placeholder = '—'): string {
  if (!value) return placeholder;
  return ISO_DATE_PATTERN.test(value) ? value : placeholder;
}

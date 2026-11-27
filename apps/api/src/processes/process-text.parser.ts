import { formatUnitPrice, isValidUnitPrice } from '../common/utils/money.js';

export interface ParsedProcessInput {
  lineNo: number;
  name: string;
  /** null 表示尚未定价（与 0 明确区分） */
  unitPrice: string | null;
}

export interface ProcessParseError {
  lineNo: number;
  raw: string;
  message: string;
}

export interface ProcessParseResult {
  items: ParsedProcessInput[];
  errors: ProcessParseError[];
  unpricedCount: number;
}

const MAX_PRICE = 999999999.999;

/**
 * 工序文本解析规则：
 * - 一行一道工序；
 * - 行尾最后一个以空白分隔的 token 如果是合法单价，则作为单价；
 * - 其余部分整体作为工序名称（允许名称中包含空格）；
 * - 没有行尾单价的工序，单价为 null（尚未定价），不是 0。
 *
 * 因此「平车 0.150」= 名称平车 + 0.150；「上领 双针」= 名称“上领 双针”+ 未定价。
 * 如果名称本身以独立数字结尾，请使用「名称 数字.000」明确表达单价，或先创建后改名。
 */
export function parseProcessText(text: string): ProcessParseResult {
  const items: ParsedProcessInput[] = [];
  const errors: ProcessParseError[] = [];
  const seen = new Set<string>();

  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');

  lines.forEach((rawLine, index) => {
    const lineNo = index + 1;
    const line = rawLine.trim();

    if (!line) return;

    const match = line.match(/\s+(-?\d+(?:\.\d+)?)$/);
    let name = line;
    let unitPrice: string | null = null;

    if (match) {
      const priceText = match[1];
      name = line.slice(0, match.index).trim();

      if (!name) {
        errors.push({ lineNo, raw: rawLine, message: '工序名称不能为空' });
        return;
      }

      if (!isValidUnitPrice(priceText)) {
        errors.push({
          lineNo,
          raw: rawLine,
          message: '单价必须是非负数，最多三位小数',
        });
        return;
      }

      const priceNumber = Number(priceText);
      if (!Number.isFinite(priceNumber) || priceNumber > MAX_PRICE) {
        errors.push({ lineNo, raw: rawLine, message: '单价超出允许范围' });
        return;
      }

      unitPrice = formatUnitPrice(priceText);
    }

    if (!name) {
      errors.push({ lineNo, raw: rawLine, message: '工序名称不能为空' });
      return;
    }

    if (name.length > 100) {
      errors.push({
        lineNo,
        raw: rawLine,
        message: '工序名称不能超过 100 个字符',
      });
      return;
    }

    if (seen.has(name)) {
      errors.push({
        lineNo,
        raw: rawLine,
        message: `工序名称重复：${name}`,
      });
      return;
    }

    seen.add(name);
    items.push({ lineNo, name, unitPrice });
  });

  return {
    items,
    errors,
    unpricedCount: items.filter((item) => item.unitPrice === null).length,
  };
}

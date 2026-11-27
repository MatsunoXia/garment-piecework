export interface ParsedBundleInput {
  lineNo: number;
  size: string | null;
  quantity: number;
}

export interface BundleParseError {
  lineNo: number;
  raw: string;
  message: string;
}

export interface BundleParseResult {
  items: ParsedBundleInput[];
  errors: BundleParseError[];
  totalBundles: number;
  totalPieces: number;
}

const MAX_QUANTITY = 1000000;

/**
 * 捆号文本解析规则：
 * - 一行一个码数分组；
 * - 第一个 token 是码数，后续每个 token 都是一捆的数量；
 * - 如果整行都是数字，则视为“无码数，多捆数量”；
 * - 例：`180# 10 20 30 30` -> 4 捆，共 90 件；
 * - 例：`M,100` -> 1 捆 100 件。
 */
export function parseBundleText(text: string): BundleParseResult {
  const items: ParsedBundleInput[] = [];
  const errors: BundleParseError[] = [];

  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');

  lines.forEach((rawLine, index) => {
    const lineNo = index + 1;
    const line = rawLine.trim();
    if (!line) return;

    const tokens = line.split(/[\s,，]+/).filter(Boolean);

    if (tokens.length === 0) return;

    const allNumeric = tokens.every((token) => /^\d+$/.test(token));
    const size = allNumeric ? null : tokens[0];
    const quantityTokens = allNumeric ? tokens : tokens.slice(1);

    if (size && size.length > 30) {
      errors.push({ lineNo, raw: rawLine, message: '码数不能超过 30 个字符' });
      return;
    }

    if (quantityTokens.length === 0) {
      errors.push({
        lineNo,
        raw: rawLine,
        message: '缺少件数：码数后至少填写一个数量',
      });
      return;
    }

    const lineItems: ParsedBundleInput[] = [];
    let lineValid = true;

    for (const token of quantityTokens) {
      if (!/^\d+$/.test(token)) {
        errors.push({
          lineNo,
          raw: rawLine,
          message: `数量必须是正整数：${token}`,
        });
        lineValid = false;
        continue;
      }

      const quantity = Number(token);

      if (!Number.isSafeInteger(quantity) || quantity <= 0) {
        errors.push({
          lineNo,
          raw: rawLine,
          message: `数量必须大于 0：${token}`,
        });
        lineValid = false;
        continue;
      }

      if (quantity > MAX_QUANTITY) {
        errors.push({
          lineNo,
          raw: rawLine,
          message: `数量超出允许范围：${token}`,
        });
        lineValid = false;
        continue;
      }

      lineItems.push({ lineNo, size, quantity });
    }

    if (lineValid) {
      items.push(...lineItems);
    }
  });

  return {
    items,
    errors,
    totalBundles: items.length,
    totalPieces: items.reduce((sum, item) => sum + item.quantity, 0),
  };
}

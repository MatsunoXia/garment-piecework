import { describe, expect, it } from 'vitest';

import { parseBundleText } from './bundle-text.parser.js';

describe('捆号文本解析', () => {
  it('同码数多捆', () => {
    const result = parseBundleText('180# 10 20 30 30');
    expect(result.errors).toHaveLength(0);
    expect(result.items.map((item) => item.quantity)).toEqual([10, 20, 30, 30]);
    expect(result.items.every((item) => item.size === '180#')).toBe(true);
    expect(result.totalBundles).toBe(4);
    expect(result.totalPieces).toBe(90);
  });

  it('多码数混合', () => {
    const result = parseBundleText('165# 15 15 20\n170# 10 10 20\nS 20 30\nL 15 15');
    expect(result.errors).toHaveLength(0);
    expect(result.totalBundles).toBe(10);
    expect(result.totalPieces).toBe(170);
  });

  it('支持逗号分隔', () => {
    const result = parseBundleText('M,100');
    expect(result.items).toEqual([{ lineNo: 1, size: 'M', quantity: 100 }]);
  });

  it('非法数量报错并整行不导入', () => {
    const result = parseBundleText('M 10 abc 20\nL 15');
    expect(result.errors[0]?.lineNo).toBe(1);
    expect(result.items).toEqual([{ lineNo: 2, size: 'L', quantity: 15 }]);
  });

  it('缺少数量报错', () => {
    const result = parseBundleText('M');
    expect(result.errors).toHaveLength(1);
    expect(result.items).toHaveLength(0);
  });

  it('数量为 0 或负数报错', () => {
    const result = parseBundleText('M 0 10 -5');
    expect(result.errors.length).toBeGreaterThanOrEqual(2);
  });
});

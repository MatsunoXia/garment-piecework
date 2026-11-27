import { describe, expect, it } from 'vitest';

import { parseProcessText } from './process-text.parser.js';

describe('工序文本解析', () => {
  it('只有名称时价格为 null，不是 0', () => {
    const result = parseProcessText('平车\n上领\n上袖');
    expect(result.errors).toHaveLength(0);
    expect(result.items.map((item) => item.unitPrice)).toEqual([null, null, null]);
    expect(result.unpricedCount).toBe(3);
  });

  it('名称 + 单价、部分未定价混合', () => {
    const result = parseProcessText('平车 0.150\n上领 0.250\n上袖\n锁边 0.080');
    expect(result.errors).toHaveLength(0);
    expect(result.items).toEqual([
      { lineNo: 1, name: '平车', unitPrice: '0.150' },
      { lineNo: 2, name: '上领', unitPrice: '0.250' },
      { lineNo: 3, name: '上袖', unitPrice: null },
      { lineNo: 4, name: '锁边', unitPrice: '0.080' },
    ]);
    expect(result.unpricedCount).toBe(1);
  });

  it('名称中允许空格', () => {
    const result = parseProcessText('上领 双针 0.250\n后整 剪线');
    expect(result.items[0]?.name).toBe('上领 双针');
    expect(result.items[0]?.unitPrice).toBe('0.250');
    expect(result.items[1]?.name).toBe('后整 剪线');
    expect(result.items[1]?.unitPrice).toBeNull();
  });

  it('非法单价给出错误行且不静默忽略', () => {
    const result = parseProcessText('平车 0.0005\n上领 -1\n锁边 1.2345');
    expect(result.items).toHaveLength(0);
    expect(result.errors.map((item) => item.lineNo)).toEqual([1, 2, 3]);
  });

  it('重复名称报错', () => {
    const result = parseProcessText('平车 0.1\n平车 0.2');
    expect(result.items).toHaveLength(1);
    expect(result.errors[0]?.lineNo).toBe(2);
  });

  it('零价与未定价可区分', () => {
    const result = parseProcessText('包装 0\n钉扣');
    expect(result.items[0]?.unitPrice).toBe('0.000');
    expect(result.items[1]?.unitPrice).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';

import { Prisma } from '../generated/prisma/client.js';
import {
  buildStyleReference,
  computeOtherCostTotal,
  computeQuoteDiff,
  computeReferenceMargin,
  formatDecimal3,
  isValidIsoDate,
} from './style-reference.js';

describe('款式经营参考计算（Decimal、3 位小数）', () => {
  it('报价为空时差额与毛利参考均为 null', () => {
    const reference = buildStyleReference({
      wholeGarmentPrice: null,
      processTotalPrice: '12.500',
      otherCostAmounts: ['1.000', '0.500'],
    });

    expect(reference.quoteDiff).toBeNull();
    expect(reference.referenceMargin).toBeNull();
    // 报价缺失不影响工序总价与成本合计
    expect(reference.processTotalPrice).toBe('12.500');
    expect(reference.otherCostTotal).toBe('1.500');
  });

  it('报价小于工序总价时差额为负数（非阻断，仅展示）', () => {
    const reference = buildStyleReference({
      wholeGarmentPrice: '10.000',
      processTotalPrice: '12.500',
      otherCostAmounts: [],
    });

    expect(reference.quoteDiff).toBe('-2.500');
    expect(reference.referenceMargin).toBe('-2.500');
  });

  it('毛利参考扣除成本合计', () => {
    const reference = buildStyleReference({
      wholeGarmentPrice: '100.000',
      processTotalPrice: '60.500',
      otherCostAmounts: ['12.345', '7.655', '0'],
    });

    expect(reference.otherCostTotal).toBe('20.000');
    expect(reference.quoteDiff).toBe('39.500');
    expect(reference.referenceMargin).toBe('19.500');
  });

  it('0 值参与计算：报价 0、成本 0 均按有效值处理', () => {
    const reference = buildStyleReference({
      wholeGarmentPrice: '0',
      processTotalPrice: '0.000',
      otherCostAmounts: ['0', '0.000'],
    });

    expect(reference.quoteDiff).toBe('0.000');
    expect(reference.referenceMargin).toBe('0.000');
    expect(reference.otherCostTotal).toBe('0.000');
  });

  it('三位小数累加不产生浮点误差', () => {
    const total = computeOtherCostTotal([
      '0.005',
      '0.005',
      new Prisma.Decimal('0.1'),
      0.2,
    ]);

    expect(total.toFixed(3)).toBe('0.310');
    expect(formatDecimal3(total)).toBe('0.310');
  });

  it('差额与毛利参考保留三位小数', () => {
    expect(computeQuoteDiff('30.001', '10.000')).toBe('20.001');
    expect(computeQuoteDiff('999999.999', '0.001')).toBe('999999.998');
    expect(computeReferenceMargin('30.001', '10.000', '5.000')).toBe('15.001');
    expect(computeReferenceMargin('0.001', '0.001', '0.001')).toBe('-0.001');
  });

  it('负数报价不可能通过 DTO，但计算层仍保持精确', () => {
    expect(computeQuoteDiff('-1.000', '0.500')).toBe('-1.500');
  });

  it('工序总价与成本明细缺省时按 0 处理', () => {
    const reference = buildStyleReference({
      wholeGarmentPrice: '8.000',
      processTotalPrice: null,
    });

    expect(reference.processTotalPrice).toBe('0.000');
    expect(reference.otherCostTotal).toBe('0.000');
    expect(reference.quoteDiff).toBe('8.000');
    expect(reference.referenceMargin).toBe('8.000');
  });
});

describe('交期格式校验', () => {
  it('接受 YYYY-MM-DD 且真实存在的日期', () => {
    expect(isValidIsoDate('2026-01-31')).toBe(true);
    expect(isValidIsoDate('2024-02-29')).toBe(true); // 闰年
    expect(isValidIsoDate('2020-01-01')).toBe(true); // 允许早于今天（补录）
  });

  it('拒绝不存在的日期与非法格式', () => {
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('2025-02-29')).toBe(false); // 非闰年
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('2026-1-1')).toBe(false);
    expect(isValidIsoDate('2026/01/01')).toBe(false);
    expect(isValidIsoDate('')).toBe(false);
  });
});

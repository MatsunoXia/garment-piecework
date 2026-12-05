import { describe, expect, it } from 'vitest';

import { Prisma } from '../generated/prisma/client.js';
import {
  buildStyleReference,
  computeOtherCostPerPiece,
  computeOtherCostTotal,
  computeQuoteDiff,
  computeReferenceMargin,
  computeReferenceMarginTotal,
  formatDecimal3,
  isValidIsoDate,
} from './style-reference.js';

describe('款式经营参考计算（Decimal、3 位小数）', () => {
  it('报价为空时差额与毛利参考均为 null', () => {
    const reference = buildStyleReference({
      wholeGarmentPrice: null,
      processTotalPrice: '12.500',
      orderQuantity: 100,
      otherCostAmounts: ['1.000', '0.500'],
    });

    expect(reference.quoteDiff).toBeNull();
    expect(reference.referenceMargin).toBeNull();
    expect(reference.referenceMarginTotal).toBeNull();
    // 报价缺失不影响工序总价、成本合计与单件分摊
    expect(reference.processTotalPrice).toBe('12.500');
    expect(reference.otherCostTotal).toBe('1.500');
    expect(reference.otherCostPerPiece).toBe('0.015');
  });

  it('报价小于工序总价时差额为负数（非阻断，仅展示）', () => {
    const reference = buildStyleReference({
      wholeGarmentPrice: '10.000',
      processTotalPrice: '12.500',
      orderQuantity: 10,
      otherCostAmounts: [],
    });

    expect(reference.quoteDiff).toBe('-2.500');
    expect(reference.referenceMargin).toBe('-2.500');
    expect(reference.referenceMarginTotal).toBe('-25.000');
  });

  it('整单毛利按「(报价 − 工序总价) × 件数 − 成本合计」计算，不先分摊', () => {
    // 报价 100/件，工序 60.5/件，其他成本整单 20000，订单 1000 件
    const reference = buildStyleReference({
      wholeGarmentPrice: '100.000',
      processTotalPrice: '60.500',
      orderQuantity: 1000,
      otherCostAmounts: ['12345.000', '7655.000', '0'],
    });

    expect(reference.otherCostTotal).toBe('20000.000');
    expect(reference.otherCostPerPiece).toBe('20.000');
    expect(reference.quoteDiff).toBe('39.500');
    expect(reference.referenceMarginTotal).toBe('19500.000'); // 先算整单
    expect(reference.referenceMargin).toBe('19.500'); // 再折算单件（仅展示）
  });

  it('件数除不尽时不因「先分摊再乘回」产生误差', () => {
    // 100 ÷ 7 = 14.2857142857…：先分摊到 14.286 再乘 7 会变成 7000.002
    const reference = buildStyleReference({
      wholeGarmentPrice: '100.000',
      processTotalPrice: '0.000',
      orderQuantity: 7,
      otherCostAmounts: ['100.000'],
    });

    expect(reference.referenceMarginTotal).toBe('600.000'); // 100×7 − 100，无误差
    expect(reference.referenceMargin).toBe('85.714'); // 整单 ÷ 7，展示口径
    expect(reference.otherCostPerPiece).toBe('14.286');
  });

  it('件数缺失时不给毛利（避免「单件报价 − 整单成本」的负数假象）', () => {
    const reference = buildStyleReference({
      wholeGarmentPrice: '100.000',
      processTotalPrice: '60.500',
      orderQuantity: null,
      otherCostAmounts: ['20000.000'],
    });

    expect(reference.otherCostPerPiece).toBeNull();
    expect(reference.referenceMargin).toBeNull();
    expect(reference.referenceMarginTotal).toBeNull();
    // 差额与件数无关，仍可计算
    expect(reference.quoteDiff).toBe('39.500');
  });

  it('件数为 0 视为未填写（不参与摊分，避免除零）', () => {
    const reference = buildStyleReference({
      wholeGarmentPrice: '100.000',
      processTotalPrice: '60.000',
      orderQuantity: 0,
      otherCostAmounts: ['100.000'],
    });

    expect(reference.otherCostPerPiece).toBeNull();
    expect(reference.referenceMargin).toBeNull();
  });

  it('单件分摊除不尽时保留三位小数（四舍五入）', () => {
    expect(computeOtherCostPerPiece('100.000', 3)).toBe('33.333');
    expect(computeOtherCostPerPiece('100.000', 7)).toBe('14.286');
    expect(computeOtherCostPerPiece('0.000', 5)).toBe('0.000');
  });

  it('0 值参与计算：报价 0、成本 0 均按有效值处理', () => {
    const reference = buildStyleReference({
      wholeGarmentPrice: '0',
      processTotalPrice: '0.000',
      orderQuantity: 10,
      otherCostAmounts: ['0', '0.000'],
    });

    expect(reference.quoteDiff).toBe('0.000');
    expect(reference.otherCostPerPiece).toBe('0.000');
    expect(reference.referenceMargin).toBe('0.000');
    expect(reference.referenceMarginTotal).toBe('0.000');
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
    expect(computeReferenceMarginTotal('30.001', '10.000', '5.000', 10)).toBe('195.010');
    expect(computeReferenceMarginTotal('0.001', '0.001', '0.002', 1)).toBe('-0.002');
    expect(computeReferenceMargin('195.010', 10)).toBe('19.501');
  });

  it('负数报价不可能通过 DTO，但计算层仍保持精确', () => {
    expect(computeQuoteDiff('-1.000', '0.500')).toBe('-1.500');
  });

  it('工序总价与成本明细缺省时按 0 处理', () => {
    const reference = buildStyleReference({
      wholeGarmentPrice: '8.000',
      processTotalPrice: null,
      orderQuantity: 4,
    });

    expect(reference.processTotalPrice).toBe('0.000');
    expect(reference.otherCostTotal).toBe('0.000');
    expect(reference.otherCostPerPiece).toBe('0.000');
    expect(reference.quoteDiff).toBe('8.000');
    expect(reference.referenceMargin).toBe('8.000');
    expect(reference.referenceMarginTotal).toBe('32.000');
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

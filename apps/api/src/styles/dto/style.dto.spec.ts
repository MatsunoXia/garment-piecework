import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';

import {
  CreateStyleOtherCostDto,
  CreateStyleDto,
  UpdateStyleDto,
  UpdateStyleOtherCostDto,
} from './style.dto.js';

async function check<T extends object>(
  cls: new () => T,
  payload: Record<string, unknown>,
) {
  const instance = plainToInstance(cls, payload);
  const errors = await validate(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { instance, errors };
}

describe('款式经营信息 DTO 归一化与校验', () => {
  it('客户公司去空格，空串转 null，超长报错', async () => {
    const trimmed = await check(UpdateStyleDto, {
      customerName: '  星海服饰  ',
    });
    expect(trimmed.errors).toHaveLength(0);
    expect(trimmed.instance.customerName).toBe('星海服饰');

    const blank = await check(UpdateStyleDto, { customerName: '   ' });
    expect(blank.errors).toHaveLength(0);
    expect(blank.instance.customerName).toBeNull();

    const tooLong = await check(UpdateStyleDto, {
      customerName: 'x'.repeat(51),
    });
    expect(tooLong.errors.length).toBeGreaterThan(0);
  });

  it('订单件数接受数字字符串，拒绝 0 / 小数 / 超上限', async () => {
    const ok = await check(UpdateStyleDto, { orderQuantity: '1200' });
    expect(ok.errors).toHaveLength(0);
    expect(ok.instance.orderQuantity).toBe(1200);

    for (const bad of [0, 1.5, 1000000, -1]) {
      const result = await check(UpdateStyleDto, { orderQuantity: bad });
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });

  it('整件报价允许 0 与三位小数，拒绝负数、四位小数与 ≥1e6', async () => {
    const zero = await check(UpdateStyleDto, { wholeGarmentPrice: 0 });
    expect(zero.errors).toHaveLength(0);
    expect(zero.instance.wholeGarmentPrice).toBe('0');

    const precise = await check(UpdateStyleDto, {
      wholeGarmentPrice: '999999.999',
    });
    expect(precise.errors).toHaveLength(0);

    for (const bad of ['-1', '1.0001', '1000000']) {
      const result = await check(UpdateStyleDto, { wholeGarmentPrice: bad });
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });

  it('交期必须是 YYYY-MM-DD 字符串，null 允许（显式清空）', async () => {
    const ok = await check(UpdateStyleDto, {
      expectedDeliveryDate: '2026-03-01',
    });
    expect(ok.errors).toHaveLength(0);

    const cleared = await check(UpdateStyleDto, {
      expectedDeliveryDate: null,
    });
    expect(cleared.errors).toHaveLength(0);
    expect(cleared.instance.expectedDeliveryDate).toBeNull();

    for (const bad of ['2026-3-1', '2026/03/01', 'today']) {
      const result = await check(UpdateStyleDto, {
        expectedDeliveryDate: bad,
      });
      expect(result.errors.length).toBeGreaterThan(0);
    }
  });

  it('创建款式不传经营信息时字段全部 undefined（保持建款必填只有名称）', async () => {
    const result = await check(CreateStyleDto, { name: '春季衬衫' });
    expect(result.errors).toHaveLength(0);
    expect(result.instance.customerName).toBeUndefined();
    expect(result.instance.orderQuantity).toBeUndefined();
    expect(result.instance.wholeGarmentPrice).toBeUndefined();
    expect(result.instance.expectedDeliveryDate).toBeUndefined();
  });
});

describe('其他成本 DTO', () => {
  it('新增：名称去空格、金额允许 0、排序可选', async () => {
    const result = await check(CreateStyleOtherCostDto, {
      name: '  线材  ',
      amount: 0,
    });
    expect(result.errors).toHaveLength(0);
    expect(result.instance.name).toBe('线材');
    expect(result.instance.amount).toBe('0');
    expect(result.instance.sortOrder).toBeUndefined();
  });

  it('新增：缺名称/缺金额/名称超 30 字均报错', async () => {
    expect(
      (await check(CreateStyleOtherCostDto, { amount: '1.000' })).errors.length,
    ).toBeGreaterThan(0);
    expect(
      (await check(CreateStyleOtherCostDto, { name: '线材' })).errors.length,
    ).toBeGreaterThan(0);
    expect(
      (
        await check(CreateStyleOtherCostDto, {
          name: 'x'.repeat(31),
          amount: '1.000',
        })
      ).errors.length,
    ).toBeGreaterThan(0);
  });

  it('更新：空对象合法（表示不变更），金额超三位小数报错', async () => {
    const empty = await check(UpdateStyleOtherCostDto, {});
    expect(empty.errors).toHaveLength(0);

    const bad = await check(UpdateStyleOtherCostDto, { amount: '1.2345' });
    expect(bad.errors.length).toBeGreaterThan(0);
  });
});

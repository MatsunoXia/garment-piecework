import { Transform, Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto.js';

/** 金额（含 0，最多三位小数，小于 1,000,000）——与 NUMERIC(12,3) 精度一致 */
const MONEY_PATTERN = /^\d{1,6}(\.\d{1,3})?$/;

/**
 * 文本归一化：null/undefined 原样透传；字符串去首尾空格，空串转 null。
 * 空串必须转 null，否则 VARCHAR(50) 会存下“看似填写实则空白”的值。
 */
function toNullableTrimmed(value: unknown): unknown {
  if (value === undefined || value === null) return value;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

/** 金额/可选文本归一化：数字转字符串，空串转 null */
function toNullableMoney(value: unknown): unknown {
  if (value === undefined || value === null) return value;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  return value;
}

/** 整数归一化：空串转 null，数字字符串转数字，非法值原样返回交给校验器报错 */
function toNullableInt(value: unknown): unknown {
  if (value === undefined || value === null) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : value;
  }
  return value;
}

/** 可选金额归一化：字符串/数字 → 数字，空串/null → null */
function toNullableNumber(value: unknown): unknown {
  if (value === undefined || value === null) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : value;
}

export class StyleProcessInputDto {
  @IsString()
  @Length(1, 100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  groupName?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{1,9}(\.\d{1,3})?$/, {
    message: '工序单价最多三位小数且不能为负数',
  })
  unitPrice?: string;

  @IsOptional()
  @Type(() => Number)
  sortOrder?: number;
}

export class CreateStyleDto {
  @IsString()
  @Length(1, 100, { message: '款式名称长度需为 1-100 个字符' })
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  remark?: string;

  @IsOptional()
  @IsIn(['all', 'workshops'])
  productionScope?: 'all' | 'workshops';

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  workshopIds?: string[];

  @IsOptional()
  @IsUUID('4')
  templateId?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => StyleProcessInputDto)
  processes?: StyleProcessInputDto[];

  @Transform(({ value }) => toNullableTrimmed(value))
  @IsOptional()
  @IsString()
  @Length(1, 50, { message: '客户公司名称长度需为 1-50 个字符' })
  customerName?: string | null;

  @Transform(({ value }) => toNullableInt(value))
  @IsOptional()
  @IsInt({ message: '订单件数必须为整数' })
  @Min(1, { message: '订单件数至少为 1' })
  @Max(999999, { message: '订单件数最大为 999999' })
  orderQuantity?: number | null;

  @Transform(({ value }) => toNullableMoney(value))
  @IsOptional()
  @IsString({ message: '整件报价需为字符串' })
  @Matches(MONEY_PATTERN, {
    message: '整件报价需在 0 ~ 999999.999 之间且最多三位小数',
  })
  wholeGarmentPrice?: string | null;

  @Transform(({ value }) => toNullableTrimmed(value))
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: '预计交期格式需为 YYYY-MM-DD',
  })
  expectedDeliveryDate?: string | null;
}

export class UpdateStyleDto {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  remark?: string;

  @IsOptional()
  @IsIn(['all', 'workshops'])
  productionScope?: 'all' | 'workshops';

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  workshopIds?: string[];

  /** 缺省 = 不修改；null = 显式清空 */
  @Transform(({ value }) => toNullableTrimmed(value))
  @IsOptional()
  @IsString()
  @Length(1, 50, { message: '客户公司名称长度需为 1-50 个字符' })
  customerName?: string | null;

  @Transform(({ value }) => toNullableInt(value))
  @IsOptional()
  @IsInt({ message: '订单件数必须为整数' })
  @Min(1, { message: '订单件数至少为 1' })
  @Max(999999, { message: '订单件数最大为 999999' })
  orderQuantity?: number | null;

  @Transform(({ value }) => toNullableMoney(value))
  @IsOptional()
  @IsString({ message: '整件报价需为字符串' })
  @Matches(MONEY_PATTERN, {
    message: '整件报价需在 0 ~ 999999.999 之间且最多三位小数',
  })
  wholeGarmentPrice?: string | null;

  @Transform(({ value }) => toNullableTrimmed(value))
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: '预计交期格式需为 YYYY-MM-DD',
  })
  expectedDeliveryDate?: string | null;
}

/** 其他成本：新增（名称必填、金额必填且允许 0） */
export class CreateStyleOtherCostDto {
  @Transform(({ value }) => toNullableTrimmed(value))
  @IsString({ message: '成本名称不能为空' })
  @Length(1, 30, { message: '成本名称长度需为 1-30 个字符' })
  name!: string;

  @Transform(({ value }) => toNullableMoney(value))
  @IsString({ message: '成本金额需为字符串或数字' })
  @Matches(MONEY_PATTERN, {
    message: '成本金额需在 0 ~ 999999.999 之间且最多三位小数',
  })
  amount!: string;

  @Transform(({ value }) => toNullableNumber(value))
  @IsOptional()
  @IsInt({ message: '排序号必须为整数' })
  @Min(0, { message: '排序号不能为负数' })
  @Max(999999, { message: '排序号最大为 999999' })
  sortOrder?: number;
}

/** 其他成本：更新（全量更新语义，缺省字段保持不变） */
export class UpdateStyleOtherCostDto {
  @Transform(({ value }) => toNullableTrimmed(value))
  @IsOptional()
  @IsString()
  @Length(1, 30, { message: '成本名称长度需为 1-30 个字符' })
  name?: string;

  @Transform(({ value }) => toNullableMoney(value))
  @IsOptional()
  @IsString({ message: '成本金额需为字符串或数字' })
  @Matches(MONEY_PATTERN, {
    message: '成本金额需在 0 ~ 999999.999 之间且最多三位小数',
  })
  amount?: string;

  @Transform(({ value }) => toNullableNumber(value))
  @IsOptional()
  @IsInt({ message: '排序号必须为整数' })
  @Min(0, { message: '排序号不能为负数' })
  @Max(999999, { message: '排序号最大为 999999' })
  sortOrder?: number;
}

export class ListStylesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsIn(['production', 'completed', 'settled', 'archived'])
  status?: 'production' | 'completed' | 'settled' | 'archived';

  @IsOptional()
  @IsString()
  @MaxLength(100)
  keyword?: string;

  @IsOptional()
  @IsUUID('4')
  workshopId?: string;
}

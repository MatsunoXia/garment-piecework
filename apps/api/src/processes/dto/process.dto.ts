import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export class CreateStyleProcessDto {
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
  @IsInt()
  sortOrder?: number;
}

export class UpdateStyleProcessDto {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  groupName?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;
}

export class ChangePriceDto {
  @IsString()
  @Matches(/^\d{1,9}(\.\d{1,3})?$/, {
    message: '工价最多三位小数且不能为负数',
  })
  unitPrice!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class AssignProcessGroupDto {
  @IsOptional()
  @IsUUID('4')
  groupId?: string | null;
}

export class BatchProcessItemDto {
  @IsString()
  @Length(1, 100)
  name!: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{1,9}(\.\d{1,3})?$/, {
    message: '工序单价最多三位小数且不能为负数',
  })
  unitPrice?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;
}

export class BatchProcessTextDto {
  @IsString()
  @MaxLength(20000)
  text!: string;
}

export class BatchCreateProcessesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BatchProcessItemDto)
  items!: BatchProcessItemDto[];
}

export class ReorderProcessItemDto {
  @IsUUID('4')
  id!: string;

  @Type(() => Number)
  @IsInt()
  sortOrder!: number;
}

export class ReorderProcessesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReorderProcessItemDto)
  items!: ReorderProcessItemDto[];
}

export class ApplyProcessTemplateDto {
  @IsUUID('4')
  templateId!: string;
}

export class TemplateItemDto {
  @IsString()
  @Length(1, 100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  groupName?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  sortOrder?: number;
}

export class CreateProcessTemplateDto {
  @IsString()
  @Length(1, 100)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  remark?: string;

  @IsArray()
  @ArrayUnique((item: TemplateItemDto) => item.name)
  @ValidateNested({ each: true })
  @Type(() => TemplateItemDto)
  items!: TemplateItemDto[];
}

export class UpdateProcessTemplateDto {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  remark?: string;

  @IsOptional()
  @IsArray()
  @ArrayUnique((item: TemplateItemDto) => item.name)
  @ValidateNested({ each: true })
  @Type(() => TemplateItemDto)
  items?: TemplateItemDto[];
}

import { IsString, Length } from 'class-validator';

/** 管理员修改自己的姓名（只影响本人，不允许改他人） */
export class UpdateSelfDto {
  @IsString()
  @Length(1, 50, { message: '姓名长度需为 1-50 个字符' })
  name!: string;
}

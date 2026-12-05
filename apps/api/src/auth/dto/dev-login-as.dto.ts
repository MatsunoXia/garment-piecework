import { IsIn, IsString, IsUUID } from 'class-validator';

/**
 * 本地调试：以指定身份直接登录（不校验微信绑定）。
 * 仅在 ENABLE_DEV_LOGIN=true 且非 production 环境可用。
 */
export class DevLoginAsDto {
  @IsIn(['admin', 'employee'], { message: 'role 只能是 admin 或 employee' })
  role!: 'admin' | 'employee';

  @IsString()
  @IsUUID('4', { message: 'id 需为合法 UUID' })
  id!: string;
}

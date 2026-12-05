# 服装厂计件工资管理系统

面向服装厂的计件生产与工资管理系统：一个微信小程序（员工 + 管理员共用）、一个 Web 管理后台、一套 NestJS API、一个 PostgreSQL 数据库。

核心目标：**准确、可靠地记录生产报工，并正确计算每名员工的计件工资。**

---

## 一、技术栈

| 模块 | 技术 |
|---|---|
| 微信小程序 | uni-app + Vue 3 + TypeScript |
| Web 管理后台 | Vue 3 + Vite + TypeScript + Vue Router |
| 后端 | NestJS 12（ESM） |
| 数据库 | PostgreSQL |
| ORM | Prisma 7 + `@prisma/adapter-pg` |
| 认证 | 微信登录 + JWT；Web 使用公司编号 + 管理密码 |
| 包管理 | pnpm workspace |

---

## 二、目录结构

```text
garment-piecework/
├── apps/
│   ├── api/            # NestJS API（全部业务规则）
│   │   ├── prisma/schema.prisma
│   │   ├── prisma/migrations/
│   │   │   ├── 0001_settlement_recalculation.sql          # 不批准执行
│   │   │   ├── 0002_process_groups_and_nullable_price.sql # 待执行
│   │   │   ├── 0003_bundle_number_counters.sql            # 待执行
│   │   │   └── 0004_style_basic_info_and_other_costs.sql  # 待执行
│   │   └── src/
│   ├── admin/          # Web 管理后台（管理员，17 个业务页面）
│   └── miniprogram/    # uni-app 小程序（员工与管理员共用，23 个页面）
├── docs/               # 需求、数据库、架构、实施计划、交付说明与审查报告
├── AGENTS.md           # 项目开发规则
└── pnpm-workspace.yaml
```

---

## 三、已实现功能

### 3.1 API（全部业务规则在后端）

- 身份认证：微信 `code2session` 登录、JWT、多身份选择、刷新、本地开发登录（受开关控制）
- Web 登录：公司编号/名称 + 公司级管理密码（scrypt 哈希），仅创始管理员可设置
- 公司与管理员：创建公司（自动生成公司编号与公司NO）、改名、停用、管理员邀请（可多人使用）、停用管理员（保护最后一名）
- 员工：公司NO加入、管理员创建、编号原子分配、车间分配、启停用、微信重新绑定令牌
- 车间：增删改查；被款式引用时禁止删除并提示
- 款式：编号 `KYYYYMMNNN` 原子分配、生产范围（全公司/指定车间）、工序模板套用、完成、归档、状态只能向前；详情返回工价完整度（`priceStatus`、未定价工序清单、单件工序总价）
- 工序与工价：单条新增/改名/排序/删除；文本批量录入必须先解析预览、再确认保存；单价支持三位小数，允许 NULL（未定价）并与 0（明确零价）区分；同一款式工序名唯一；已完工款式只允许改价/分组，已结算/已归档禁止改价
- 工序分组：公司级独立数据（增删改查、排序），工序可空关联一个分组；删除分组只解除关联，不删除工序
- 捆号：每款独立编号、只增不减（删除不回收，新增从历史最大编号继续）；单条与文本批量（预览总捆数/总件数/错误行）；Excel 预览+确认导入；有报工历史后锁定数量/码数，永久禁止删除
- 报工：员工单条/批量、管理员代报（立即通过）、待审核列表、单条/批量审核、驳回、删除、并发唯一约束；未定价工序禁止报工
- 争议：发起、列表、三种处理结果（确认原员工/转给质疑员工/驳回原报工）、报工删除时自动终止争议
- 工资：按员工+款式计算，只统计 approved，数量取捆号，单价取当前工价，全程 Decimal；未定价工序按 0 计且不产生金额
- 结算：员工+款式为单位、防重复、支持单人结算与多员工批量结算（整批事务）、自动推进款式为已结算；已结算金额不因后续改价变化；本期不提供结算修正、重新开启、差额补发
- 操作日志：追加式、只读查询；工价修改记录前后值、时间、操作管理员、原因与结算影响说明
- 数据库能力探测：迁移未执行时，新功能返回明确的“需要迁移”提示或使用兼容降级，不让旧功能崩溃
- Swagger：`/api/docs`

### 3.2 Web 管理后台

工作台、员工（含员工详情）、车间、款式（工序工价单条/批量/分组、捆号单条/文本批量/Excel 导入、报工、工资结算）、工序模板、工序分组、报工审核、管理员代报、争议处理、工资统计、工资结算（多选批量）与结算详情、管理员与邀请、操作日志、公司设置。

### 3.3 小程序

**首次进入**：先选择身份，不预设角色。

- 我是老板 / 管理员：填写公司名称、自己的姓名（可选 Web 管理密码）→ 创建公司并成为创始管理员 → 展示公司编号与公司NO → 进入管理工作台
- 我是员工：填写姓名、公司NO → 加入公司 → 进入员工端
- 有管理员邀请：走邀请口令加入

**非首次进入**：启动时自动读取本地会话；即使本地会话失效，也会静默尝试微信登录，按已有账号身份直接进入管理员端或员工端。本地存在多个身份时才要求选择。

员工端：首页统计、报工（款式→工序→捆号，自动带数量，未定价工序不可选）、我的报工、发起争议、我的工资明细、重新绑定微信。

管理员端（完整现场管理）：工作台、款式列表/新建/详情（工序与工价、捆号）、捆号管理、员工列表/详情、车间管理、工序分组、报工审核（筛选/多选/批量/驳回原因/删除确认）、争议处理、管理员代报（多捆、汇总件数）、工资统计、工资结算（款式汇总、员工明细、单人/多选结算、历史）、公司与邀请、设置 Web 管理密码。

---

## 四、快速开始

### 4.1 环境要求

- Node.js ≥ 22
- pnpm ≥ 10（仓库使用 pnpm 12 验证）
- 可用的 PostgreSQL，数据库 `garment_piecework` 已执行 V1.0 建表脚本

### 4.2 安装依赖

```bash
cd D:\workspace\workBuddy\garment-piecework
pnpm install
```

### 4.3 配置 API 环境变量

```bash
cd apps\api
copy .env.example .env
```

编辑 `apps\api\.env`（真实密钥不要提交到 Git）：

```ini
PORT=3000
DATABASE_URL="postgresql://用户:密码@localhost:5432/garment_piecework?schema=public"
JWT_SECRET=请替换为足够长的随机字符串
WECHAT_MINIPROGRAM_APPID=你的小程序AppID
WECHAT_MINIPROGRAM_SECRET=你的小程序AppSecret
ENABLE_DEV_LOGIN=false
CORS_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
```

### 4.4 生成 Prisma Client

`apps/api/package.json` 已配置 `postinstall: prisma generate`，正常执行 `pnpm install` 时
会自动生成到 `apps/api/src/generated/`（该目录不进版本库）。

如果跳过安装脚本（`--ignore-scripts`）或修改了 `prisma/schema.prisma`，需要手动重新生成：

```bash
cd apps\api
pnpm exec prisma generate
```

### 4.5 启动

```bash
# 根目录
pnpm dev:api      # http://localhost:3000/api ，文档 http://localhost:3000/api/docs
pnpm dev:admin    # http://localhost:5173
```

也可以分别进入目录启动：

```bash
cd apps\api && pnpm run start:dev
cd apps\admin && pnpm run dev
```

### 4.6 小程序

```bash
pnpm dev:mp       # 监听编译到 apps/miniprogram/dist/dev/mp-weixin
# 或
pnpm build:mp     # 生产构建到 apps/miniprogram/dist/build/mp-weixin
```

用微信开发者工具「导入项目」选择对应目录：

1. 填入你自己的小程序 AppID（`src/manifest.json` 中的 `touristappid` 仅用于占位）。
2. 「详情 → 本地设置」勾选**不校验合法域名**（本地 API 是 http://localhost）。
3. 真机调试时把 `apps/miniprogram/src/config.ts` 里的 `API_BASE_URL` 改成电脑局域网 IP。

---

## 五、本地登录方式

### 5.1 小程序（无微信 AppID 时）

1. 在 `apps/api/.env` 加 `ENABLE_DEV_LOGIN=true`，重启 API。
2. 首次进入页展开「本地开发调试」，输入任意 OpenID（如 `dev_boss_001`）并点击「使用该身份继续」。
3. 选择「我是老板」创建公司，或选择「我是员工」用老板提供的公司NO加入。
4. 提交表单时如果微信登录不可用，会弹出输入框让你填写本地开发 OpenID，继续完成流程。
5. 换一个 OpenID 可模拟另一名微信用户（如 `dev_emp_001`）；「清除本地登录」可重新走首次进入。
6. `ENABLE_DEV_LOGIN` 在 `NODE_ENV=production` 下强制失效。
7. 正式发布前把 `apps/miniprogram/src/config.ts` 的 `ENABLE_DEV_UI` 改为 `false`，隐藏开发入口。

> 公司NO 是员工加入专用的 8 位邀请码，不是 Web 登录用的 C 开头公司编号。公司编号相当于租户标识，不能单独作为加入凭证。

### 5.2 Web 管理后台

设置密码两种方式：

1. 在小程序首次进入选择「我是老板」创建公司时填写 **Web 管理密码**（推荐，创建公司即可用）；
2. 已登录小程序的管理员，在「管理工作台 → 设置 Web 管理密码」中设置（仅创始管理员）。

然后打开 http://localhost:5173 ，输入**公司编号**（创建公司后返回，也可在 Web「公司设置」查看）和管理密码。

> 说明：V1.0 数据库已有 `companies.admin_password_hash` 字段，因此 Web 采用公司级管理密码，不需要新增表。所有 Web 操作仍以具体管理员身份写入操作日志。

---

## 六、数据库迁移（重要：全部未执行）

当前数据库仍是 V1.0 结构。仓库内有三个迁移文件，**均未执行**：

| 迁移 | 内容 | 状态 |
|---|---|---|
| `0001_settlement_recalculation.sql` | 已结算金额重算、结算修正、移除不可变触发器 | **不批准执行**（与最新工资规则冲突） |
| `0002_process_groups_and_nullable_price.sql` | 公司级工序分组、`group_id` 可空关联、`unit_price` 允许 NULL、完工后仅允许改价/分组 | 已编写，待批准；执行前需备份并在测试库验证 |
| `0003_bundle_number_counters.sql` | `bundle_number_counters` 表、按款回填历史最大编号、编号只增不减 | 已编写，待批准；执行前需备份并在测试库验证 |
| `0004_style_basic_info_and_other_costs.sql` | 款式经营信息（客户公司、订单件数、整件报价、预计交期）+ `style_other_costs` 其他成本子表 | 已编写，待批准；执行前需备份并在测试库验证 |

**迁移前当前库可完成**：建公司、建款（未定价会临时按 0 保存并提示）、有价工序的文本批量录入、捆号（编号在“最大编号被删除”的极端情况下可能复用）、报工、审核、争议、工资统计、首次结算与批量结算。单独新增/批量保存未定价工序会返回 `PRICE_NULL_MIGRATION_REQUIRED`，提示先执行迁移 0002。款式经营信息（客户公司/件数/报价/交期/其他成本）在 0004 执行前只读降级，写入返回 `STYLE_BASIC_MIGRATION_REQUIRED`。

**执行 0002/0003/0004 后启用**：真正的未定价（NULL 与 0 区分）、公司级工序分组、完工后仅改价、捆号编号严格只增不减、款式经营信息与成本编辑。

**本期明确不做**：已结算金额重算、结算修正、重新开启、差额补发；即使将来执行 0001 也不启用这些入口。

执行前必须：备份数据库 → 在测试库验证 → 由项目负责人确认。示例：

```bash
psql "postgresql://用户:密码@localhost:5432/garment_piecework" \
  -f apps/api/prisma/migrations/0002_process_groups_and_nullable_price.sql
psql "postgresql://用户:密码@localhost:5432/garment_piecework" \
  -f apps/api/prisma/migrations/0003_bundle_number_counters.sql
```

> 不要执行 `0001_settlement_recalculation.sql`。

---

## 七、验证命令

```bash
pnpm type-check     # API tsc + 小程序 vue-tsc + Web 构建（含 vue-tsc）
pnpm test           # 后端单元测试：金额 Decimal、工序文本解析、捆号文本解析、健康检查
pnpm build:api
pnpm build:admin
pnpm build:mp
```

本次统一实施实际执行的验证：

- `pnpm test`：4 个测试文件、19 项测试全部通过
- `pnpm --filter api exec tsc --noEmit`：通过
- `pnpm --filter miniprogram type-check`：通过
- `pnpm build:admin`：通过
- `pnpm build:api`、`pnpm build:mp`：通过
- 本地启动 API 后真实接口冒烟：工序分组迁移提示、工序文本预览、未定价批量拒绝、捆号文本预览、捆号状态、结算修正禁用、已结算款式拒绝改价；冒烟前后数据量一致（详见 `docs/统一实施交付报告.md`）

---

## 八、已知限制

1. **迁移未执行**：0002/0003/0004 未批准执行；未定价、分组、严格不复用编号、款式经营信息与成本均使用兼容降级或明确提示，见第六节。
2. **结算金额精度**：`settlements.total_amount` 仍为 `NUMERIC(14,2)`，明细为三位小数；工资页同时展示“当前计算金额”和“已结算金额”。
3. **不提供结算修正**：已结算记录不可修改、不可删除、不重算；如线下发现差额，由管理员线下处理，系统不记录差额补发。
4. **改价范围**：生产中、已完成未结算款式可改价；已结算、已归档款式禁止改价。改价只影响未结算工资。
5. **未定价兼容**：0002 执行前，建款时的未定价工序会以 0 临时保存并提示；单独/批量新增未定价工序返回迁移提示。
6. **小程序开发登录**：正式发布前需关闭 `ENABLE_DEV_LOGIN` 并设置 `ENABLE_DEV_UI=false`。
7. **金额舍入**：明细金额 = 数量 × 单价（三位小数，数据库检查约束要求精确等于）；总额为明细之和，未额外引入四舍五入规则。

---

## 九、冒烟测试数据

端到端验证在开发库中创建了少量测试数据（公司名含「冒烟测试」「争议测试」）。如需清理，请先确认后按公司维度删除；**不要**直接清空业务表。生产环境请勿执行冒烟脚本。

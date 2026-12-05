-- =============================================================================
-- 服装厂计件工资管理系统 · 完整数据库结构（全新环境一次性建库）
-- =============================================================================
-- 生成时间：2026-12-04
-- 生成方式：由迁移后的开发库（garment_piecework）反向导出，等价于「V1.0 基线 + 0001~0004 迁移」的最终结构
--
-- 适用场景：新建生产库 / 测试库 / 演示库，只需执行本文件一次
-- 已执行迁移：
--   0001_settlement_recalculation            结算金额精度 3 位、结算可修正不可删、完工后可改价
--   0002_process_groups_and_nullable_price   工序分组主表、单价允许 NULL（未定价）
--   0003_bundle_number_counters              捆号编号只增不减（每款计数器）
--   0004_style_basic_info_and_other_costs    款式经营信息四列 + 其他成本子表
--
-- 前置要求：PostgreSQL >= 15（用到 gen_random_uuid()、TIMESTAMPTZ(6)、部分索引）
-- 执行方式：
--   createdb -E UTF8 garment_piecework
--   psql -v ON_ERROR_STOP=1 -d garment_piecework -f schema_full_v2.sql
--
-- 说明：
--   1. 全部主键由应用层生成 UUID，数据库不依赖序列，无需 SEQUENCE 重置。
--   2. 金额字段统一 NUMERIC(14,3) / NUMERIC(12,3)，禁止 float。
--   3. 触发器是业务红线的一部分（结算不可删、捆号不复用、报工唯一等），不要单独删除。
--   4. 本文件末尾写入 schema_migrations 台账，后续增量迁移脚本据此跳过。
-- =============================================================================

BEGIN;

-- 建库时区与编码由 createdb 决定；此处只做搜索路径保护
SET search_path = public;

-- =============================================================================
-- 一、表结构
-- =============================================================================

-- ---------------------------------------------------------------- companies
CREATE TABLE IF NOT EXISTS companies (
    id uuid NOT NULL,
    company_no character varying(20) NOT NULL,
    name character varying(100) NOT NULL,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    admin_password_hash character varying(255),
    CONSTRAINT companies_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- admins
CREATE TABLE IF NOT EXISTS admins (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    openid character varying(128) NOT NULL,
    unionid character varying(128),
    name character varying(50) NOT NULL,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    joined_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    is_founder boolean DEFAULT false NOT NULL,
    CONSTRAINT admins_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- admin_invitations
CREATE TABLE IF NOT EXISTS admin_invitations (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    token_hash character varying(128) NOT NULL,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    expires_at timestamp with time zone,
    created_by_admin_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT admin_invitations_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- admin_invitation_uses
CREATE TABLE IF NOT EXISTS admin_invitation_uses (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    invitation_id uuid NOT NULL,
    admin_id uuid NOT NULL,
    used_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT admin_invitation_uses_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- styles
CREATE TABLE IF NOT EXISTS styles (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    style_no character varying(20) NOT NULL,
    name character varying(100) NOT NULL,
    remark character varying(200),
    production_scope character varying(20) DEFAULT 'all'::character varying NOT NULL,
    status character varying(20) DEFAULT 'production'::character varying NOT NULL,
    created_by_admin_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    completed_at timestamp with time zone,
    settled_at timestamp with time zone,
    archived_at timestamp with time zone,
    customer_name character varying(50),
    order_quantity integer,
    whole_garment_price numeric(12,3),
    expected_delivery_date date,
    CONSTRAINT styles_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- bundle_number_counters
CREATE TABLE IF NOT EXISTS bundle_number_counters (
    company_id uuid NOT NULL,
    style_id uuid NOT NULL,
    last_no integer DEFAULT 0 NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bundle_number_counters_pkey PRIMARY KEY (company_id, style_id)
);

-- ---------------------------------------------------------------- bundles
CREATE TABLE IF NOT EXISTS bundles (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    style_id uuid NOT NULL,
    bundle_no integer NOT NULL,
    size character varying(30),
    quantity integer NOT NULL,
    remark character varying(200),
    has_reported boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT bundles_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- company_invitation_codes
CREATE TABLE IF NOT EXISTS company_invitation_codes (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    code character varying(32) NOT NULL,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    expires_at timestamp with time zone,
    created_by_admin_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_invitation_codes_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- employee_number_counters
CREATE TABLE IF NOT EXISTS employee_number_counters (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    last_number integer DEFAULT 0 NOT NULL,
    CONSTRAINT employee_number_counters_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- employees
CREATE TABLE IF NOT EXISTS employees (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    employee_no character varying(20) NOT NULL,
    name character varying(50) NOT NULL,
    remark character varying(200),
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT employees_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- employee_rebind_tokens
CREATE TABLE IF NOT EXISTS employee_rebind_tokens (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    employee_id uuid NOT NULL,
    token_hash character varying(128) NOT NULL,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    used_at timestamp with time zone,
    created_by_admin_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT employee_rebind_tokens_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- employee_wechat_bindings
CREATE TABLE IF NOT EXISTS employee_wechat_bindings (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    employee_id uuid NOT NULL,
    openid character varying(128) NOT NULL,
    unionid character varying(128),
    bound_at timestamp with time zone DEFAULT now() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT employee_wechat_bindings_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- workshops
CREATE TABLE IF NOT EXISTS workshops (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    name character varying(50) NOT NULL,
    status character varying(20) DEFAULT 'active'::character varying NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT workshops_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- employee_workshops
CREATE TABLE IF NOT EXISTS employee_workshops (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    employee_id uuid NOT NULL,
    workshop_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT employee_workshops_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- operation_logs
CREATE TABLE IF NOT EXISTS operation_logs (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    operator_type character varying(20) NOT NULL,
    operator_id uuid,
    action_type character varying(50) NOT NULL,
    target_type character varying(50) NOT NULL,
    target_id uuid,
    summary character varying(500) NOT NULL,
    detail jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT operation_logs_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- process_groups
CREATE TABLE IF NOT EXISTS process_groups (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT process_groups_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- process_templates
CREATE TABLE IF NOT EXISTS process_templates (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    remark character varying(200),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT process_templates_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- process_template_items
CREATE TABLE IF NOT EXISTS process_template_items (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    template_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    group_name character varying(100),
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT process_template_items_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- report_disputes
CREATE TABLE IF NOT EXISTS report_disputes (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    report_id uuid NOT NULL,
    original_employee_id uuid NOT NULL,
    challenger_employee_id uuid NOT NULL,
    reason character varying(200),
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    result character varying(30),
    handler_admin_id uuid,
    handled_at timestamp with time zone,
    reject_reason character varying(200),
    terminated_at timestamp with time zone,
    termination_reason character varying(200),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT report_disputes_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- style_processes
CREATE TABLE IF NOT EXISTS style_processes (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    style_id uuid NOT NULL,
    name character varying(100) NOT NULL,
    group_name character varying(100),
    unit_price numeric(12,3),
    sort_order integer DEFAULT 0 NOT NULL,
    has_reported boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    group_id uuid,
    CONSTRAINT style_processes_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- reports
CREATE TABLE IF NOT EXISTS reports (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    style_id uuid NOT NULL,
    style_process_id uuid NOT NULL,
    bundle_id uuid NOT NULL,
    employee_id uuid NOT NULL,
    source character varying(20) NOT NULL,
    operator_admin_id uuid,
    operator_remark character varying(200),
    reported_at timestamp with time zone DEFAULT now() NOT NULL,
    status character varying(20) DEFAULT 'pending'::character varying NOT NULL,
    reviewed_by_admin_id uuid,
    reviewed_at timestamp with time zone,
    reject_reason character varying(200),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT reports_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- settlements
CREATE TABLE IF NOT EXISTS settlements (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    style_id uuid NOT NULL,
    employee_id uuid NOT NULL,
    total_amount numeric(14,3) NOT NULL,
    payment_method character varying(20) NOT NULL,
    settled_at timestamp with time zone DEFAULT now() NOT NULL,
    operator_admin_id uuid NOT NULL,
    remark character varying(200),
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT settlements_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- settlement_process_items
CREATE TABLE IF NOT EXISTS settlement_process_items (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    settlement_id uuid NOT NULL,
    process_name character varying(100) NOT NULL,
    group_name character varying(100),
    quantity integer NOT NULL,
    unit_price numeric(12,3) NOT NULL,
    amount numeric(14,3) NOT NULL,
    CONSTRAINT settlement_process_items_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- settlement_report_items
CREATE TABLE IF NOT EXISTS settlement_report_items (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    settlement_id uuid NOT NULL,
    report_id uuid NOT NULL,
    process_name character varying(100) NOT NULL,
    bundle_no integer NOT NULL,
    size character varying(30),
    quantity integer NOT NULL,
    unit_price numeric(12,3) NOT NULL,
    amount numeric(14,3) NOT NULL,
    CONSTRAINT settlement_report_items_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- style_number_counters
CREATE TABLE IF NOT EXISTS style_number_counters (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    year_month character(6) NOT NULL,
    last_number integer DEFAULT 0 NOT NULL,
    CONSTRAINT style_number_counters_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- style_other_costs
-- 款式其他成本，经营参考，不参与工资
CREATE TABLE IF NOT EXISTS style_other_costs (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    style_id uuid NOT NULL,
    name character varying(30) NOT NULL,
    amount numeric(12,3) DEFAULT 0 NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    updated_at timestamp(6) with time zone DEFAULT now() NOT NULL,
    CONSTRAINT style_other_costs_pkey PRIMARY KEY (id)
);

-- ---------------------------------------------------------------- style_workshops
CREATE TABLE IF NOT EXISTS style_workshops (
    id uuid NOT NULL,
    company_id uuid NOT NULL,
    style_id uuid NOT NULL,
    workshop_id uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT style_workshops_pkey PRIMARY KEY (id)
);

-- =============================================================================
-- 二、索引（含外键所依赖的复合唯一索引，必须先于约束创建）
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_admin_invitation_uses_admin ON public.admin_invitation_uses USING btree (company_id, admin_id);
CREATE INDEX IF NOT EXISTS idx_admin_invitation_uses_invitation ON public.admin_invitation_uses USING btree (company_id, invitation_id);
CREATE INDEX IF NOT EXISTS idx_admin_invites_creator ON public.admin_invitations USING btree (company_id, created_by_admin_id);
CREATE INDEX IF NOT EXISTS idx_admins_company_status ON public.admins USING btree (company_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS uq_admins_one_active_admin_per_openid ON public.admins USING btree (openid) WHERE ((status)::text = 'active'::text);
CREATE UNIQUE INDEX IF NOT EXISTS uq_admins_one_founder_per_company ON public.admins USING btree (company_id) WHERE (is_founder = true);
CREATE INDEX IF NOT EXISTS idx_bundles_style ON public.bundles USING btree (company_id, style_id);
CREATE INDEX IF NOT EXISTS idx_bundles_style_no ON public.bundles USING btree (style_id, bundle_no);
CREATE INDEX IF NOT EXISTS idx_company_invites_creator ON public.company_invitation_codes USING btree (company_id, created_by_admin_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_company_one_active_employee_invite ON public.company_invitation_codes USING btree (company_id) WHERE ((status)::text = 'active'::text);
CREATE INDEX IF NOT EXISTS idx_rebind_tokens_creator ON public.employee_rebind_tokens USING btree (company_id, created_by_admin_id);
CREATE INDEX IF NOT EXISTS idx_rebind_tokens_employee ON public.employee_rebind_tokens USING btree (company_id, employee_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_employee_one_active_rebind_token ON public.employee_rebind_tokens USING btree (employee_id) WHERE ((status)::text = 'active'::text);
CREATE INDEX IF NOT EXISTS idx_employee_bindings_company_employee ON public.employee_wechat_bindings USING btree (company_id, employee_id);
CREATE INDEX IF NOT EXISTS idx_employee_workshops_employee ON public.employee_workshops USING btree (company_id, employee_id);
CREATE INDEX IF NOT EXISTS idx_employee_workshops_workshop ON public.employee_workshops USING btree (company_id, workshop_id);
CREATE INDEX IF NOT EXISTS idx_employees_company_status ON public.employees USING btree (company_id, status);
CREATE INDEX IF NOT EXISTS idx_operation_logs_company_time ON public.operation_logs USING btree (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_operation_logs_target ON public.operation_logs USING btree (company_id, target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_process_groups_company ON public.process_groups USING btree (company_id, sort_order, name);
CREATE INDEX IF NOT EXISTS idx_disputes_challenger_employee ON public.report_disputes USING btree (company_id, challenger_employee_id);
CREATE INDEX IF NOT EXISTS idx_disputes_company_status_time ON public.report_disputes USING btree (company_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_disputes_handler_admin ON public.report_disputes USING btree (company_id, handler_admin_id);
CREATE INDEX IF NOT EXISTS idx_disputes_original_employee ON public.report_disputes USING btree (company_id, original_employee_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_report_one_pending_dispute ON public.report_disputes USING btree (company_id, report_id) WHERE ((status)::text = 'pending'::text);
CREATE INDEX IF NOT EXISTS idx_reports_approved_employee_style ON public.reports USING btree (company_id, employee_id, style_id) WHERE ((status)::text = 'approved'::text);
CREATE INDEX IF NOT EXISTS idx_reports_company_status_time ON public.reports USING btree (company_id, status, reported_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_employee ON public.reports USING btree (company_id, employee_id);
CREATE INDEX IF NOT EXISTS idx_reports_employee_style ON public.reports USING btree (company_id, employee_id, style_id);
CREATE INDEX IF NOT EXISTS idx_reports_operator_admin ON public.reports USING btree (company_id, operator_admin_id);
CREATE INDEX IF NOT EXISTS idx_reports_reviewer_admin ON public.reports USING btree (company_id, reviewed_by_admin_id);
CREATE INDEX IF NOT EXISTS idx_reports_style ON public.reports USING btree (company_id, style_id);
CREATE INDEX IF NOT EXISTS idx_reports_style_process_bundle ON public.reports USING btree (style_id, style_process_id, bundle_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_reports_active_bundle_process ON public.reports USING btree (bundle_id, style_process_id) WHERE ((status)::text = ANY ((ARRAY['pending'::character varying, 'approved'::character varying])::text[]));
CREATE INDEX IF NOT EXISTS idx_settlement_process_items_settlement ON public.settlement_process_items USING btree (company_id, settlement_id);
CREATE INDEX IF NOT EXISTS idx_settlement_report_items_settlement ON public.settlement_report_items USING btree (company_id, settlement_id);
CREATE INDEX IF NOT EXISTS idx_settlements_company_time ON public.settlements USING btree (company_id, settled_at DESC);
CREATE INDEX IF NOT EXISTS idx_settlements_employee_time ON public.settlements USING btree (company_id, employee_id, settled_at DESC);
CREATE INDEX IF NOT EXISTS idx_settlements_operator_admin ON public.settlements USING btree (company_id, operator_admin_id);
CREATE INDEX IF NOT EXISTS idx_settlements_style ON public.settlements USING btree (company_id, style_id);
CREATE INDEX IF NOT EXISTS idx_style_other_costs_style ON public.style_other_costs USING btree (company_id, style_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_style_processes_style ON public.style_processes USING btree (company_id, style_id);
CREATE INDEX IF NOT EXISTS idx_style_workshops_style ON public.style_workshops USING btree (company_id, style_id);
CREATE INDEX IF NOT EXISTS idx_style_workshops_workshop ON public.style_workshops USING btree (company_id, workshop_id);
CREATE INDEX IF NOT EXISTS idx_styles_company_status_created ON public.styles USING btree (company_id, status, created_at DESC);

-- =============================================================================
-- 三、唯一 / 外键 / 检查约束
-- =============================================================================

-- 3.1 唯一约束与检查约束

-- admin_invitation_uses
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_invitation_uses_invitation_id_admin_id_key' AND conrelid = 'admin_invitation_uses'::regclass) THEN
        ALTER TABLE admin_invitation_uses ADD CONSTRAINT admin_invitation_uses_invitation_id_admin_id_key UNIQUE (invitation_id, admin_id);
    END IF;
END $$;

-- admin_invitations
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_invitations_company_id_id_key' AND conrelid = 'admin_invitations'::regclass) THEN
        ALTER TABLE admin_invitations ADD CONSTRAINT admin_invitations_company_id_id_key UNIQUE (company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_invitations_token_hash_key' AND conrelid = 'admin_invitations'::regclass) THEN
        ALTER TABLE admin_invitations ADD CONSTRAINT admin_invitations_token_hash_key UNIQUE (token_hash);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_invitations_status_check' AND conrelid = 'admin_invitations'::regclass) THEN
        ALTER TABLE admin_invitations ADD CONSTRAINT admin_invitations_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'disabled'::character varying, 'expired'::character varying])::text[])));
    END IF;
END $$;

-- admins
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admins_company_id_id_key' AND conrelid = 'admins'::regclass) THEN
        ALTER TABLE admins ADD CONSTRAINT admins_company_id_id_key UNIQUE (company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admins_company_id_openid_key' AND conrelid = 'admins'::regclass) THEN
        ALTER TABLE admins ADD CONSTRAINT admins_company_id_openid_key UNIQUE (company_id, openid);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admins_status_check' AND conrelid = 'admins'::regclass) THEN
        ALTER TABLE admins ADD CONSTRAINT admins_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'removed'::character varying])::text[])));
    END IF;
END $$;

-- bundles
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bundles_company_id_id_key' AND conrelid = 'bundles'::regclass) THEN
        ALTER TABLE bundles ADD CONSTRAINT bundles_company_id_id_key UNIQUE (company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bundles_company_id_style_id_id_key' AND conrelid = 'bundles'::regclass) THEN
        ALTER TABLE bundles ADD CONSTRAINT bundles_company_id_style_id_id_key UNIQUE (company_id, style_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bundles_style_id_bundle_no_key' AND conrelid = 'bundles'::regclass) THEN
        ALTER TABLE bundles ADD CONSTRAINT bundles_style_id_bundle_no_key UNIQUE (style_id, bundle_no);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bundles_bundle_no_check' AND conrelid = 'bundles'::regclass) THEN
        ALTER TABLE bundles ADD CONSTRAINT bundles_bundle_no_check CHECK ((bundle_no > 0));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bundles_quantity_check' AND conrelid = 'bundles'::regclass) THEN
        ALTER TABLE bundles ADD CONSTRAINT bundles_quantity_check CHECK ((quantity > 0));
    END IF;
END $$;

-- companies
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'companies_company_no_key' AND conrelid = 'companies'::regclass) THEN
        ALTER TABLE companies ADD CONSTRAINT companies_company_no_key UNIQUE (company_no);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'companies_status_check' AND conrelid = 'companies'::regclass) THEN
        ALTER TABLE companies ADD CONSTRAINT companies_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'disabled'::character varying])::text[])));
    END IF;
END $$;

-- company_invitation_codes
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_invitation_codes_code_key' AND conrelid = 'company_invitation_codes'::regclass) THEN
        ALTER TABLE company_invitation_codes ADD CONSTRAINT company_invitation_codes_code_key UNIQUE (code);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_invitation_codes_company_id_id_key' AND conrelid = 'company_invitation_codes'::regclass) THEN
        ALTER TABLE company_invitation_codes ADD CONSTRAINT company_invitation_codes_company_id_id_key UNIQUE (company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_invitation_codes_status_check' AND conrelid = 'company_invitation_codes'::regclass) THEN
        ALTER TABLE company_invitation_codes ADD CONSTRAINT company_invitation_codes_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'disabled'::character varying, 'expired'::character varying])::text[])));
    END IF;
END $$;

-- employee_number_counters
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_number_counters_company_id_key' AND conrelid = 'employee_number_counters'::regclass) THEN
        ALTER TABLE employee_number_counters ADD CONSTRAINT employee_number_counters_company_id_key UNIQUE (company_id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_number_counters_last_number_check' AND conrelid = 'employee_number_counters'::regclass) THEN
        ALTER TABLE employee_number_counters ADD CONSTRAINT employee_number_counters_last_number_check CHECK ((last_number >= 0));
    END IF;
END $$;

-- employee_rebind_tokens
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_rebind_tokens_token_hash_key' AND conrelid = 'employee_rebind_tokens'::regclass) THEN
        ALTER TABLE employee_rebind_tokens ADD CONSTRAINT employee_rebind_tokens_token_hash_key UNIQUE (token_hash);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_rebind_tokens_check' AND conrelid = 'employee_rebind_tokens'::regclass) THEN
        ALTER TABLE employee_rebind_tokens ADD CONSTRAINT employee_rebind_tokens_check CHECK (((((status)::text = 'used'::text) AND (used_at IS NOT NULL)) OR (((status)::text <> 'used'::text) AND (used_at IS NULL))));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_rebind_tokens_status_check' AND conrelid = 'employee_rebind_tokens'::regclass) THEN
        ALTER TABLE employee_rebind_tokens ADD CONSTRAINT employee_rebind_tokens_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'used'::character varying, 'expired'::character varying, 'revoked'::character varying])::text[])));
    END IF;
END $$;

-- employee_wechat_bindings
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_wechat_bindings_employee_id_key' AND conrelid = 'employee_wechat_bindings'::regclass) THEN
        ALTER TABLE employee_wechat_bindings ADD CONSTRAINT employee_wechat_bindings_employee_id_key UNIQUE (employee_id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_wechat_bindings_openid_key' AND conrelid = 'employee_wechat_bindings'::regclass) THEN
        ALTER TABLE employee_wechat_bindings ADD CONSTRAINT employee_wechat_bindings_openid_key UNIQUE (openid);
    END IF;
END $$;

-- employee_workshops
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_workshops_employee_id_workshop_id_key' AND conrelid = 'employee_workshops'::regclass) THEN
        ALTER TABLE employee_workshops ADD CONSTRAINT employee_workshops_employee_id_workshop_id_key UNIQUE (employee_id, workshop_id);
    END IF;
END $$;

-- employees
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employees_company_id_employee_no_key' AND conrelid = 'employees'::regclass) THEN
        ALTER TABLE employees ADD CONSTRAINT employees_company_id_employee_no_key UNIQUE (company_id, employee_no);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employees_company_id_id_key' AND conrelid = 'employees'::regclass) THEN
        ALTER TABLE employees ADD CONSTRAINT employees_company_id_id_key UNIQUE (company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employees_status_check' AND conrelid = 'employees'::regclass) THEN
        ALTER TABLE employees ADD CONSTRAINT employees_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'disabled'::character varying])::text[])));
    END IF;
END $$;

-- operation_logs
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'operation_logs_operator_type_check' AND conrelid = 'operation_logs'::regclass) THEN
        ALTER TABLE operation_logs ADD CONSTRAINT operation_logs_operator_type_check CHECK (((operator_type)::text = ANY ((ARRAY['admin'::character varying, 'employee'::character varying, 'system'::character varying])::text[])));
    END IF;
END $$;

-- process_groups
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_process_groups_company_id' AND conrelid = 'process_groups'::regclass) THEN
        ALTER TABLE process_groups ADD CONSTRAINT uq_process_groups_company_id UNIQUE (company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_process_groups_company_name' AND conrelid = 'process_groups'::regclass) THEN
        ALTER TABLE process_groups ADD CONSTRAINT uq_process_groups_company_name UNIQUE (company_id, name);
    END IF;
END $$;

-- process_template_items
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'process_template_items_template_id_name_key' AND conrelid = 'process_template_items'::regclass) THEN
        ALTER TABLE process_template_items ADD CONSTRAINT process_template_items_template_id_name_key UNIQUE (template_id, name);
    END IF;
END $$;

-- process_templates
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'process_templates_company_id_id_key' AND conrelid = 'process_templates'::regclass) THEN
        ALTER TABLE process_templates ADD CONSTRAINT process_templates_company_id_id_key UNIQUE (company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'process_templates_company_id_name_key' AND conrelid = 'process_templates'::regclass) THEN
        ALTER TABLE process_templates ADD CONSTRAINT process_templates_company_id_name_key UNIQUE (company_id, name);
    END IF;
END $$;

-- report_disputes
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_disputes_company_id_id_key' AND conrelid = 'report_disputes'::regclass) THEN
        ALTER TABLE report_disputes ADD CONSTRAINT report_disputes_company_id_id_key UNIQUE (company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_disputes_check' AND conrelid = 'report_disputes'::regclass) THEN
        ALTER TABLE report_disputes ADD CONSTRAINT report_disputes_check CHECK ((original_employee_id <> challenger_employee_id));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_disputes_check1' AND conrelid = 'report_disputes'::regclass) THEN
        ALTER TABLE report_disputes ADD CONSTRAINT report_disputes_check1 CHECK (((((status)::text = 'pending'::text) AND (result IS NULL) AND (handler_admin_id IS NULL) AND (handled_at IS NULL) AND (reject_reason IS NULL) AND (terminated_at IS NULL) AND (termination_reason IS NULL)) OR (((status)::text = 'resolved'::text) AND (result IS NOT NULL) AND (handler_admin_id IS NOT NULL) AND (handled_at IS NOT NULL) AND (terminated_at IS NULL) AND (termination_reason IS NULL) AND ((((result)::text = 'reject_original_report'::text) AND (reject_reason IS NOT NULL)) OR (((result)::text = ANY ((ARRAY['confirm_original'::character varying, 'confirm_challenger'::character varying])::text[])) AND (reject_reason IS NULL)))) OR (((status)::text = 'terminated'::text) AND (result IS NULL) AND (handler_admin_id IS NULL) AND (handled_at IS NULL) AND (reject_reason IS NULL) AND (terminated_at IS NOT NULL) AND (termination_reason IS NOT NULL))));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_disputes_result_check' AND conrelid = 'report_disputes'::regclass) THEN
        ALTER TABLE report_disputes ADD CONSTRAINT report_disputes_result_check CHECK (((result)::text = ANY ((ARRAY['confirm_original'::character varying, 'confirm_challenger'::character varying, 'reject_original_report'::character varying])::text[])));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_disputes_status_check' AND conrelid = 'report_disputes'::regclass) THEN
        ALTER TABLE report_disputes ADD CONSTRAINT report_disputes_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'resolved'::character varying, 'terminated'::character varying])::text[])));
    END IF;
END $$;

-- reports
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_company_id_id_key' AND conrelid = 'reports'::regclass) THEN
        ALTER TABLE reports ADD CONSTRAINT reports_company_id_id_key UNIQUE (company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_check' AND conrelid = 'reports'::regclass) THEN
        ALTER TABLE reports ADD CONSTRAINT reports_check CHECK (((((source)::text = 'employee'::text) AND (operator_admin_id IS NULL)) OR (((source)::text = 'admin_proxy'::text) AND (operator_admin_id IS NOT NULL))));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_check1' AND conrelid = 'reports'::regclass) THEN
        ALTER TABLE reports ADD CONSTRAINT reports_check1 CHECK (((((status)::text = 'pending'::text) AND (reviewed_by_admin_id IS NULL) AND (reviewed_at IS NULL) AND (reject_reason IS NULL)) OR (((status)::text = 'approved'::text) AND (reviewed_by_admin_id IS NOT NULL) AND (reviewed_at IS NOT NULL) AND (reject_reason IS NULL)) OR (((status)::text = 'rejected'::text) AND (reviewed_by_admin_id IS NOT NULL) AND (reviewed_at IS NOT NULL) AND (reject_reason IS NOT NULL))));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_check2' AND conrelid = 'reports'::regclass) THEN
        ALTER TABLE reports ADD CONSTRAINT reports_check2 CHECK ((((source)::text <> 'admin_proxy'::text) OR (((status)::text = 'approved'::text) AND (reviewed_by_admin_id IS NOT NULL) AND (reviewed_at IS NOT NULL))));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_source_check' AND conrelid = 'reports'::regclass) THEN
        ALTER TABLE reports ADD CONSTRAINT reports_source_check CHECK (((source)::text = ANY ((ARRAY['employee'::character varying, 'admin_proxy'::character varying])::text[])));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_status_check' AND conrelid = 'reports'::regclass) THEN
        ALTER TABLE reports ADD CONSTRAINT reports_status_check CHECK (((status)::text = ANY ((ARRAY['pending'::character varying, 'approved'::character varying, 'rejected'::character varying])::text[])));
    END IF;
END $$;

-- settlement_process_items
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlement_process_items_settlement_id_process_name_key' AND conrelid = 'settlement_process_items'::regclass) THEN
        ALTER TABLE settlement_process_items ADD CONSTRAINT settlement_process_items_settlement_id_process_name_key UNIQUE (settlement_id, process_name);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlement_process_items_amount_check' AND conrelid = 'settlement_process_items'::regclass) THEN
        ALTER TABLE settlement_process_items ADD CONSTRAINT settlement_process_items_amount_check CHECK ((amount >= (0)::numeric));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlement_process_items_check' AND conrelid = 'settlement_process_items'::regclass) THEN
        ALTER TABLE settlement_process_items ADD CONSTRAINT settlement_process_items_check CHECK ((amount = ((quantity)::numeric * unit_price)));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlement_process_items_quantity_check' AND conrelid = 'settlement_process_items'::regclass) THEN
        ALTER TABLE settlement_process_items ADD CONSTRAINT settlement_process_items_quantity_check CHECK ((quantity > 0));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlement_process_items_unit_price_check' AND conrelid = 'settlement_process_items'::regclass) THEN
        ALTER TABLE settlement_process_items ADD CONSTRAINT settlement_process_items_unit_price_check CHECK ((unit_price >= (0)::numeric));
    END IF;
END $$;

-- settlement_report_items
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlement_report_items_company_id_report_id_key' AND conrelid = 'settlement_report_items'::regclass) THEN
        ALTER TABLE settlement_report_items ADD CONSTRAINT settlement_report_items_company_id_report_id_key UNIQUE (company_id, report_id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlement_report_items_amount_check' AND conrelid = 'settlement_report_items'::regclass) THEN
        ALTER TABLE settlement_report_items ADD CONSTRAINT settlement_report_items_amount_check CHECK ((amount >= (0)::numeric));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlement_report_items_bundle_no_check' AND conrelid = 'settlement_report_items'::regclass) THEN
        ALTER TABLE settlement_report_items ADD CONSTRAINT settlement_report_items_bundle_no_check CHECK ((bundle_no > 0));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlement_report_items_check' AND conrelid = 'settlement_report_items'::regclass) THEN
        ALTER TABLE settlement_report_items ADD CONSTRAINT settlement_report_items_check CHECK ((amount = ((quantity)::numeric * unit_price)));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlement_report_items_quantity_check' AND conrelid = 'settlement_report_items'::regclass) THEN
        ALTER TABLE settlement_report_items ADD CONSTRAINT settlement_report_items_quantity_check CHECK ((quantity > 0));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlement_report_items_unit_price_check' AND conrelid = 'settlement_report_items'::regclass) THEN
        ALTER TABLE settlement_report_items ADD CONSTRAINT settlement_report_items_unit_price_check CHECK ((unit_price >= (0)::numeric));
    END IF;
END $$;

-- settlements
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlements_company_id_id_key' AND conrelid = 'settlements'::regclass) THEN
        ALTER TABLE settlements ADD CONSTRAINT settlements_company_id_id_key UNIQUE (company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlements_style_id_employee_id_key' AND conrelid = 'settlements'::regclass) THEN
        ALTER TABLE settlements ADD CONSTRAINT settlements_style_id_employee_id_key UNIQUE (style_id, employee_id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlements_payment_method_check' AND conrelid = 'settlements'::regclass) THEN
        ALTER TABLE settlements ADD CONSTRAINT settlements_payment_method_check CHECK (((payment_method)::text = ANY ((ARRAY['cash'::character varying, 'wechat_transfer'::character varying, 'other'::character varying])::text[])));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlements_total_amount_check' AND conrelid = 'settlements'::regclass) THEN
        ALTER TABLE settlements ADD CONSTRAINT settlements_total_amount_check CHECK ((total_amount >= (0)::numeric));
    END IF;
END $$;

-- style_number_counters
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'style_number_counters_company_id_year_month_key' AND conrelid = 'style_number_counters'::regclass) THEN
        ALTER TABLE style_number_counters ADD CONSTRAINT style_number_counters_company_id_year_month_key UNIQUE (company_id, year_month);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'style_number_counters_last_number_check' AND conrelid = 'style_number_counters'::regclass) THEN
        ALTER TABLE style_number_counters ADD CONSTRAINT style_number_counters_last_number_check CHECK ((last_number >= 0));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'style_number_counters_year_month_check' AND conrelid = 'style_number_counters'::regclass) THEN
        ALTER TABLE style_number_counters ADD CONSTRAINT style_number_counters_year_month_check CHECK ((year_month ~ '^[0-9]{6}$'::text));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'style_number_counters_year_month_check1' AND conrelid = 'style_number_counters'::regclass) THEN
        ALTER TABLE style_number_counters ADD CONSTRAINT style_number_counters_year_month_check1 CHECK (((("substring"((year_month)::text, 5, 2))::integer >= 1) AND (("substring"((year_month)::text, 5, 2))::integer <= 12)));
    END IF;
END $$;

-- style_other_costs
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_style_other_costs_name' AND conrelid = 'style_other_costs'::regclass) THEN
        ALTER TABLE style_other_costs ADD CONSTRAINT uq_style_other_costs_name UNIQUE (company_id, style_id, name);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_style_other_costs_amount' AND conrelid = 'style_other_costs'::regclass) THEN
        ALTER TABLE style_other_costs ADD CONSTRAINT chk_style_other_costs_amount CHECK (((amount >= (0)::numeric) AND (amount < (1000000)::numeric)));
    END IF;
END $$;

-- style_processes
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'style_processes_company_id_id_key' AND conrelid = 'style_processes'::regclass) THEN
        ALTER TABLE style_processes ADD CONSTRAINT style_processes_company_id_id_key UNIQUE (company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'style_processes_company_id_style_id_id_key' AND conrelid = 'style_processes'::regclass) THEN
        ALTER TABLE style_processes ADD CONSTRAINT style_processes_company_id_style_id_id_key UNIQUE (company_id, style_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'style_processes_style_id_name_key' AND conrelid = 'style_processes'::regclass) THEN
        ALTER TABLE style_processes ADD CONSTRAINT style_processes_style_id_name_key UNIQUE (style_id, name);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'style_processes_unit_price_check' AND conrelid = 'style_processes'::regclass) THEN
        ALTER TABLE style_processes ADD CONSTRAINT style_processes_unit_price_check CHECK ((unit_price >= (0)::numeric));
    END IF;
END $$;

-- style_workshops
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'style_workshops_style_id_workshop_id_key' AND conrelid = 'style_workshops'::regclass) THEN
        ALTER TABLE style_workshops ADD CONSTRAINT style_workshops_style_id_workshop_id_key UNIQUE (style_id, workshop_id);
    END IF;
END $$;

-- styles
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'styles_company_id_id_key' AND conrelid = 'styles'::regclass) THEN
        ALTER TABLE styles ADD CONSTRAINT styles_company_id_id_key UNIQUE (company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'styles_company_id_name_key' AND conrelid = 'styles'::regclass) THEN
        ALTER TABLE styles ADD CONSTRAINT styles_company_id_name_key UNIQUE (company_id, name);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'styles_company_id_style_no_key' AND conrelid = 'styles'::regclass) THEN
        ALTER TABLE styles ADD CONSTRAINT styles_company_id_style_no_key UNIQUE (company_id, style_no);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_styles_order_quantity' AND conrelid = 'styles'::regclass) THEN
        ALTER TABLE styles ADD CONSTRAINT chk_styles_order_quantity CHECK (((order_quantity IS NULL) OR ((order_quantity > 0) AND (order_quantity <= 999999)))) NOT VALID;
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_styles_whole_garment_price' AND conrelid = 'styles'::regclass) THEN
        ALTER TABLE styles ADD CONSTRAINT chk_styles_whole_garment_price CHECK (((whole_garment_price IS NULL) OR ((whole_garment_price >= (0)::numeric) AND (whole_garment_price < (1000000)::numeric)))) NOT VALID;
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'styles_check' AND conrelid = 'styles'::regclass) THEN
        ALTER TABLE styles ADD CONSTRAINT styles_check CHECK (((((status)::text = 'production'::text) AND (completed_at IS NULL) AND (settled_at IS NULL) AND (archived_at IS NULL)) OR (((status)::text = 'completed'::text) AND (completed_at IS NOT NULL) AND (settled_at IS NULL) AND (archived_at IS NULL)) OR (((status)::text = 'settled'::text) AND (completed_at IS NOT NULL) AND (settled_at IS NOT NULL) AND (archived_at IS NULL)) OR (((status)::text = 'archived'::text) AND (completed_at IS NOT NULL) AND (settled_at IS NOT NULL) AND (archived_at IS NOT NULL))));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'styles_production_scope_check' AND conrelid = 'styles'::regclass) THEN
        ALTER TABLE styles ADD CONSTRAINT styles_production_scope_check CHECK (((production_scope)::text = ANY ((ARRAY['all'::character varying, 'workshops'::character varying])::text[])));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'styles_production_scope_check1' AND conrelid = 'styles'::regclass) THEN
        ALTER TABLE styles ADD CONSTRAINT styles_production_scope_check1 CHECK ((((production_scope)::text = 'all'::text) OR ((production_scope)::text = 'workshops'::text)));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'styles_status_check' AND conrelid = 'styles'::regclass) THEN
        ALTER TABLE styles ADD CONSTRAINT styles_status_check CHECK (((status)::text = ANY ((ARRAY['production'::character varying, 'completed'::character varying, 'settled'::character varying, 'archived'::character varying])::text[])));
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'styles_style_no_check' AND conrelid = 'styles'::regclass) THEN
        ALTER TABLE styles ADD CONSTRAINT styles_style_no_check CHECK (((style_no)::text ~ '^K[0-9]{6}[0-9]{3}$'::text));
    END IF;
END $$;

-- workshops
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workshops_company_id_id_key' AND conrelid = 'workshops'::regclass) THEN
        ALTER TABLE workshops ADD CONSTRAINT workshops_company_id_id_key UNIQUE (company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workshops_company_id_name_key' AND conrelid = 'workshops'::regclass) THEN
        ALTER TABLE workshops ADD CONSTRAINT workshops_company_id_name_key UNIQUE (company_id, name);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workshops_status_check' AND conrelid = 'workshops'::regclass) THEN
        ALTER TABLE workshops ADD CONSTRAINT workshops_status_check CHECK (((status)::text = ANY ((ARRAY['active'::character varying, 'disabled'::character varying])::text[])));
    END IF;
END $$;

-- 3.2 外键约束

-- admin_invitation_uses
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_invitation_uses_company_id_admin_id_fkey' AND conrelid = 'admin_invitation_uses'::regclass) THEN
        ALTER TABLE admin_invitation_uses ADD CONSTRAINT admin_invitation_uses_company_id_admin_id_fkey FOREIGN KEY (company_id, admin_id) REFERENCES admins(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_invitation_uses_company_id_invitation_id_fkey' AND conrelid = 'admin_invitation_uses'::regclass) THEN
        ALTER TABLE admin_invitation_uses ADD CONSTRAINT admin_invitation_uses_company_id_invitation_id_fkey FOREIGN KEY (company_id, invitation_id) REFERENCES admin_invitations(company_id, id);
    END IF;
END $$;

-- admin_invitations
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_invitations_company_id_created_by_admin_id_fkey' AND conrelid = 'admin_invitations'::regclass) THEN
        ALTER TABLE admin_invitations ADD CONSTRAINT admin_invitations_company_id_created_by_admin_id_fkey FOREIGN KEY (company_id, created_by_admin_id) REFERENCES admins(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admin_invitations_company_id_fkey' AND conrelid = 'admin_invitations'::regclass) THEN
        ALTER TABLE admin_invitations ADD CONSTRAINT admin_invitations_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
    END IF;
END $$;

-- admins
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'admins_company_id_fkey' AND conrelid = 'admins'::regclass) THEN
        ALTER TABLE admins ADD CONSTRAINT admins_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
    END IF;
END $$;

-- bundle_number_counters
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_bundle_counter_style' AND conrelid = 'bundle_number_counters'::regclass) THEN
        ALTER TABLE bundle_number_counters ADD CONSTRAINT fk_bundle_counter_style FOREIGN KEY (company_id, style_id) REFERENCES styles(company_id, id);
    END IF;
END $$;

-- bundles
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bundles_company_id_style_id_fkey' AND conrelid = 'bundles'::regclass) THEN
        ALTER TABLE bundles ADD CONSTRAINT bundles_company_id_style_id_fkey FOREIGN KEY (company_id, style_id) REFERENCES styles(company_id, id);
    END IF;
END $$;

-- company_invitation_codes
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_invitation_codes_company_id_created_by_admin_id_fkey' AND conrelid = 'company_invitation_codes'::regclass) THEN
        ALTER TABLE company_invitation_codes ADD CONSTRAINT company_invitation_codes_company_id_created_by_admin_id_fkey FOREIGN KEY (company_id, created_by_admin_id) REFERENCES admins(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'company_invitation_codes_company_id_fkey' AND conrelid = 'company_invitation_codes'::regclass) THEN
        ALTER TABLE company_invitation_codes ADD CONSTRAINT company_invitation_codes_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
    END IF;
END $$;

-- employee_number_counters
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_number_counters_company_id_fkey' AND conrelid = 'employee_number_counters'::regclass) THEN
        ALTER TABLE employee_number_counters ADD CONSTRAINT employee_number_counters_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
    END IF;
END $$;

-- employee_rebind_tokens
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_rebind_tokens_company_id_created_by_admin_id_fkey' AND conrelid = 'employee_rebind_tokens'::regclass) THEN
        ALTER TABLE employee_rebind_tokens ADD CONSTRAINT employee_rebind_tokens_company_id_created_by_admin_id_fkey FOREIGN KEY (company_id, created_by_admin_id) REFERENCES admins(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_rebind_tokens_company_id_employee_id_fkey' AND conrelid = 'employee_rebind_tokens'::regclass) THEN
        ALTER TABLE employee_rebind_tokens ADD CONSTRAINT employee_rebind_tokens_company_id_employee_id_fkey FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id);
    END IF;
END $$;

-- employee_wechat_bindings
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_wechat_bindings_company_id_employee_id_fkey' AND conrelid = 'employee_wechat_bindings'::regclass) THEN
        ALTER TABLE employee_wechat_bindings ADD CONSTRAINT employee_wechat_bindings_company_id_employee_id_fkey FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id);
    END IF;
END $$;

-- employee_workshops
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_workshops_company_id_employee_id_fkey' AND conrelid = 'employee_workshops'::regclass) THEN
        ALTER TABLE employee_workshops ADD CONSTRAINT employee_workshops_company_id_employee_id_fkey FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employee_workshops_company_id_workshop_id_fkey' AND conrelid = 'employee_workshops'::regclass) THEN
        ALTER TABLE employee_workshops ADD CONSTRAINT employee_workshops_company_id_workshop_id_fkey FOREIGN KEY (company_id, workshop_id) REFERENCES workshops(company_id, id);
    END IF;
END $$;

-- employees
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'employees_company_id_fkey' AND conrelid = 'employees'::regclass) THEN
        ALTER TABLE employees ADD CONSTRAINT employees_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
    END IF;
END $$;

-- operation_logs
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'operation_logs_company_id_fkey' AND conrelid = 'operation_logs'::regclass) THEN
        ALTER TABLE operation_logs ADD CONSTRAINT operation_logs_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
    END IF;
END $$;

-- process_groups
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'process_groups_company_id_fkey' AND conrelid = 'process_groups'::regclass) THEN
        ALTER TABLE process_groups ADD CONSTRAINT process_groups_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
    END IF;
END $$;

-- process_template_items
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'process_template_items_company_id_template_id_fkey' AND conrelid = 'process_template_items'::regclass) THEN
        ALTER TABLE process_template_items ADD CONSTRAINT process_template_items_company_id_template_id_fkey FOREIGN KEY (company_id, template_id) REFERENCES process_templates(company_id, id);
    END IF;
END $$;

-- process_templates
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'process_templates_company_id_fkey' AND conrelid = 'process_templates'::regclass) THEN
        ALTER TABLE process_templates ADD CONSTRAINT process_templates_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
    END IF;
END $$;

-- report_disputes
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_disputes_company_id_challenger_employee_id_fkey' AND conrelid = 'report_disputes'::regclass) THEN
        ALTER TABLE report_disputes ADD CONSTRAINT report_disputes_company_id_challenger_employee_id_fkey FOREIGN KEY (company_id, challenger_employee_id) REFERENCES employees(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_disputes_company_id_fkey' AND conrelid = 'report_disputes'::regclass) THEN
        ALTER TABLE report_disputes ADD CONSTRAINT report_disputes_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_disputes_company_id_handler_admin_id_fkey' AND conrelid = 'report_disputes'::regclass) THEN
        ALTER TABLE report_disputes ADD CONSTRAINT report_disputes_company_id_handler_admin_id_fkey FOREIGN KEY (company_id, handler_admin_id) REFERENCES admins(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_disputes_company_id_original_employee_id_fkey' AND conrelid = 'report_disputes'::regclass) THEN
        ALTER TABLE report_disputes ADD CONSTRAINT report_disputes_company_id_original_employee_id_fkey FOREIGN KEY (company_id, original_employee_id) REFERENCES employees(company_id, id);
    END IF;
END $$;

-- reports
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_company_id_employee_id_fkey' AND conrelid = 'reports'::regclass) THEN
        ALTER TABLE reports ADD CONSTRAINT reports_company_id_employee_id_fkey FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_company_id_operator_admin_id_fkey' AND conrelid = 'reports'::regclass) THEN
        ALTER TABLE reports ADD CONSTRAINT reports_company_id_operator_admin_id_fkey FOREIGN KEY (company_id, operator_admin_id) REFERENCES admins(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_company_id_reviewed_by_admin_id_fkey' AND conrelid = 'reports'::regclass) THEN
        ALTER TABLE reports ADD CONSTRAINT reports_company_id_reviewed_by_admin_id_fkey FOREIGN KEY (company_id, reviewed_by_admin_id) REFERENCES admins(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_company_id_style_id_bundle_id_fkey' AND conrelid = 'reports'::regclass) THEN
        ALTER TABLE reports ADD CONSTRAINT reports_company_id_style_id_bundle_id_fkey FOREIGN KEY (company_id, style_id, bundle_id) REFERENCES bundles(company_id, style_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_company_id_style_id_fkey' AND conrelid = 'reports'::regclass) THEN
        ALTER TABLE reports ADD CONSTRAINT reports_company_id_style_id_fkey FOREIGN KEY (company_id, style_id) REFERENCES styles(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reports_company_id_style_id_style_process_id_fkey' AND conrelid = 'reports'::regclass) THEN
        ALTER TABLE reports ADD CONSTRAINT reports_company_id_style_id_style_process_id_fkey FOREIGN KEY (company_id, style_id, style_process_id) REFERENCES style_processes(company_id, style_id, id);
    END IF;
END $$;

-- settlement_process_items
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlement_process_items_company_id_settlement_id_fkey' AND conrelid = 'settlement_process_items'::regclass) THEN
        ALTER TABLE settlement_process_items ADD CONSTRAINT settlement_process_items_company_id_settlement_id_fkey FOREIGN KEY (company_id, settlement_id) REFERENCES settlements(company_id, id);
    END IF;
END $$;

-- settlement_report_items
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlement_report_items_company_id_settlement_id_fkey' AND conrelid = 'settlement_report_items'::regclass) THEN
        ALTER TABLE settlement_report_items ADD CONSTRAINT settlement_report_items_company_id_settlement_id_fkey FOREIGN KEY (company_id, settlement_id) REFERENCES settlements(company_id, id);
    END IF;
END $$;

-- settlements
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlements_company_id_employee_id_fkey' AND conrelid = 'settlements'::regclass) THEN
        ALTER TABLE settlements ADD CONSTRAINT settlements_company_id_employee_id_fkey FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlements_company_id_operator_admin_id_fkey' AND conrelid = 'settlements'::regclass) THEN
        ALTER TABLE settlements ADD CONSTRAINT settlements_company_id_operator_admin_id_fkey FOREIGN KEY (company_id, operator_admin_id) REFERENCES admins(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'settlements_company_id_style_id_fkey' AND conrelid = 'settlements'::regclass) THEN
        ALTER TABLE settlements ADD CONSTRAINT settlements_company_id_style_id_fkey FOREIGN KEY (company_id, style_id) REFERENCES styles(company_id, id);
    END IF;
END $$;

-- style_number_counters
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'style_number_counters_company_id_fkey' AND conrelid = 'style_number_counters'::regclass) THEN
        ALTER TABLE style_number_counters ADD CONSTRAINT style_number_counters_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
    END IF;
END $$;

-- style_other_costs
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_style_other_costs_style' AND conrelid = 'style_other_costs'::regclass) THEN
        ALTER TABLE style_other_costs ADD CONSTRAINT fk_style_other_costs_style FOREIGN KEY (company_id, style_id) REFERENCES styles(company_id, id);
    END IF;
END $$;

-- style_processes
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_style_processes_group' AND conrelid = 'style_processes'::regclass) THEN
        ALTER TABLE style_processes ADD CONSTRAINT fk_style_processes_group FOREIGN KEY (company_id, group_id) REFERENCES process_groups(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'style_processes_company_id_style_id_fkey' AND conrelid = 'style_processes'::regclass) THEN
        ALTER TABLE style_processes ADD CONSTRAINT style_processes_company_id_style_id_fkey FOREIGN KEY (company_id, style_id) REFERENCES styles(company_id, id);
    END IF;
END $$;

-- style_workshops
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'style_workshops_company_id_style_id_fkey' AND conrelid = 'style_workshops'::regclass) THEN
        ALTER TABLE style_workshops ADD CONSTRAINT style_workshops_company_id_style_id_fkey FOREIGN KEY (company_id, style_id) REFERENCES styles(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'style_workshops_company_id_workshop_id_fkey' AND conrelid = 'style_workshops'::regclass) THEN
        ALTER TABLE style_workshops ADD CONSTRAINT style_workshops_company_id_workshop_id_fkey FOREIGN KEY (company_id, workshop_id) REFERENCES workshops(company_id, id);
    END IF;
END $$;

-- styles
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'styles_company_id_created_by_admin_id_fkey' AND conrelid = 'styles'::regclass) THEN
        ALTER TABLE styles ADD CONSTRAINT styles_company_id_created_by_admin_id_fkey FOREIGN KEY (company_id, created_by_admin_id) REFERENCES admins(company_id, id);
    END IF;
END $$;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'styles_company_id_fkey' AND conrelid = 'styles'::regclass) THEN
        ALTER TABLE styles ADD CONSTRAINT styles_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
    END IF;
END $$;

-- workshops
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'workshops_company_id_fkey' AND conrelid = 'workshops'::regclass) THEN
        ALTER TABLE workshops ADD CONSTRAINT workshops_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id);
    END IF;
END $$;

-- =============================================================================
-- 四、业务函数
-- =============================================================================

-- enforce_style_status_transition
CREATE OR REPLACE FUNCTION public.enforce_style_status_transition()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF NEW.status <> OLD.status THEN
        IF NOT (
            (OLD.status = 'production' AND NEW.status = 'completed')
            OR (OLD.status = 'completed' AND NEW.status = 'settled')
            OR (OLD.status = 'settled' AND NEW.status = 'archived')
        ) THEN
            RAISE EXCEPTION 'Invalid style status transition: % -> %', OLD.status, NEW.status;
        END IF;
    END IF;
    RETURN NEW;
END;
$function$;

-- guard_bundle_mutation
CREATE OR REPLACE FUNCTION public.guard_bundle_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
    v_status VARCHAR(20);
BEGIN
    IF TG_OP = 'DELETE' THEN
        SELECT status INTO v_status
          FROM styles
         WHERE company_id = OLD.company_id AND id = OLD.style_id
         FOR UPDATE;

        IF NOT FOUND OR v_status <> 'production' THEN
            RAISE EXCEPTION 'Bundles can only be deleted while the style is in production';
        END IF;
        RETURN OLD;
    ELSIF TG_OP = 'INSERT' THEN
        SELECT status INTO v_status
          FROM styles
         WHERE company_id = NEW.company_id AND id = NEW.style_id
         FOR UPDATE;

        IF NOT FOUND OR v_status <> 'production' THEN
            RAISE EXCEPTION 'Bundles can only be added while the style is in production';
        END IF;
        RETURN NEW;
    ELSE
        IF NEW.company_id IS DISTINCT FROM OLD.company_id
           OR NEW.style_id IS DISTINCT FROM OLD.style_id THEN
            RAISE EXCEPTION 'A bundle cannot be moved to another company or style';
        END IF;

        SELECT status INTO v_status
          FROM styles
         WHERE company_id = OLD.company_id AND id = OLD.style_id
         FOR UPDATE;

        IF NOT FOUND OR v_status <> 'production' THEN
            IF NEW.size IS DISTINCT FROM OLD.size
               OR NEW.quantity IS DISTINCT FROM OLD.quantity
               OR NEW.bundle_no IS DISTINCT FROM OLD.bundle_no
               OR NEW.style_id IS DISTINCT FROM OLD.style_id
               OR NEW.company_id IS DISTINCT FROM OLD.company_id THEN
                RAISE EXCEPTION 'Bundle production data is locked after style completion';
            END IF;
        END IF;

        IF OLD.has_reported AND (
            NEW.size IS DISTINCT FROM OLD.size
            OR NEW.quantity IS DISTINCT FROM OLD.quantity
        ) THEN
            RAISE EXCEPTION 'Bundle size and quantity cannot change after a report exists';
        END IF;
        RETURN NEW;
    END IF;
END;
$function$;

-- guard_settlement_update
CREATE OR REPLACE FUNCTION public.guard_settlement_update()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF NEW.company_id IS DISTINCT FROM OLD.company_id
       OR NEW.style_id IS DISTINCT FROM OLD.style_id
       OR NEW.employee_id IS DISTINCT FROM OLD.employee_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.settled_at IS DISTINCT FROM OLD.settled_at THEN
        RAISE EXCEPTION 'Settlement identity fields cannot be changed';
    END IF;

    IF NEW.total_amount < 0 THEN
        RAISE EXCEPTION 'Settlement amount cannot be negative';
    END IF;

    RETURN NEW;
END;
$function$;

-- guard_style_process_mutation
CREATE OR REPLACE FUNCTION public.guard_style_process_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
    v_company_id UUID;
    v_style_id UUID;
    v_status VARCHAR(20);
BEGIN
    IF TG_OP = 'UPDATE' AND (
        NEW.company_id IS DISTINCT FROM OLD.company_id
        OR NEW.style_id IS DISTINCT FROM OLD.style_id
    ) THEN
        RAISE EXCEPTION 'A style process cannot be moved to another company or style';
    END IF;

    IF TG_OP = 'DELETE' THEN
        v_company_id := OLD.company_id;
        v_style_id := OLD.style_id;
    ELSE
        v_company_id := NEW.company_id;
        v_style_id := NEW.style_id;
    END IF;

    SELECT status INTO v_status
      FROM styles
     WHERE company_id = v_company_id AND id = v_style_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Style not found for style process';
    END IF;

    IF TG_OP = 'DELETE' OR TG_OP = 'INSERT' THEN
        IF v_status <> 'production' THEN
            RAISE EXCEPTION 'Style processes can only be added or deleted while the style is in production';
        END IF;
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;

    IF v_status = 'settled' OR v_status = 'archived' THEN
        RAISE EXCEPTION 'Style processes are locked after the style is settled or archived';
    END IF;

    IF v_status = 'completed' THEN
        IF NEW.name IS DISTINCT FROM OLD.name
           OR NEW.sort_order IS DISTINCT FROM OLD.sort_order
           OR NEW.has_reported IS DISTINCT FROM OLD.has_reported
           OR NEW.unit_price IS NULL THEN
            RAISE EXCEPTION 'Only unit_price and group may be changed after style completion';
        END IF;
    END IF;

    RETURN NEW;
END;
$function$;

-- mark_reported_sources
CREATE OR REPLACE FUNCTION public.mark_reported_sources()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    UPDATE bundles
       SET has_reported = TRUE,
           updated_at = now()
     WHERE company_id = NEW.company_id
       AND style_id = NEW.style_id
       AND id = NEW.bundle_id;

    UPDATE style_processes
       SET has_reported = TRUE,
           updated_at = now()
     WHERE company_id = NEW.company_id
       AND style_id = NEW.style_id
       AND id = NEW.style_process_id;

    RETURN NEW;
END;
$function$;

-- prevent_delete_nonproduction_style
CREATE OR REPLACE FUNCTION public.prevent_delete_nonproduction_style()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF OLD.status <> 'production' THEN
        RAISE EXCEPTION 'Only a production style can be deleted';
    END IF;
    RETURN OLD;
END;
$function$;

-- prevent_delete_reported_source
CREATE OR REPLACE FUNCTION public.prevent_delete_reported_source()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF OLD.has_reported THEN
        RAISE EXCEPTION 'This record has report history and cannot be deleted';
    END IF;
    RETURN OLD;
END;
$function$;

-- prevent_delete_settled_report
CREATE OR REPLACE FUNCTION public.prevent_delete_settled_report()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM settlement_report_items sri
        WHERE sri.company_id = OLD.company_id
          AND sri.report_id = OLD.id
    ) THEN
        RAISE EXCEPTION 'A report included in a settlement cannot be deleted';
    END IF;
    RETURN OLD;
END;
$function$;

-- prevent_has_reported_reset
CREATE OR REPLACE FUNCTION public.prevent_has_reported_reset()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    IF OLD.has_reported = TRUE AND NEW.has_reported = FALSE THEN
        RAISE EXCEPTION 'has_reported is irreversible and cannot be reset';
    END IF;
    RETURN NEW;
END;
$function$;

-- prevent_settlement_delete
CREATE OR REPLACE FUNCTION public.prevent_settlement_delete()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    RAISE EXCEPTION 'Settlement records cannot be deleted';
END;
$function$;

-- prevent_settlement_item_update
CREATE OR REPLACE FUNCTION public.prevent_settlement_item_update()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    RAISE EXCEPTION 'Settlement items are derived data; delete and rebuild them instead of updating';
END;
$function$;

-- prevent_settlement_mutation
CREATE OR REPLACE FUNCTION public.prevent_settlement_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
    RAISE EXCEPTION 'This record is immutable and cannot be updated or deleted';
END;
$function$;

-- validate_report_insert_and_lock_style
CREATE OR REPLACE FUNCTION public.validate_report_insert_and_lock_style()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
    v_style_status VARCHAR(20);
BEGIN
    SELECT status
      INTO v_style_status
      FROM styles
     WHERE company_id = NEW.company_id
       AND id = NEW.style_id
     FOR UPDATE;

    IF NOT FOUND OR v_style_status <> 'production' THEN
        RAISE EXCEPTION 'Reports can only be created for a production style';
    END IF;

    RETURN NEW;
END;
$function$;

-- =============================================================================
-- 五、触发器
-- =============================================================================

-- bundles
DROP TRIGGER IF EXISTS trg_bundle_has_reported ON bundles;
CREATE TRIGGER trg_bundle_has_reported BEFORE UPDATE OF has_reported ON public.bundles FOR EACH ROW EXECUTE FUNCTION prevent_has_reported_reset();

-- bundles
DROP TRIGGER IF EXISTS trg_bundles_guard_delete ON bundles;
CREATE TRIGGER trg_bundles_guard_delete BEFORE DELETE ON public.bundles FOR EACH ROW EXECUTE FUNCTION guard_bundle_mutation();

-- bundles
DROP TRIGGER IF EXISTS trg_bundles_guard_insert ON bundles;
CREATE TRIGGER trg_bundles_guard_insert BEFORE INSERT ON public.bundles FOR EACH ROW EXECUTE FUNCTION guard_bundle_mutation();

-- bundles
DROP TRIGGER IF EXISTS trg_bundles_guard_update ON bundles;
CREATE TRIGGER trg_bundles_guard_update BEFORE UPDATE ON public.bundles FOR EACH ROW EXECUTE FUNCTION guard_bundle_mutation();

-- bundles
DROP TRIGGER IF EXISTS trg_prevent_delete_reported_bundle ON bundles;
CREATE TRIGGER trg_prevent_delete_reported_bundle BEFORE DELETE ON public.bundles FOR EACH ROW EXECUTE FUNCTION prevent_delete_reported_source();

-- operation_logs
DROP TRIGGER IF EXISTS trg_operation_logs_immutable ON operation_logs;
CREATE TRIGGER trg_operation_logs_immutable BEFORE DELETE OR UPDATE ON public.operation_logs FOR EACH ROW EXECUTE FUNCTION prevent_settlement_mutation();

-- reports
DROP TRIGGER IF EXISTS trg_prevent_delete_settled_report ON reports;
CREATE TRIGGER trg_prevent_delete_settled_report BEFORE DELETE ON public.reports FOR EACH ROW EXECUTE FUNCTION prevent_delete_settled_report();

-- reports
DROP TRIGGER IF EXISTS trg_reports_mark_sources ON reports;
CREATE TRIGGER trg_reports_mark_sources AFTER INSERT ON public.reports FOR EACH ROW EXECUTE FUNCTION mark_reported_sources();

-- reports
DROP TRIGGER IF EXISTS trg_reports_validate_insert ON reports;
CREATE TRIGGER trg_reports_validate_insert BEFORE INSERT ON public.reports FOR EACH ROW EXECUTE FUNCTION validate_report_insert_and_lock_style();

-- settlement_process_items
DROP TRIGGER IF EXISTS trg_settlement_process_items_no_update ON settlement_process_items;
CREATE TRIGGER trg_settlement_process_items_no_update BEFORE UPDATE ON public.settlement_process_items FOR EACH ROW EXECUTE FUNCTION prevent_settlement_item_update();

-- settlement_report_items
DROP TRIGGER IF EXISTS trg_settlement_report_items_no_update ON settlement_report_items;
CREATE TRIGGER trg_settlement_report_items_no_update BEFORE UPDATE ON public.settlement_report_items FOR EACH ROW EXECUTE FUNCTION prevent_settlement_item_update();

-- settlements
DROP TRIGGER IF EXISTS trg_settlements_guard_delete ON settlements;
CREATE TRIGGER trg_settlements_guard_delete BEFORE DELETE ON public.settlements FOR EACH ROW EXECUTE FUNCTION prevent_settlement_delete();

-- settlements
DROP TRIGGER IF EXISTS trg_settlements_guard_update ON settlements;
CREATE TRIGGER trg_settlements_guard_update BEFORE UPDATE ON public.settlements FOR EACH ROW EXECUTE FUNCTION guard_settlement_update();

-- style_processes
DROP TRIGGER IF EXISTS trg_prevent_delete_reported_process ON style_processes;
CREATE TRIGGER trg_prevent_delete_reported_process BEFORE DELETE ON public.style_processes FOR EACH ROW EXECUTE FUNCTION prevent_delete_reported_source();

-- style_processes
DROP TRIGGER IF EXISTS trg_style_process_has_reported ON style_processes;
CREATE TRIGGER trg_style_process_has_reported BEFORE UPDATE OF has_reported ON public.style_processes FOR EACH ROW EXECUTE FUNCTION prevent_has_reported_reset();

-- style_processes
DROP TRIGGER IF EXISTS trg_style_processes_guard_delete ON style_processes;
CREATE TRIGGER trg_style_processes_guard_delete BEFORE DELETE ON public.style_processes FOR EACH ROW EXECUTE FUNCTION guard_style_process_mutation();

-- style_processes
DROP TRIGGER IF EXISTS trg_style_processes_guard_insert ON style_processes;
CREATE TRIGGER trg_style_processes_guard_insert BEFORE INSERT ON public.style_processes FOR EACH ROW EXECUTE FUNCTION guard_style_process_mutation();

-- style_processes
DROP TRIGGER IF EXISTS trg_style_processes_guard_update ON style_processes;
CREATE TRIGGER trg_style_processes_guard_update BEFORE UPDATE ON public.style_processes FOR EACH ROW EXECUTE FUNCTION guard_style_process_mutation();

-- styles
DROP TRIGGER IF EXISTS trg_styles_delete_guard ON styles;
CREATE TRIGGER trg_styles_delete_guard BEFORE DELETE ON public.styles FOR EACH ROW EXECUTE FUNCTION prevent_delete_nonproduction_style();

-- styles
DROP TRIGGER IF EXISTS trg_styles_status_transition ON styles;
CREATE TRIGGER trg_styles_status_transition BEFORE UPDATE OF status ON public.styles FOR EACH ROW EXECUTE FUNCTION enforce_style_status_transition();

-- =============================================================================
-- 六、注释
-- =============================================================================

COMMENT ON TABLE style_other_costs IS '款式其他成本，经营参考，不参与工资';

COMMENT ON COLUMN styles.customer_name IS '客户/下单公司名称（自由文本，非系统租户）';
COMMENT ON COLUMN styles.order_quantity IS '订单件数，空=未填写';
COMMENT ON COLUMN styles.whole_garment_price IS '整件报价（3位小数），仅经营参考，不参与工资';
COMMENT ON COLUMN styles.expected_delivery_date IS '预计交付日期，空=未填写';

-- =============================================================================
-- 七、迁移台账（后续增量脚本据此判断是否已执行）
-- =============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
    name        VARCHAR(200) PRIMARY KEY,
    applied_at  TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);

INSERT INTO schema_migrations (name) VALUES ('0001_settlement_recalculation.sql') ON CONFLICT (name) DO NOTHING;
INSERT INTO schema_migrations (name) VALUES ('0002_process_groups_and_nullable_price.sql') ON CONFLICT (name) DO NOTHING;
INSERT INTO schema_migrations (name) VALUES ('0003_bundle_number_counters.sql') ON CONFLICT (name) DO NOTHING;
INSERT INTO schema_migrations (name) VALUES ('0004_style_basic_info_and_other_costs.sql') ON CONFLICT (name) DO NOTHING;

COMMIT;

-- =============================================================================
-- 八、建库后自检（可在 psql 中直接执行，期望值与注释一致）
-- =============================================================================
-- SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public';   -- 期望 26（24 业务表 + 2 台账表）
-- SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal;                           -- 期望 20
-- SELECT column_name, is_nullable FROM information_schema.columns
--  WHERE table_name = 'style_processes' AND column_name = 'unit_price';              -- 期望 YES
-- SELECT numeric_scale FROM information_schema.columns
--  WHERE table_name = 'settlements' AND column_name = 'total_amount';                -- 期望 3
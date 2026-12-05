import { request } from './client';

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface LoginResult {
  accessToken: string;
  tokenType: 'Bearer';
  role: 'admin' | 'employee' | 'pending';
  user: { id: string; name: string | null; companyId: string | null; companyName?: string | null };
}

export interface CompanyInfo {
  id: string;
  companyNo: string;
  name: string;
  status: string;
  createdAt: string;
  webPasswordConfigured: boolean;
  isFounder: boolean;
  adminName: string;
}

export interface Workshop {
  id: string;
  name: string;
  status: 'active' | 'disabled';
  employeeCount: number;
  styleCount: number;
  createdAt: string;
}

export interface EmployeeRow {
  id: string;
  employeeNo: string;
  name: string;
  status: 'active' | 'disabled';
  remark: string | null;
  isBound: boolean;
  wechat: string | null;
  boundAt: string | null;
  workshops: Array<{ id: string; name: string }>;
  reportCount: number;
  createdAt: string;
}

/** 款式其他成本（`style_other_costs`，仅经营参考，不参与工资） */
export interface StyleOtherCost {
  id: string;
  name: string;
  /** 三位小数字符串，如 "1200.000" */
  amount: string;
  sortOrder: number;
}

/** 款式经营信息四字段（迁移 0004；未迁移时全部为 null） */
export interface StyleBasicInfo {
  customerName: string | null;
  orderQuantity: number | null;
  wholeGarmentPrice: string | null;
  /** 固定 YYYY-MM-DD 字符串（后端 to_char 输出，避免时区偏移） */
  expectedDeliveryDate: string | null;
}

/** 款式新能力开关（`GET /styles/features`） */
export interface StyleFeatureFlags {
  basicInfoEnabled: boolean;
  otherCostsEnabled: boolean;
}

/** 创建/更新款式请求体（经营信息四字段全部可空，空值不提交） */
export interface StyleBasicInfoPayload {
  customerName?: string | null;
  orderQuantity?: number | null;
  wholeGarmentPrice?: string | null;
  expectedDeliveryDate?: string | null;
}

export interface UpdateStylePayload extends StyleBasicInfoPayload {
  name?: string;
  remark?: string;
  productionScope?: 'all' | 'workshops';
  workshopIds?: string[];
}

export interface CreateStylePayload extends StyleBasicInfoPayload {
  name: string;
  remark?: string;
  productionScope?: 'all' | 'workshops';
  workshopIds?: string[];
  templateId?: string;
  processes?: Array<{ name: string; unitPrice?: string; sortOrder?: number }>;
}

export interface StyleRow extends StyleBasicInfo {
  id: string;
  styleNo: string;
  name: string;
  status: 'production' | 'completed' | 'settled' | 'archived';
  productionScope: 'all' | 'workshops';
  createdAt: string;
  completedAt: string | null;
  settledAt: string | null;
  bundleCount: number;
  processCount: number;
  workshopCount: number;
  settlementCount: number;
  pendingReportCount: number;
  hasZeroPrice: boolean;
  hasUnpriced: boolean;
  unpricedCount: number;
  /** 列表接口只返回四个经营字段 + basicInfoEnabled，成本明细仅在详情接口返回 */
  otherCosts?: StyleOtherCost[];
  otherCostTotal?: string;
  quoteDiff?: string | null;
  referenceMargin?: string | null;
  basicInfoEnabled: boolean;
  otherCostsEnabled?: boolean;
}

export interface StyleDetail extends StyleBasicInfo {
  id: string;
  styleNo: string;
  name: string;
  status: 'production' | 'completed' | 'settled' | 'archived';
  productionScope: 'all' | 'workshops';
  remark: string | null;
  createdAt: string;
  completedAt: string | null;
  settledAt: string | null;
  archivedAt: string | null;
  createdBy: string | null;
  processes: Array<{
    id: string;
    name: string;
    groupName: string | null;
    unitPrice: string | null;
    priceStatus: 'priced' | 'zero' | 'unpriced';
    sortOrder: number;
    hasReported: boolean;
  }>;
  workshops: Array<{ id: string; name: string }>;
  /** 其他成本明细（未迁移 0004 时为空数组） */
  otherCosts: StyleOtherCost[];
  /** 成本合计（整单），三位小数字符串；未迁移时为 "0.000" */
  otherCostTotal: string;
  /** 单件分摊的其他成本 = 成本合计 ÷ 订单件数；件数缺失时 null */
  otherCostPerPiece: string | null;
  /** 差额 = 报价 − 工序总价（单件口径）；报价为空时 null */
  quoteDiff: string | null;
  /** 单件毛利参考 = 报价 − 工序总价 − 单件其他成本；报价/件数缺失时 null */
  referenceMargin: string | null;
  /** 整单毛利参考 = 单件毛利 × 订单件数；报价/件数缺失时 null */
  referenceMarginTotal: string | null;
  basicInfoEnabled: boolean;
  otherCostsEnabled: boolean;
  stats: {
    bundleCount: number;
    bundleQuantity: number;
    settlementCount: number;
    employeeCount: number;
    reports: Record<string, number>;
    unpricedProcessCount: number;
    unpricedProcessNames: string[];
    processTotalPrice: string;
  };
}

/** 其他成本列表响应（`GET /styles/:id/other-costs`） */
export interface StyleOtherCostList {
  items: StyleOtherCost[];
  total: string;
  enabled: boolean;
}

export interface BundleRow {
  id: string;
  bundleNo: number;
  size: string | null;
  quantity: number;
  remark: string | null;
  hasReported: boolean;
  reportCount: number;
  createdAt: string;
}

export interface ReportRow {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  source: 'employee' | 'admin_proxy';
  reportedAt: string;
  reviewedAt: string | null;
  rejectReason: string | null;
  operatorRemark: string | null;
  style: { id: string; styleNo: string; name: string; status: string };
  process: { id: string; name: string; unitPrice: string | null };
  bundle: { id: string; bundleNo: number; size: string | null; quantity: number };
  employee: { id: string; name: string; employeeNo: string };
  operator: { id: string; name: string } | null;
  reviewer: { id: string; name: string } | null;
}

export interface DisputeRow {
  id: string;
  status: 'pending' | 'resolved' | 'terminated';
  result: string | null;
  resultText: string | null;
  reason: string | null;
  rejectReason: string | null;
  terminationReason: string | null;
  createdAt: string;
  handledAt: string | null;
  handler: { id: string; name: string } | null;
  challenger: { id: string; name: string; employeeNo: string };
  originalEmployee: { id: string; name: string; employeeNo: string };
  report: {
    id: string;
    status: string;
    style: { name: string; styleNo: string };
    process: { name: string };
    bundle: { bundleNo: number; quantity: number };
  } | null;
}

export interface PayrollSummary {
  employeeId: string;
  employeeNo: string;
  name: string;
  quantity: number;
  amount: string;
  calculatedAmount?: string;
  settled: boolean;
  settlementId: string | null;
  settledAmount: string | null;
  settledAt: string | null;
  difference: string | null;
}

export interface PayrollDetail {
  style: { id: string; styleNo: string; name: string; status: string };
  employee: { id: string; name: string; employeeNo: string };
  processes: Array<{
    styleProcessId: string;
    processName: string;
    groupName: string | null;
    quantity: number;
    unitPrice: string;
    amount: string;
  }>;
  reports: Array<{
    reportId: string;
    processName: string;
    bundleNo: number;
    size: string | null;
    quantity: number;
    unitPrice: string;
    amount: string;
    reportedAt: string;
    source: string;
  }>;
  totalQuantity: number;
  totalAmount: string;
  settlement: {
    id: string;
    totalAmount: string;
    paymentMethod: string;
    settledAt: string;
    remark: string | null;
    operator: string | null;
    difference: string;
  } | null;
}

export interface SettlementRow {
  id: string;
  totalAmount: string;
  paymentMethod: string;
  settledAt: string;
  remark: string | null;
  employee: { id: string; name: string; employeeNo: string };
  style: { id: string; name: string; styleNo: string; status: string };
  operator: string | null;
  reportCount: number;
}

export interface SettlementDetail {
  id: string;
  totalAmount: string;
  paymentMethod: string;
  settledAt: string;
  remark: string | null;
  createdAt: string;
  employee: { id: string; name: string; employeeNo: string; status: string };
  style: { id: string; name: string; styleNo: string; status: string };
  operator: string | null;
  processItems: Array<{
    id: string;
    processName: string;
    groupName: string | null;
    quantity: number;
    unitPrice: string;
    amount: string;
  }>;
  reportItems: Array<{
    id: string;
    reportId: string;
    processName: string;
    bundleNo: number;
    size: string | null;
    quantity: number;
    unitPrice: string;
    amount: string;
  }>;
  currentAmount: string;
  difference: string;
  adjustments: Array<{
    id: string;
    actionType: string;
    summary: string;
    detail: unknown;
    createdAt: string;
  }>;
}

export interface DashboardData {
  company: { id: string; name: string; isFounder: boolean; adminName: string };
  employees: { active: number; disabled: number; total: number };
  workshops: number;
  styles: { production: number; completed: number; settled: number; archived: number; total: number };
  bundles: { count: number; quantity: number };
  reports: { pending: number; approved: number; rejected: number; todayApproved: number; weekApproved: number };
  disputes: { pending: number };
  settlements: { pendingAmount: string; pendingPairs: number };
  recentLogs: Array<{ id: string; action_type: string; summary: string; created_at: string; operator_type: string }>;
}

export const api = {
  login: (company: string, password: string, adminName?: string) =>
    request<LoginResult>('/auth/web/login', { method: 'POST', body: { company, password, adminName } }),
  me: () => request<Record<string, unknown>>('/auth/me'),
  setWebPassword: (password: string) =>
    request<{ message: string }>('/auth/web/password', { method: 'POST', body: { password } }),

  company: () => request<CompanyInfo>('/companies/current'),
  renameCompany: (name: string) =>
    request<{ message: string }>('/companies/current', { method: 'PUT', body: { name } }),
  disableCompany: () =>
    request<{ message: string }>('/companies/current/disable', { method: 'POST' }),
  dashboard: () => request<DashboardData>('/dashboard/admin'),

  workshops: (includeDisabled = false) =>
    request<Workshop[]>('/workshops', { query: { includeDisabled: includeDisabled ? 1 : 0 } }),
  createWorkshop: (name: string) => request<Workshop>('/workshops', { method: 'POST', body: { name } }),
  updateWorkshop: (id: string, body: { name?: string; status?: string }) =>
    request<{ message: string }>(`/workshops/${id}`, { method: 'PUT', body }),
  deleteWorkshop: (id: string) =>
    request<{ message: string }>(`/workshops/${id}`, { method: 'DELETE' }),

  employees: (query: Record<string, string | number | undefined>) =>
    request<PageResult<EmployeeRow>>('/employees', { query }),
  employee: (id: string) => request<Record<string, unknown>>(`/employees/${id}`),
  createEmployee: (body: { name: string; remark?: string; workshopIds?: string[] }) =>
    request<{ id: string; employeeNo: string; name: string }>('/employees', { method: 'POST', body }),
  updateEmployee: (id: string, body: { name?: string; remark?: string }) =>
    request<{ message: string }>(`/employees/${id}`, { method: 'PUT', body }),
  setEmployeeStatus: (id: string, action: 'disable' | 'enable') =>
    request<{ message: string }>(`/employees/${id}/${action}`, { method: 'POST' }),
  setEmployeeWorkshops: (id: string, workshopIds: string[]) =>
    request<{ message: string }>(`/employees/${id}/workshops`, { method: 'PUT', body: { workshopIds } }),
  createRebindToken: (id: string, expiresInMinutes = 30) =>
    request<{ token: string; expiresAt: string }>(`/employees/${id}/rebind-token`, {
      method: 'POST',
      body: { expiresInMinutes },
    }),

  invitations: () =>
    request<Array<{ id: string; code: string; status: string; expiresAt: string | null; createdAt: string; isExpired: boolean }>>(
      '/invitations/company',
    ),
  createInvitation: (expiresInDays?: number) =>
    request<{ id: string; code: string; expiresAt: string | null; created: boolean }>('/invitations/company', {
      method: 'POST',
      body: { expiresInDays },
    }),
  updateInvitation: (id: string, status: 'active' | 'disabled') =>
    request<{ message: string }>(`/invitations/company/${id}`, { method: 'PUT', body: { status } }),

  admins: () =>
    request<Array<{ id: string; name: string; status: string; is_founder: boolean; joined_at: string }>>('/admins'),
  adminInvitations: () =>
    request<Array<{ id: string; status: string; expiresAt: string | null; createdAt: string; createdBy: string | null; usedCount: number }>>(
      '/admin-invitations',
    ),
  createAdminInvitation: (expiresInDays?: number) =>
    request<{ invitationId: string; invitationToken: string; expiresAt: string | null }>('/admin-invitations', {
      method: 'POST',
      body: { expiresInDays },
    }),
  updateAdminInvitation: (id: string, status: 'active' | 'disabled') =>
    request<{ message: string }>(`/admin-invitations/${id}`, { method: 'PUT', body: { status } }),
  deactivateAdmin: (id: string) => request<{ message: string }>(`/admins/${id}/deactivate`, { method: 'POST' }),

  styles: (query: Record<string, string | number | undefined>) =>
    request<PageResult<StyleRow>>('/styles', { query }),
  style: (id: string) => request<StyleDetail>(`/styles/${id}`),
  /** 款式新能力开关：迁移 0004 是否已执行（前端据此提示「需先执行迁移 0004」） */
  styleFeatures: () => request<StyleFeatureFlags>('/styles/features'),
  createStyle: (body: CreateStylePayload) =>
    request<{ id: string; styleNo: string }>('/styles', { method: 'POST', body }),
  updateStyle: (id: string, body: UpdateStylePayload) =>
    request<{ message: string }>(`/styles/${id}`, { method: 'PUT', body }),
  completeStyle: (id: string) => request<{ message: string }>(`/styles/${id}/complete`, { method: 'POST' }),
  archiveStyle: (id: string) => request<{ message: string }>(`/styles/${id}/archive`, { method: 'POST' }),

  /** 其他成本（经营参考，不参与工资/结算/审核） */
  otherCosts: (styleId: string) => request<StyleOtherCostList>(`/styles/${styleId}/other-costs`),
  createOtherCost: (styleId: string, body: { name: string; amount: string; sortOrder?: number }) =>
    request<{ message: string; item: StyleOtherCost }>(`/styles/${styleId}/other-costs`, {
      method: 'POST',
      body,
    }),
  updateOtherCost: (
    styleId: string,
    costId: string,
    body: { name?: string; amount?: string; sortOrder?: number },
  ) =>
    request<{ message: string; item: StyleOtherCost }>(`/styles/${styleId}/other-costs/${costId}`, {
      method: 'PUT',
      body,
    }),
  deleteOtherCost: (styleId: string, costId: string) =>
    request<{ message: string; deletedId: string }>(`/styles/${styleId}/other-costs/${costId}`, {
      method: 'DELETE',
    }),

  processes: (styleId: string) =>
    request<{ style: { id: string; name: string }; items: Array<{ id: string; name: string; groupName: string | null; unitPrice: string; sortOrder: number; hasReported: boolean; isZeroPrice: boolean }> }>(
      `/styles/${styleId}/processes`,
    ),
  createProcess: (styleId: string, body: unknown) =>
    request<{ id: string; warning?: string }>(`/styles/${styleId}/processes`, { method: 'POST', body }),
  updateProcess: (id: string, body: unknown) =>
    request<{ message: string }>(`/processes/${id}`, { method: 'PUT', body }),
  changePrice: (id: string, unitPrice: string, reason?: string) =>
    request<{ warning?: string; message: string; affectedSettlements: number; affectedEmployees: string[] }>(
      `/processes/${id}/change-price`,
      { method: 'POST', body: { unitPrice, reason } },
    ),
  deleteProcess: (id: string) => request<{ message: string }>(`/processes/${id}`, { method: 'DELETE' }),
  processGroups: () =>
    request<Array<{ id: string; name: string; sortOrder: number; usageCount: number }>>('/process-groups'),
  createProcessGroup: (name: string) =>
    request<{ id: string }>('/process-groups', { method: 'POST', body: { name } }),
  updateProcessGroup: (id: string, body: { name?: string; sortOrder?: number }) =>
    request<{ message: string }>(`/process-groups/${id}`, { method: 'PUT', body }),
  deleteProcessGroup: (id: string) =>
    request<{ message: string }>(`/process-groups/${id}`, { method: 'DELETE' }),
  assignProcessGroup: (processId: string, groupId: string | null) =>
    request<{ message: string }>(`/processes/${processId}/group`, {
      method: 'PUT',
      body: { groupId },
    }),
  processPreview: (styleId: string, text: string) =>
    request<{
      items: Array<{
        lineNo: number;
        name: string;
        unitPrice: string | null;
        priceStatus: string;
        exists: boolean;
      }>;
      errors: Array<{ lineNo: number; message: string }>;
      total: number;
      unpricedCount: number;
      canSave: boolean;
    }>(`/styles/${styleId}/processes/batch/preview`, { method: 'POST', body: { text } }),
  processBatchSave: (styleId: string, items: Array<{ name: string; unitPrice?: string | null }>) =>
    request<{ count: number; unpricedCount: number; message: string }>(
      `/styles/${styleId}/processes/batch`,
      { method: 'POST', body: { items } },
    ),
  reorderProcesses: (styleId: string, items: Array<{ id: string; sortOrder: number }>) =>
    request<{ message: string }>(`/styles/${styleId}/processes/reorder`, {
      method: 'PUT',
      body: { items },
    }),
  applyProcessTemplate: (styleId: string, templateId: string) =>
    request<{ added: number; skipped: number; message: string }>(
      `/styles/${styleId}/processes/apply-template`,
      { method: 'POST', body: { templateId } },
    ),

  templates: () =>
    request<Array<{ id: string; name: string; remark: string | null; items: Array<{ id: string; name: string; groupName: string | null; sortOrder: number }> }>>(
      '/process-templates',
    ),
  createTemplate: (body: unknown) => request<{ id: string }>('/process-templates', { method: 'POST', body }),
  updateTemplate: (id: string, body: unknown) =>
    request<{ message: string }>(`/process-templates/${id}`, { method: 'PUT', body }),
  deleteTemplate: (id: string) => request<{ message: string }>(`/process-templates/${id}`, { method: 'DELETE' }),

  bundles: (styleId: string, query: Record<string, string | number | undefined>) =>
    request<PageResult<BundleRow> & { style: { id: string; name: string; status: string } }>(
      `/styles/${styleId}/bundles`,
      { query },
    ),
  createBundle: (styleId: string, body: { size?: string; quantity: number; remark?: string }) =>
    request<{ id: string; bundleNo: number }>(`/styles/${styleId}/bundles`, { method: 'POST', body }),
  createBundlesBatch: (styleId: string, items: Array<{ size?: string; quantity: number; remark?: string }>) =>
    request<{ count: number; bundleNos: number[] }>(`/styles/${styleId}/bundles/batch`, {
      method: 'POST',
      body: { items },
    }),
  updateBundle: (id: string, body: { size?: string; quantity?: number; remark?: string }) =>
    request<{ message: string }>(`/bundles/${id}`, { method: 'PUT', body }),
  deleteBundle: (id: string) => request<{ message: string }>(`/bundles/${id}`, { method: 'DELETE' }),
  previewBundles: (styleId: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<{
      rows: Array<{ lineNo: number; bundleNo: number | null; size: string | null; quantity: number | null; remark: string | null; errors: string[]; valid: boolean }>;
      total: number;
      validCount: number;
      invalidCount: number;
      canImport: boolean;
    }>(`/styles/${styleId}/bundles/import/preview`, { method: 'POST', formData });
  },
  confirmBundles: (styleId: string, rows: unknown[]) =>
    request<{ imported: number; bundleNos: number[] }>(`/styles/${styleId}/bundles/import`, {
      method: 'POST',
      body: { rows },
    }),
  bundleTemplate: (styleId: string) => `/styles/${styleId}/bundles/template`,
  bundleAvailability: (styleId: string, styleProcessId: string) =>
    request<{
      style: { id: string; name: string; status: string };
      process: { id: string; name: string; unitPrice: string | null; priced: boolean };
      items: Array<{
        id: string;
        bundleNo: number;
        size: string | null;
        quantity: number;
        reported: boolean;
        reportedByName: string | null;
      }>;
    }>(`/styles/${styleId}/bundles/availability?styleProcessId=${styleProcessId}`),
  previewBundlesText: (styleId: string, text: string) =>
    request<{
      items: Array<{
        lineNo: number;
        size: string | null;
        quantity: number;
        proposedBundleNo: number;
      }>;
      errors: Array<{ lineNo: number; message: string }>;
      totalBundles: number;
      totalPieces: number;
      canSave: boolean;
      notice: string;
    }>(`/styles/${styleId}/bundles/text-preview`, { method: 'POST', body: { text } }),
  bundleStatus: (styleId: string) =>
    request<{
      style: { id: string; name: string; status: string };
      processes: Array<{ id: string; name: string; unitPrice: string | null; priced: boolean }>;
      bundles: Array<{
        id: string;
        bundleNo: number;
        size: string | null;
        quantity: number;
        remark: string | null;
        hasReported: boolean;
        reports: Array<{
          styleProcessId: string;
          processName: string;
          status: string | null;
          employeeName: string | null;
          reportId: string | null;
        }>;
      }>;
    }>(`/styles/${styleId}/bundles/status`),
  proxyBatch: (body: {
    employeeId: string;
    remark?: string;
    items: Array<{ styleId: string; styleProcessId: string; bundleId: string }>;
  }) =>
    request<{ successCount: number; failedCount: number; failures: Array<{ id: string; code: string; message: string }> }>(
      '/reports/proxy/batch',
      { method: 'POST', body },
    ),
  batchCreateSettlements: (body: {
    styleId: string;
    employeeIds: string[];
    paymentMethod: string;
    remark?: string;
  }) =>
    request<{ count: number; items: Array<{ employeeId: string; totalAmount: string }>; styleSettled: boolean; message: string }>(
      '/settlements/batch',
      { method: 'POST', body },
    ),

  reports: (query: Record<string, string | number | undefined>) =>
    request<PageResult<ReportRow> & { summary: Record<string, number> }>('/reports', { query }),
  pendingReports: (query: Record<string, string | number | undefined>) =>
    request<PageResult<ReportRow> & { summary: Record<string, number> }>('/reports/pending', { query }),
  approveReport: (id: string) => request<{ message: string }>(`/reports/${id}/approve`, { method: 'POST' }),
  rejectReport: (id: string, reason: string) =>
    request<{ message: string }>(`/reports/${id}/reject`, { method: 'POST', body: { reason } }),
  batchReview: (ids: string[], action: 'approve' | 'reject', reason?: string) =>
    request<{ successCount: number; failedCount: number; failures: Array<{ id: string; code: string; message: string }> }>(
      '/reports/batch-review',
      { method: 'POST', body: { ids, action, reason } },
    ),
  proxyReport: (body: { employeeId: string; styleId: string; styleProcessId: string; bundleId: string; remark?: string }) =>
    request<{ id: string }>('/reports/proxy', { method: 'POST', body }),
  deleteReport: (id: string) => request<{ message: string }>(`/reports/${id}`, { method: 'DELETE' }),
  report: (id: string) => request<Record<string, unknown>>(`/reports/${id}`),

  disputes: (query: Record<string, string | number | undefined>) =>
    request<PageResult<DisputeRow> & { pendingCount: number }>('/report-disputes', { query }),
  resolveDispute: (id: string, result: string, reason?: string) =>
    request<{ message: string }>(`/report-disputes/${id}/resolve`, { method: 'POST', body: { result, reason } }),

  payrollByStyle: (styleId: string, keyword?: string) =>
    request<PayrollSummary[]>(`/payroll/styles/${styleId}/employees`, { query: { keyword } }),
  payrollEmployee: (employeeId: string, query: Record<string, string | number | undefined>) =>
    request<PageResult<{ styleId: string; styleNo: string; styleName: string; styleStatus: string; quantity: number; amount: string; settled: boolean; settlementId: string | null; settledAmount: string | null; settledAt: string | null }>>(
      `/payroll/employees/${employeeId}`,
      { query },
    ),
  payrollDetail: (employeeId: string, styleId: string) =>
    request<PayrollDetail>(`/payroll/employees/${employeeId}/styles/${styleId}`),

  settlements: (query: Record<string, string | number | undefined>) =>
    request<PageResult<SettlementRow> & { summary: { totalAmount: string } }>('/settlements', { query }),
  settlement: (id: string) => request<SettlementDetail>(`/settlements/${id}`),
  pendingSettlements: (styleId: string) =>
    request<{ style: { id: string; name: string; status: string }; items: PayrollSummary[]; settledCount: number; totalCount: number }>(
      '/settlements/pending',
      { query: { styleId } },
    ),
  createSettlement: (body: { employeeId: string; styleId: string; paymentMethod: string; remark?: string }) =>
    request<{ id: string; totalAmount: string; styleSettled: boolean }>('/settlements', { method: 'POST', body }),

  logs: (query: Record<string, string | number | undefined>) =>
    request<PageResult<{ id: string; operator_type: string; operator_id: string | null; action_type: string; target_type: string; target_id: string | null; summary: string; created_at: string }>>(
      '/operation-logs',
      { query },
    ),
  logDetail: (id: string) => request<Record<string, unknown>>(`/operation-logs/${id}`),
};

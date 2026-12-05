import type {
  BundleOption,
  DisputeRow,
  LoginResult,
  MyReport,
  PageResult,
  ProcessOption,
  Profile,
  ReportableStyle,
  WageDetail,
  WageRow,
} from '../types';
import { request } from '../utils/request';

export const api = {
  // ---------- 认证 ----------
  wechatLogin: (code: string) =>
    request<LoginResult>('/auth/wechat/login', { method: 'POST', data: { code } }),
  wechatStatus: () => request<{ configured: boolean }>('/auth/wechat/status'),
  devLogin: (openid: string) =>
    request<LoginResult>('/auth/dev/login', { method: 'POST', data: { openid } }),
  /** 本地调试：可模拟登录的身份列表（管理员 + 员工） */
  devIdentities: () =>
    request<Array<{
      role: 'admin' | 'employee';
      id: string;
      name: string;
      code: string | null;
      companyName: string;
      openid: string | null;
      bound: boolean;
    }>>('/auth/dev/identities'),
  /** 本地调试：以指定身份直接登录，不校验微信绑定 */
  devLoginAs: (role: 'admin' | 'employee', id: string) =>
    request<LoginResult>('/auth/dev/login-as', { method: 'POST', data: { role, id } }),
  selectIdentity: (selectionToken: string, role: 'admin' | 'employee', id: string) =>
    request<LoginResult>('/auth/select-identity', {
      method: 'POST',
      data: { selectionToken, role, id },
    }),
  refresh: () => request<LoginResult>('/auth/refresh', { method: 'POST' }),
  me: () =>
    request<{
      id: string;
      name: string;
      role: 'admin' | 'employee' | 'pending';
      companyId?: string;
      companyName?: string;
      employeeNo?: string;
      isFounder?: boolean;
      openid?: string;
      needsJoin?: boolean;
      identities?: Array<{
        role: 'admin' | 'employee';
        id: string;
        companyId: string;
        companyName: string;
        name: string;
        description: string;
      }>;
    }>('/auth/me'),

  // ---------- 加入 / 创建公司 ----------
  previewInvite: (inviteCode: string) =>
    request<{ companyName: string }>('/employees/join/preview', {
      method: 'POST',
      data: { inviteCode },
    }),
  joinCompany: (body: { inviteCode: string; name: string; workshopIds?: string[] }) =>
    request<{ id: string; employeeNo: string; companyName: string }>('/employees/join', {
      method: 'POST',
      data: body,
    }),
  createCompany: (body: { companyName: string; adminName: string; webPassword?: string }) =>
    request<{ companyId: string; companyNo: string; companyName: string; inviteCode: string }>(
      '/companies',
      { method: 'POST', data: body },
    ),
  setWebPassword: (password: string) =>
    request<{ message: string }>('/auth/web/password', { method: 'POST', data: { password } }),
  acceptAdminInvitation: (body: { token: string; name: string }) =>
    request<{ companyName: string }>('/admin-invitations/accept', { method: 'POST', data: body }),
  rebindWechat: (token: string) =>
    request<{ employee: { name: string; employeeNo: string }; message: string }>('/employees/rebind', {
      method: 'POST',
      data: { token },
    }),

  // ---------- 员工端 ----------
  myDashboard: () =>
    request<{
      employee: { id: string; name: string; employeeNo: string; companyName: string };
      pendingReports: number;
      month: { quantity: number; amount: string };
      unsettled: { amount: string; styles: number };
      settledCount: number;
      pendingDisputes: number;
    }>('/dashboard/my'),
  myProfile: () =>
    request<{
      id: string;
      name: string;
      employeeNo: string;
      companyName: string;
      workshops: Array<{ id: string; name: string }>;
      /** 当前员工是否已绑定微信（只给布尔值，不下发 openid） */
      wechatBound: boolean;
    }>('/employees/me'),
  reportableStyles: () => request<ReportableStyle[]>('/styles/reportable'),
  reportOptions: (styleId: string, styleProcessId?: string) =>
    request<{
      style: { id: string; name: string; styleNo: string };
      /** 该员工近 30 天在该款式报工次数 Top5 工序（后端未返回时为空） */
      recentProcessIds?: string[];
      processes?: ProcessOption[];
      process?: { id: string; name: string; unitPrice: string };
      bundles: BundleOption[];
    }>(
      `/styles/${styleId}/report-options${styleProcessId ? `?styleProcessId=${styleProcessId}` : ''}`,
    ),
  createReports: (items: Array<{ styleId: string; styleProcessId: string; bundleId: string }>) =>
    request<{
      successCount: number;
      failedCount: number;
      failures: Array<{ index: number; code: string; message: string }>;
    }>('/reports/batch', { method: 'POST', data: { items }, loading: true }),
  myReports: (query: { page: number; pageSize: number; status?: string; styleId?: string }) => {
    const params = Object.entries(query)
      .filter(([, value]) => value !== undefined && value !== '')
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
      .join('&');
    return request<PageResult<MyReport>>(`/reports/my?${params}`);
  },
  deleteReport: (id: string) => request<{ message: string }>(`/reports/${id}`, { method: 'DELETE' }),
  createDispute: (body: { reportId: string; reason?: string }) =>
    request<{ id: string; message: string }>('/report-disputes', { method: 'POST', data: body }),
  myDisputes: (query: { page: number; pageSize: number; status?: string }) => {
    const params = Object.entries(query)
      .filter(([, value]) => value !== undefined && value !== '')
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
      .join('&');
    return request<PageResult<DisputeRow>>(`/report-disputes/my?${params}`);
  },
  myWages: (query: { page: number; pageSize: number; settled?: string }) => {
    const params = Object.entries(query)
      .filter(([, value]) => value !== undefined && value !== '')
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
      .join('&');
    return request<PageResult<WageRow>>(`/payroll/my?${params}`);
  },
  myWageDetail: (styleId: string) => request<WageDetail>(`/payroll/my/styles/${styleId}`),

  // ---------- 管理员端 ----------
  adminDashboard: () =>
    request<{
      company: { id: string; name: string; isFounder: boolean; adminName: string };
      employees: { active: number; disabled: number; total: number };
      styles: { production: number; completed: number; settled: number; total: number };
      reports: { pending: number; approved: number; todayApproved: number };
      disputes: { pending: number };
      settlements: { pendingAmount: string; pendingPairs: number };
      recentLogs: Array<{ id: string; summary: string; created_at: string }>;
    }>('/dashboard/admin'),
  pendingReports: (query: { page: number; pageSize: number }) =>
    request<PageResult<{
      id: string;
      status: string;
      source: string;
      reportedAt: string;
      style: { name: string; styleNo: string };
      process: { name: string; unitPrice: string };
      bundle: { bundleNo: number; quantity: number; size: string | null };
      employee: { name: string; employeeNo: string };
    }>>(`/reports/pending?page=${query.page}&pageSize=${query.pageSize}`),
  batchReview: (ids: string[], action: 'approve' | 'reject', reason?: string) =>
    request<{ successCount: number; failedCount: number; failures: Array<{ id: string; message: string }> }>(
      '/reports/batch-review',
      { method: 'POST', data: { ids, action, reason }, loading: true },
    ),
  adminDisputes: (query: { page: number; pageSize: number; status?: string }) => {
    const params = Object.entries(query)
      .filter(([, value]) => value !== undefined && value !== '')
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
      .join('&');
    return request<PageResult<DisputeRow>>(`/report-disputes?${params}`);
  },
  resolveDispute: (id: string, result: string, reason?: string) =>
    request<{ message: string }>(`/report-disputes/${id}/resolve`, {
      method: 'POST',
      data: { result, reason },
      loading: true,
    }),
  adminStyles: (
    query?:
      | 'production'
      | 'completed'
      | 'settled'
      | 'archived'
      | {
          status?: 'production' | 'completed' | 'settled' | 'archived';
          keyword?: string;
          page?: number;
          pageSize?: number;
        },
  ) => {
    const normalized = typeof query === 'string' ? { status: query } : (query ?? {});
    return request<PageResult<import('../types').StyleSummary>>(
      `/styles?page=${normalized.page ?? 1}&pageSize=${normalized.pageSize ?? 100}` +
        (normalized.status ? `&status=${normalized.status}` : '') +
        (normalized.keyword ? `&keyword=${encodeURIComponent(normalized.keyword)}` : ''),
    );
  },
  createStyle: (body: {
    name: string;
    remark?: string;
    productionScope?: 'all' | 'workshops';
    workshopIds?: string[];
    templateId?: string;
    processes?: Array<{
      name: string;
      unitPrice?: string;
      sortOrder?: number;
    }>;
    customerName?: string | null;
    orderQuantity?: number | null;
    wholeGarmentPrice?: string | null;
    expectedDeliveryDate?: string | null;
  }) => request<{ id: string; styleNo: string; message: string }>('/styles', { method: 'POST', data: body, loading: true }),
  styleDetail: (styleId: string) =>
    request<import('../types').StyleDetail>(`/styles/${styleId}`),
  updateStyle: (
    styleId: string,
    body: {
      name?: string;
      remark?: string;
      productionScope?: 'all' | 'workshops';
      workshopIds?: string[];
      /** 缺省=不改；null=清空 */
      customerName?: string | null;
      orderQuantity?: number | null;
      wholeGarmentPrice?: string | null;
      expectedDeliveryDate?: string | null;
    },
  ) => request<{ message: string }>(`/styles/${styleId}`, { method: 'PUT', data: body, loading: true }),
  /** 款式新能力开关（迁移 0004 是否已执行） */
  styleFeatures: () =>
    request<import('../types').StyleFeatures>('/styles/features'),
  otherCosts: (styleId: string) =>
    request<import('../types').StyleOtherCostList>(`/styles/${styleId}/other-costs`),
  styleOtherCost: (styleId: string, costId: string) =>
    request<{ item: import('../types').StyleOtherCost }>(
      `/styles/${styleId}/other-costs/${costId}`,
    ),
  createOtherCost: (styleId: string, body: { name: string; amount: string; sortOrder?: number }) =>
    request<{ message: string; item: import('../types').StyleOtherCost }>(
      `/styles/${styleId}/other-costs`,
      { method: 'POST', data: body, loading: true },
    ),
  updateOtherCost: (
    styleId: string,
    costId: string,
    body: { name?: string; amount?: string; sortOrder?: number },
  ) =>
    request<{ message: string; item: import('../types').StyleOtherCost }>(
      `/styles/${styleId}/other-costs/${costId}`,
      { method: 'PUT', data: body, loading: true },
    ),
  deleteOtherCost: (styleId: string, costId: string) =>
    request<{ message: string; deletedId: string }>(
      `/styles/${styleId}/other-costs/${costId}`,
      { method: 'DELETE', loading: true },
    ),
  completeStyle: (styleId: string) =>
    request<{ message: string }>(`/styles/${styleId}/complete`, { method: 'POST', loading: true }),
  archiveStyle: (styleId: string) =>
    request<{ message: string }>(`/styles/${styleId}/archive`, { method: 'POST', loading: true }),
  createStyleProcess: (
    styleId: string,
    body: { name: string; unitPrice?: string | null; groupName?: string; sortOrder?: number },
  ) =>
    request<{ id: string; message?: string; warning?: string }>(
      `/styles/${styleId}/processes`,
      { method: 'POST', data: body, loading: true },
    ),
  updateStyleProcess: (
    processId: string,
    body: { name?: string; groupName?: string | null; sortOrder?: number },
  ) =>
    request<{ message: string }>(`/processes/${processId}`, { method: 'PUT', data: body, loading: true }),
  deleteStyleProcess: (processId: string) =>
    request<{ message: string }>(`/processes/${processId}`, { method: 'DELETE', loading: true }),
  changeProcessPrice: (processId: string, unitPrice: string, reason?: string) =>
    request<{ message: string; warning?: string; priceStatus: string }>(
      `/processes/${processId}/change-price`,
      { method: 'POST', data: { unitPrice, reason }, loading: true },
    ),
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
    }>(`/styles/${styleId}/processes/batch/preview`, { method: 'POST', data: { text } }),
  processBatchSave: (
    styleId: string,
    items: Array<{ name: string; unitPrice?: string | null }>,
  ) =>
    request<{ count: number; unpricedCount: number; message: string }>(
      `/styles/${styleId}/processes/batch`,
      { method: 'POST', data: { items }, loading: true },
    ),
  reorderProcesses: (styleId: string, items: Array<{ id: string; sortOrder: number }>) =>
    request<{ message: string }>(`/styles/${styleId}/processes/reorder`, {
      method: 'PUT',
      data: { items },
      loading: true,
    }),
  applyProcessTemplate: (styleId: string, templateId: string) =>
    request<{ added: number; skipped: number; message: string }>(
      `/styles/${styleId}/processes/apply-template`,
      { method: 'POST', data: { templateId }, loading: true },
    ),
  assignProcessGroup: (processId: string, groupId: string | null) =>
    request<{ message: string }>(`/processes/${processId}/group`, {
      method: 'PUT',
      data: { groupId },
      loading: true,
    }),
  processGroups: () =>
    request<import('../types').ProcessGroup[]>('/process-groups'),
  createProcessGroup: (name: string) =>
    request<{ id: string }>('/process-groups', { method: 'POST', data: { name } }),
  updateProcessGroup: (id: string, body: { name?: string; sortOrder?: number }) =>
    request<{ message: string }>(`/process-groups/${id}`, { method: 'PUT', data: body }),
  deleteProcessGroup: (id: string) =>
    request<{ message: string }>(`/process-groups/${id}`, { method: 'DELETE', loading: true }),
  templates: () =>
    request<Array<{ id: string; name: string; items: Array<{ name: string; groupName: string | null }> }>>(
      '/process-templates',
    ),
  adminBundles: (
    styleId: string,
    query: { page?: number; pageSize?: number; keyword?: string; reported?: 0 | 1 },
  ) =>
    request<PageResult<BundleOption> & { style: { id: string; name: string; status: string } }>(
      `/styles/${styleId}/bundles?page=${query.page ?? 1}&pageSize=${query.pageSize ?? 20}` +
        (query.keyword ? `&keyword=${encodeURIComponent(query.keyword)}` : '') +
        (query.reported !== undefined ? `&reported=${query.reported}` : ''),
    ),
  bundleStatus: (styleId: string) =>
    request<import('../types').BundleStatusData>(`/styles/${styleId}/bundles/status`),
  createBundle: (styleId: string, body: { size?: string; quantity: number; remark?: string }) =>
    request<{ id: string; bundleNo: number }>(`/styles/${styleId}/bundles`, {
      method: 'POST',
      data: body,
      loading: true,
    }),
  batchCreateBundles: (
    styleId: string,
    items: Array<{ size?: string; quantity: number; remark?: string }>,
  ) =>
    request<{ count: number; bundleNos: number[] }>(`/styles/${styleId}/bundles/batch`, {
      method: 'POST',
      data: { items },
      loading: true,
    }),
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
    }>(`/styles/${styleId}/bundles/text-preview`, { method: 'POST', data: { text } }),
  updateBundle: (bundleId: string, body: { size?: string; quantity?: number; remark?: string }) =>
    request<{ message: string }>(`/bundles/${bundleId}`, { method: 'PUT', data: body, loading: true }),
  deleteBundle: (bundleId: string) =>
    request<{ message: string }>(`/bundles/${bundleId}`, { method: 'DELETE', loading: true }),
  adminEmployees: (query?: {
    page?: number;
    pageSize?: number;
    keyword?: string;
    status?: 'active' | 'disabled';
    workshopId?: string;
  }) =>
    request<PageResult<import('../types').AdminEmployee>>(
      `/employees?page=${query?.page ?? 1}&pageSize=${query?.pageSize ?? 200}` +
        (query?.keyword ? `&keyword=${encodeURIComponent(query.keyword)}` : '') +
        (query?.status ? `&status=${query.status}` : '') +
        (query?.workshopId ? `&workshopId=${query.workshopId}` : ''),
    ),
  adminEmployeeDetail: (id: string) =>
    request<import('../types').AdminEmployeeDetail>(`/employees/${id}`),
  createEmployee: (body: { name: string; remark?: string; workshopIds?: string[] }) =>
    request<{ id: string; employeeNo: string }>('/employees', { method: 'POST', data: body, loading: true }),
  updateEmployee: (id: string, body: { name?: string; remark?: string }) =>
    request<{ message: string }>(`/employees/${id}`, { method: 'PUT', data: body, loading: true }),
  setEmployeeStatus: (id: string, action: 'disable' | 'enable') =>
    request<{ message: string }>(`/employees/${id}/${action}`, { method: 'POST', loading: true }),
  setEmployeeWorkshops: (id: string, workshopIds: string[]) =>
    request<{ message: string }>(`/employees/${id}/workshops`, {
      method: 'PUT',
      data: { workshopIds },
      loading: true,
    }),
  createRebindToken: (id: string) =>
    request<{ token: string; expiresAt: string }>(`/employees/${id}/rebind-token`, {
      method: 'POST',
      data: { expiresInMinutes: 30 },
    }),
  workshops: (includeDisabled = true) =>
    request<import('../types').WorkshopRow[]>(
      `/workshops?includeDisabled=${includeDisabled ? 1 : 0}`,
    ),
  createWorkshop: (name: string) =>
    request<{ id: string }>('/workshops', { method: 'POST', data: { name }, loading: true }),
  updateWorkshop: (id: string, body: { name?: string; status?: 'active' | 'disabled' }) =>
    request<{ message: string }>(`/workshops/${id}`, { method: 'PUT', data: body, loading: true }),
  deleteWorkshop: (id: string) =>
    request<{ message: string }>(`/workshops/${id}`, { method: 'DELETE', loading: true }),
  company: () =>
    request<{
      id: string;
      companyNo: string;
      name: string;
      status: string;
      createdAt: string;
      webPasswordConfigured: boolean;
      isFounder: boolean;
      adminName: string;
    }>('/companies/current'),
  renameCompany: (name: string) =>
    request<{ message: string }>('/companies/current', { method: 'PUT', data: { name } }),
  /** 修改自己的管理员姓名（只影响本人） */
  updateMyName: (name: string) =>
    request<{ message: string; name: string }>('/admins/me', { method: 'PUT', data: { name } }),
  invitations: () =>
    request<Array<{ id: string; code: string; status: string; isExpired: boolean; expiresAt: string | null }>>(
      '/invitations/company',
    ),
  createInvitation: () =>
    request<{ id: string; code: string; expiresAt: string | null }>('/invitations/company', {
      method: 'POST',
      data: {},
    }),
  updateInvitation: (id: string, status: 'active' | 'disabled') =>
    request<{ message: string }>(`/invitations/company/${id}`, { method: 'PUT', data: { status } }),
  admins: () =>
    request<Array<{ id: string; name: string; status: string; is_founder: boolean; joined_at: string }>>('/admins'),
  adminInvitations: () =>
    request<Array<{ id: string; status: string; expiresAt: string | null; createdAt: string; usedCount: number }>>(
      '/admin-invitations',
    ),
  createAdminInvitation: () =>
    request<{ invitationId: string; invitationToken: string; expiresAt: string | null }>(
      '/admin-invitations',
      { method: 'POST', data: { expiresInDays: 7 } },
    ),
  updateAdminInvitation: (id: string, status: 'active' | 'disabled') =>
    request<{ message: string }>(`/admin-invitations/${id}`, { method: 'PUT', data: { status } }),
  logs: (query: { page?: number; pageSize?: number; keyword?: string }) =>
    request<PageResult<{
      id: string;
      action_type: string;
      target_type: string;
      summary: string;
      created_at: string;
      operator_type: string;
    }>>(
      `/operation-logs?page=${query.page ?? 1}&pageSize=${query.pageSize ?? 20}` +
        (query.keyword ? `&keyword=${encodeURIComponent(query.keyword)}` : ''),
    ),
  adminReports: (query: {
    page?: number;
    pageSize?: number;
    status?: 'pending' | 'approved' | 'rejected';
    styleId?: string;
    employeeId?: string;
    styleProcessId?: string;
    keyword?: string;
    dateFrom?: string;
    dateTo?: string;
  }) =>
    request<PageResult<{
      id: string;
      status: string;
      source: string;
      reportedAt: string;
      rejectReason: string | null;
      style: { id: string; name: string; styleNo: string };
      process: { id: string; name: string; unitPrice: string | null };
      bundle: { id: string; bundleNo: number; size: string | null; quantity: number };
      employee: { id: string; name: string; employeeNo: string };
      operatorRemark: string | null;
    }> & { summary: Record<string, number> }>(
      `/reports?page=${query.page ?? 1}&pageSize=${query.pageSize ?? 20}` +
        (query.status ? `&status=${query.status}` : '') +
        (query.styleId ? `&styleId=${query.styleId}` : '') +
        (query.employeeId ? `&employeeId=${query.employeeId}` : '') +
        (query.styleProcessId ? `&styleProcessId=${query.styleProcessId}` : '') +
        (query.keyword ? `&keyword=${encodeURIComponent(query.keyword)}` : '') +
        (query.dateFrom ? `&dateFrom=${query.dateFrom}` : '') +
        (query.dateTo ? `&dateTo=${query.dateTo}` : ''),
    ),
  proxyBatch: (body: {
    employeeId: string;
    remark?: string;
    items: Array<{ styleId: string; styleProcessId: string; bundleId: string }>;
  }) =>
    request<{ successCount: number; failedCount: number; failures: Array<{ message: string }> }>(
      '/reports/proxy/batch',
      { method: 'POST', data: body, loading: true },
    ),
  settlementHistory: (query: {
    page?: number;
    pageSize?: number;
    styleId?: string;
    employeeId?: string;
    keyword?: string;
  }) =>
    request<PageResult<import('../types').SettlementHistoryRow>>(
      `/settlements?page=${query.page ?? 1}&pageSize=${query.pageSize ?? 20}` +
        (query.styleId ? `&styleId=${query.styleId}` : '') +
        (query.employeeId ? `&employeeId=${query.employeeId}` : '') +
        (query.keyword ? `&keyword=${encodeURIComponent(query.keyword)}` : ''),
    ),
  batchCreateSettlements: (body: {
    styleId: string;
    employeeIds: string[];
    paymentMethod: string;
    remark?: string;
  }) =>
    request<{ count: number; items: Array<{ employeeId: string; totalAmount: string }>; styleSettled: boolean; message: string }>(
      '/settlements/batch',
      { method: 'POST', data: body, loading: true },
    ),
  employeePayrollStyles: (employeeId: string, page = 1, pageSize = 20) =>
    request<PageResult<{
      styleId: string;
      styleNo: string;
      styleName: string;
      styleStatus: string;
      quantity: number;
      amount: string;
      settled: boolean;
      settledAmount: string | null;
      settledAt: string | null;
    }>>(`/payroll/employees/${employeeId}?page=${page}&pageSize=${pageSize}`),
  styleProcesses: (styleId: string) =>
    request<{ items: Array<{ id: string; name: string; unitPrice: string | null; groupName: string | null; sortOrder: number; hasReported: boolean }> }>(
      `/styles/${styleId}/processes`,
    ),
  styleBundles: (styleId: string) =>
    request<PageResult<{ id: string; bundleNo: number; size: string | null; quantity: number; hasReported: boolean }>>(
      `/styles/${styleId}/bundles?page=1&pageSize=200`,
    ),
  bundleAvailability: (styleId: string, styleProcessId: string) =>
    request<{
      style: { id: string; name: string; status: string };
      process: { id: string; name: string; unitPrice: string };
      items: Array<{
        id: string;
        bundleNo: number;
        size: string | null;
        quantity: number;
        reported: boolean;
        reportedByName: string | null;
      }>;
    }>(`/styles/${styleId}/bundles/availability?styleProcessId=${styleProcessId}`),
  proxyReport: (body: {
    employeeId: string;
    styleId: string;
    styleProcessId: string;
    bundleId: string;
    remark?: string;
  }) => request<{ id: string; bundleNo: number; quantity: number }>('/reports/proxy', {
    method: 'POST',
    data: body,
    loading: true,
  }),
  payrollByStyle: (styleId: string) =>
    request<Array<{ employeeId: string; employeeNo: string; name: string; quantity: number; amount: string; settled: boolean; settledAmount: string | null; difference: string | null }>>(
      `/payroll/styles/${styleId}/employees`,
    ),
  payrollDetail: (employeeId: string, styleId: string) =>
    request<WageDetail>(`/payroll/employees/${employeeId}/styles/${styleId}`),
  pendingSettlements: (styleId: string) =>
    request<{
      style: { id: string; name: string; status: string };
      items: Array<{ employeeId: string; employeeNo: string; name: string; quantity: number; amount: string }>;
    }>(`/settlements/pending?styleId=${styleId}`),
  createSettlement: (body: { employeeId: string; styleId: string; paymentMethod: string; remark?: string }) =>
    request<{ id: string; totalAmount: string; styleSettled: boolean }>('/settlements', {
      method: 'POST',
      data: body,
      loading: true,
    }),
};

export type { Profile };

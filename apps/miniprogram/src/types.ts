export type Role = 'admin' | 'employee' | 'pending';

export interface Profile {
  id: string;
  name: string;
  role: Role;
  companyId: string;
  companyName: string;
}

export interface IdentityOption {
  role: 'admin' | 'employee';
  id: string;
  companyId: string;
  companyName: string;
  name: string;
  description: string;
}

export interface LoginResult {
  accessToken?: string;
  tokenType?: 'Bearer';
  role?: Role;
  user?: { id: string; name: string | null; companyId: string | null; companyName?: string | null };
  requiresIdentitySelection?: boolean;
  selectionToken?: string;
  identities?: IdentityOption[];
  needsJoin?: boolean;
}

export interface PageResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ReportableStyle {
  id: string;
  styleNo: string;
  name: string;
  bundleCount: number;
  processCount: number;
  /** 待报捆号数：仍至少有一道工序没有 pending/approved 报工的捆号数量 */
  pendingBundleCount: number;
}

export interface ProcessOption {
  id: string;
  name: string;
  groupName: string | null;
  unitPrice: string | null;
  priced: boolean;
  priceStatus: 'priced' | 'zero' | 'unpriced';
  hasReported: boolean;
}

export interface BundleOption {
  id: string;
  bundleNo: number;
  size: string | null;
  quantity: number;
  remark: string | null;
  reported: boolean;
  reportedByMe: boolean;
  reportedStatus: string | null;
  activeReportId?: string | null;
  reportedByName?: string | null;
}

export interface MyReport {
  id: string;
  status: 'pending' | 'approved' | 'rejected';
  source: string;
  reportedAt: string;
  rejectReason: string | null;
  operatorRemark: string | null;
  /** status 用于前端判断「款式是否已结算/归档」，已结算报工不提供删除入口 */
  style: { id: string; name: string; styleNo: string; status: string };
  process: { id: string; name: string; unitPrice: string };
  bundle: { id: string; bundleNo: number; size: string | null; quantity: number };
}

export interface WageRow {
  styleId: string;
  styleNo: string;
  styleName: string;
  styleStatus: string;
  quantity: number;
  amount: string;
  calculatedAmount?: string;
  settled: boolean;
  settlementId: string | null;
  settledAmount: string | null;
  settledAt: string | null;
  lastReportedAt: string;
}

export interface WageDetail {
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
  }>;
  totalQuantity: number;
  totalAmount: string;
  settlement: {
    id: string;
    totalAmount: string;
    paymentMethod: string;
    settledAt: string;
    difference: string | null;
    remark?: string | null;
    operator?: string | null;
  } | null;
}

export interface ProcessGroup {
  id: string;
  name: string;
  sortOrder: number;
  usageCount: number;
}

export interface StyleProcess {
  id: string;
  name: string;
  groupName: string | null;
  unitPrice: string | null;
  priceStatus: 'priced' | 'zero' | 'unpriced';
  isZeroPrice: boolean;
  isUnpriced: boolean;
  sortOrder: number;
  hasReported: boolean;
}

export interface StyleSummary {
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
  /** 经营信息（迁移 0004；未迁移时为 null） */
  customerName: string | null;
  orderQuantity: number | null;
  wholeGarmentPrice: string | null;
  expectedDeliveryDate: string | null;
  basicInfoEnabled: boolean;
}

/** 款式其他成本（经营参考，不参与工资） */
export interface StyleOtherCost {
  id: string;
  name: string;
  /** 三位小数字符串 */
  amount: string;
  sortOrder: number;
}

export interface StyleOtherCostList {
  items: StyleOtherCost[];
  total: string;
  enabled: boolean;
}

export interface StyleFeatures {
  basicInfoEnabled: boolean;
  otherCostsEnabled: boolean;
}

export interface StyleDetail {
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
  processes: StyleProcess[];
  workshops: Array<{ id: string; name: string }>;
  /** 经营信息（迁移 0004；未迁移时四字段为 null、成本为空数组） */
  customerName: string | null;
  orderQuantity: number | null;
  wholeGarmentPrice: string | null;
  expectedDeliveryDate: string | null;
  otherCosts: StyleOtherCost[];
  /** 其他成本合计（整单） */
  otherCostTotal: string;
  /** 单件分摊的其他成本 = 整单成本 ÷ 订单件数；件数缺失为 null */
  otherCostPerPiece: string | null;
  quoteDiff: string | null;
  /** 单件毛利参考 = 报价 − 工序总价 − 单件其他成本 */
  referenceMargin: string | null;
  /** 整单毛利参考 = 单件毛利 × 订单件数 */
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

export interface BundleStatusProcess {
  id: string;
  name: string;
  unitPrice: string | null;
  priced: boolean;
}

export interface BundleStatusRow {
  id: string;
  bundleNo: number;
  size: string | null;
  quantity: number;
  remark?: string | null;
  hasReported: boolean;
  reports: Array<{
    styleProcessId: string;
    processName: string;
    status: 'pending' | 'approved' | null;
    employeeName: string | null;
    reportId: string | null;
  }>;
}

export interface BundleStatusData {
  style: { id: string; name: string; status: string };
  processes: BundleStatusProcess[];
  bundles: BundleStatusRow[];
}

export interface AdminEmployee {
  id: string;
  employeeNo: string;
  name: string;
  status: 'active' | 'disabled';
  remark: string | null;
  isBound: boolean;
  wechat: string | null;
  boundAt: string | null;
  workshops: Array<{ id: string; name: string; status?: string }>;
  reportCount: number;
  createdAt: string;
}

export interface AdminEmployeeDetail {
  id: string;
  employeeNo: string;
  name: string;
  status: 'active' | 'disabled';
  remark: string | null;
  createdAt: string;
  isBound: boolean;
  wechat: string | null;
  boundAt: string | null;
  workshops: Array<{ id: string; name: string; status: string }>;
  reportCounts: Record<string, number>;
  recentSettlements: Array<{
    id: string;
    totalAmount: string;
    settledAt: string;
    styleName: string;
    styleNo: string;
  }>;
}

export interface WorkshopRow {
  id: string;
  name: string;
  status: 'active' | 'disabled';
  employeeCount: number;
  styleCount: number;
  createdAt: string;
}

export interface SettlementHistoryRow {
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

export interface DisputeRow {
  id: string;
  status: string;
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

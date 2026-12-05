<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import {
  api,
  type BundleRow,
  type PayrollSummary,
  type ReportRow,
  type StyleDetail,
  type StyleOtherCost,
  type UpdateStylePayload,
} from '../api';
import { ApiError, download } from '../api/client';
import Modal from '../components/Modal.vue';
import Pager from '../components/Pager.vue';
import {
  confirmAction,
  formatDateTime,
  money,
  statusText,
  statusTone,
  toast,
  toastError,
} from '../ui';
import {
  compareDecimal3,
  divDecimal3,
  formatAmount3,
  formatDecimal3,
  formatQuantity,
  isNegativeDecimal,
  mulDecimal3,
  OTHER_COST_LIMIT,
  parseMoneyInput,
  parseQuantityInput,
  subDecimal3,
  sumDecimal3,
} from '../utils/decimal';
import { formatIsoDate, isValidIsoDate } from '../utils/date';

const route = useRoute();
const router = useRouter();
const styleId = computed(() => String(route.params.id));

const detail = ref<StyleDetail | null>(null);
const tab = ref<'overview' | 'processes' | 'bundles' | 'reports' | 'payroll'>('overview');
const loading = ref(false);

const bundles = ref<BundleRow[]>([]);
const bundleTotal = ref(0);
const bundleQuery = reactive({ page: 1, pageSize: 20, keyword: '', reported: '' as '' | '0' | '1' });

const reports = ref<ReportRow[]>([]);
const reportTotal = ref(0);
const reportQuery = reactive({ page: 1, pageSize: 20, status: 'pending' as '' | 'pending' | 'approved' | 'rejected' });
const selectedReports = ref<string[]>([]);

const payroll = ref<PayrollSummary[]>([]);
const payrollKeyword = ref('');

const priceOpen = ref(false);
const priceTarget = ref<StyleDetail['processes'][number] | null>(null);
const priceForm = reactive({ unitPrice: '', reason: '' });

const processOpen = ref(false);
const processForm = reactive({ name: '', groupName: '', unitPrice: '0.000' });
const groups = ref<Array<{ id: string; name: string }>>([]);
const templates = ref<Array<{ id: string; name: string }>>([]);
const processBatchOpen = ref(false);
const processBatchText = ref('');
const processBatchPreview = ref<{
  items: Array<{ lineNo: number; name: string; unitPrice: string | null; priceStatus: string; exists: boolean }>;
  errors: Array<{ lineNo: number; message: string }>;
  total: number;
  unpricedCount: number;
  canSave: boolean;
} | null>(null);

const bundleOpen = ref(false);
const bundleForm = reactive({ size: '', quantity: 100, remark: '' });

const batchOpen = ref(false);
const batchText = ref('');
const batchPreview = ref<{
  items: Array<{ lineNo: number; size: string | null; quantity: number; proposedBundleNo: number }>;
  errors: Array<{ lineNo: number; message: string }>;
  totalBundles: number;
  totalPieces: number;
  canSave: boolean;
  notice: string;
} | null>(null);

const importOpen = ref(false);
const importFile = ref<File | null>(null);
const importRows = ref<Array<{ lineNo: number; bundleNo: number | null; size: string | null; quantity: number | null; remark: string | null; errors: string[]; valid: boolean }>>([]);
const importInfo = ref<{ total: number; validCount: number; invalidCount: number; canImport: boolean } | null>(null);
const importing = ref(false);

const editBundleOpen = ref(false);
const editBundleTarget = ref<BundleRow | null>(null);
const editBundleForm = reactive({ size: '', quantity: 0, remark: '' });

const rejectOpen = ref(false);
const rejectTarget = ref<ReportRow | null>(null);
const rejectReason = ref('');

const settleOpen = ref(false);
const settleTarget = ref<PayrollSummary | null>(null);
const settleForm = reactive({ paymentMethod: 'cash', remark: '' });

const payrollDetailOpen = ref(false);
const payrollDetail = ref<Awaited<ReturnType<typeof api.payrollDetail>> | null>(null);

const saving = ref(false);
const editOpen = ref(false);
const allWorkshops = ref<Array<{ id: string; name: string; status: string }>>([]);
const editForm = reactive({
  name: '',
  remark: '',
  productionScope: 'all' as 'all' | 'workshops',
  workshopIds: [] as string[],
  // 经营信息四字段（表单内全部按字符串处理，提交时再校验/转换）
  customerName: '',
  orderQuantity: '',
  wholeGarmentPrice: '',
  expectedDeliveryDate: '',
});

/** 其他成本列表（本地维护，增删改后即时刷新合计，不整页重载） */
const otherCosts = ref<StyleOtherCost[]>([]);
const costOpen = ref(false);
const costTarget = ref<StyleOtherCost | null>(null);
const costSaving = ref(false);
const costError = ref('');
const costForm = reactive({ name: '', amount: '' });

const isProduction = computed(() => detail.value?.status === 'production');
const canChangePrice = computed(
  () => detail.value?.status === 'production' || detail.value?.status === 'completed',
);
const canArchive = computed(() => detail.value?.status === 'settled');

/** 已归档：全只读（PRD D6 / AC-17） */
const isArchived = computed(() => detail.value?.status === 'archived');
/** 已结算：仅描述类字段可改，报价与成本冻结 */
const isSettled = computed(() => detail.value?.status === 'settled');
/** 名称/备注/生产范围：已结算后也不可改（仅描述三字段可改） */
const canEditBaseInfo = computed(() => !!detail.value && !isArchived.value && !isSettled.value);
/** 客户公司 / 订单件数 / 交期：生产中、已完成、已结算可改，已归档只读 */
const canEditDescriptive = computed(() => !!detail.value && !isArchived.value);
/** 整件报价：仅生产中与已完成可改（已结算冻结） */
const canEditQuote = computed(
  () => detail.value?.status === 'production' || detail.value?.status === 'completed',
);
/** 其他成本：与报价同口径（已结算冻结、已归档只读） */
const canEditCosts = computed(() => canEditQuote.value);

/** 迁移 0004 是否可用：false 时禁用四字段与成本入口并提示 */
const basicInfoEnabled = computed(() => detail.value?.basicInfoEnabled ?? false);
const otherCostsEnabled = computed(() => detail.value?.otherCostsEnabled ?? false);

/** 工序总价（Σ 非 NULL 单价，含 0），固定三位小数（展示用，带千分位） */
const processTotalText = computed(() =>
  formatDecimal3(detail.value?.stats.processTotalPrice ?? '0'),
);
/** 工序总价的「运算用」形式：不带千分位，避免参与计算时被解析器拒绝 */
const processTotalRaw = computed(() =>
  formatDecimal3(detail.value?.stats.processTotalPrice ?? '0', false),
);
/** 其他成本明细（整单金额） */
const otherCostAmounts = computed(() => otherCosts.value.map((cost) => cost.amount));
/** 其他成本合计（展示用，带千分位） */
const otherCostTotalText = computed(() => sumDecimal3(otherCostAmounts.value));
/** 其他成本合计的「运算用」形式：不带千分位 */
const otherCostTotalRaw = computed(() => sumDecimal3(otherCostAmounts.value, false));
/** 整件报价展示（经营参考/工序汇总统一 3 位小数）：空 → null，由调用方展示 "—" */
const quoteFixedText = computed(() => {
  const price = detail.value?.wholeGarmentPrice ?? null;
  return price === null ? null : formatDecimal3(price);
});
/** 差额 = 报价 − 工序总价（单件口径，不涉及件数）；报价空 → null */
const quoteDiffText = computed(() =>
  subDecimal3(detail.value?.wholeGarmentPrice ?? null, processTotalRaw.value),
);
/** 订单件数：其他成本按它参与整单口径 */
const orderQuantity = computed(() => detail.value?.orderQuantity ?? null);
/** 单件分摊的其他成本 = 成本合计 ÷ 订单件数（不带千分位，仅展示用）；件数缺失 → null */
const otherCostPerPieceRaw = computed(() =>
  divDecimal3(otherCostTotalRaw.value, orderQuantity.value),
);
/**
 * 整单毛利参考 = (报价 − 工序总价) × 件数 − 其他成本合计。
 * 只在最后舍入一次：先分摊再乘回会放大除不尽的误差。
 */
const referenceMarginTotalRaw = computed(() => {
  if (quoteDiffText.value === null) return null;
  const scaledDiff = mulDecimal3(quoteDiffText.value, orderQuantity.value);
  if (scaledDiff === null) return null;
  return subDecimal3(scaledDiff, otherCostTotalRaw.value);
});
/** 单件毛利参考 = 整单毛利 ÷ 件数（仅展示） */
const referenceMarginRaw = computed(() =>
  divDecimal3(referenceMarginTotalRaw.value, orderQuantity.value),
);
/** 展示层：单件口径与差额保持 3 位小数（同行对齐），整单金额去尾零 */
const otherCostPerPieceText = computed(() =>
  otherCostPerPieceRaw.value === null ? null : formatDecimal3(otherCostPerPieceRaw.value),
);
const referenceMarginText = computed(() =>
  referenceMarginRaw.value === null ? null : formatDecimal3(referenceMarginRaw.value),
);
const referenceMarginTotalText = computed(() =>
  referenceMarginTotalRaw.value === null ? null : formatAmount3(referenceMarginTotalRaw.value),
);
/** 报价是否低于工序总价（R-01 警告、R-02 提示） */
const quoteBelowProcessTotal = computed(
  () =>
    detail.value?.wholeGarmentPrice !== null &&
    detail.value?.wholeGarmentPrice !== undefined &&
    compareDecimal3(detail.value.wholeGarmentPrice, detail.value?.stats.processTotalPrice ?? '0') < 0,
);
/** 报价未填写但工序已全部定价（R-02） */
const quoteMissing = computed(
  () =>
    (detail.value?.wholeGarmentPrice ?? null) === null &&
    (detail.value?.stats.unpricedProcessCount ?? 0) === 0 &&
    (detail.value?.processes.length ?? 0) > 0,
);

async function loadDetail(): Promise<void> {
  loading.value = true;
  try {
    const data = await api.style(styleId.value);
    detail.value = data;
    // 成本列表与详情同源；未迁移 0004 时后端返回空数组
    otherCosts.value = data.otherCosts ?? [];
    const [groupList, templateList] = await Promise.all([
      api.processGroups().catch(() => []),
      api.templates().catch(() => []),
    ]);
    groups.value = groupList;
    templates.value = templateList;
  } catch (error) {
    toastError(error);
  } finally {
    loading.value = false;
  }
}

async function loadBundles(): Promise<void> {
  try {
    const result = await api.bundles(styleId.value, {
      page: bundleQuery.page,
      pageSize: bundleQuery.pageSize,
      keyword: bundleQuery.keyword || undefined,
      reported: bundleQuery.reported === '' ? undefined : bundleQuery.reported,
    });
    bundles.value = result.items;
    bundleTotal.value = result.total;
  } catch (error) {
    toastError(error);
  }
}

async function loadReports(): Promise<void> {
  try {
    const result = await api.reports({
      styleId: styleId.value,
      status: reportQuery.status || undefined,
      page: reportQuery.page,
      pageSize: reportQuery.pageSize,
    });
    reports.value = result.items;
    reportTotal.value = result.total;
    selectedReports.value = [];
  } catch (error) {
    toastError(error);
  }
}

async function loadPayroll(): Promise<void> {
  try {
    payroll.value = await api.payrollByStyle(styleId.value, payrollKeyword.value || undefined);
  } catch (error) {
    toastError(error);
  }
}

async function switchTab(next: typeof tab.value): Promise<void> {
  tab.value = next;
  if (next === 'bundles') await loadBundles();
  if (next === 'reports') await loadReports();
  if (next === 'payroll') await loadPayroll();
}

onMounted(loadDetail);

async function completeStyle(): Promise<void> {
  if (!confirmAction('确认将该款式标记为完成？完成后不再允许新增报工和捆号，但仍可按规则修改工价。')) return;
  try {
    const result = await api.completeStyle(styleId.value);
    toast(result.message, 'success');
    await loadDetail();
  } catch (error) {
    toastError(error);
  }
}

function openEditStyle(): void {
  if (!detail.value) return;
  if (isArchived.value) {
    toast('款式已归档，所有信息只读', 'warn');
    return;
  }
  editForm.name = detail.value.name;
  editForm.remark = detail.value.remark ?? '';
  editForm.productionScope = detail.value.productionScope;
  editForm.workshopIds = detail.value.workshops.map((item) => item.id);
  editForm.customerName = detail.value.customerName ?? '';
  editForm.orderQuantity = detail.value.orderQuantity === null ? '' : String(detail.value.orderQuantity);
  editForm.wholeGarmentPrice = detail.value.wholeGarmentPrice ?? '';
  editForm.expectedDeliveryDate = detail.value.expectedDeliveryDate ?? '';
  editOpen.value = true;
  api.workshops().then((list) => { allWorkshops.value = list; }).catch(toastError);
}

function toggleEditWorkshop(id: string): void {
  const index = editForm.workshopIds.indexOf(id);
  if (index >= 0) editForm.workshopIds.splice(index, 1);
  else editForm.workshopIds.push(id);
}

/**
 * 组装更新请求体：
 *  - 已结算：只提交描述三字段（客户公司/件数/交期），报价与基础信息保持原值；
 *  - 经营信息四字段空值显式传 null（后端语义 null = 清空）；
 *  - basicInfoEnabled=false 时不提交四字段，避免后端返回迁移错误。
 */
function buildUpdatePayload():
  | { ok: true; payload: UpdateStylePayload }
  | { ok: false; message: string } {
  const payload: UpdateStylePayload = {};

  if (!isSettled.value) {
    if (!editForm.name.trim()) return { ok: false, message: '请填写款式名称' };
    payload.name = editForm.name.trim();
    payload.remark = editForm.remark.trim();
    payload.productionScope = editForm.productionScope;
    if (editForm.productionScope === 'workshops' && editForm.workshopIds.length === 0) {
      return { ok: false, message: '请选择至少一个车间' };
    }
    payload.workshopIds = editForm.workshopIds;
  }

  if (basicInfoEnabled.value) {
    const customerName = editForm.customerName.trim();
    if (customerName.length > 50) {
      return { ok: false, message: '客户公司名称最多 50 个字符' };
    }
    payload.customerName = customerName || null;

    const quantity = parseQuantityInput(editForm.orderQuantity);
    if (quantity.error) return { ok: false, message: quantity.error };
    payload.orderQuantity = quantity.value;

    const delivery = editForm.expectedDeliveryDate.trim();
    if (delivery && !isValidIsoDate(delivery)) {
      return { ok: false, message: '预计交期需为有效日期（YYYY-MM-DD）' };
    }
    payload.expectedDeliveryDate = delivery || null;

    // 报价只在可编辑状态下提交（已结算冻结，提交会被后端拒绝 STYLE_PRICE_FROZEN）
    if (canEditQuote.value) {
      const price = parseMoneyInput(editForm.wholeGarmentPrice);
      if (price.error) return { ok: false, message: price.error };
      payload.wholeGarmentPrice = price.value;
    }
  }

  return { ok: true, payload };
}

async function saveEditStyle(): Promise<void> {
  if (saving.value) return;
  if (!detail.value) return;
  if (isArchived.value) {
    toast('款式已归档，所有信息只读', 'warn');
    return;
  }

  const built = buildUpdatePayload();
  if (!built.ok) {
    toast(built.message, 'warn');
    return;
  }

  // R-01：报价低于工序总价 → 非阻断警告，仍允许保存
  const price = parseMoneyInput(editForm.wholeGarmentPrice);
  if (
    canEditQuote.value &&
    basicInfoEnabled.value &&
    price.value !== null &&
    compareDecimal3(price.value, detail.value.stats.processTotalPrice) < 0
  ) {
    toast(
      `报价 ¥${formatAmount3(price.value)} 低于工序总价 ¥${formatDecimal3(detail.value.stats.processTotalPrice)}，请确认是否为让利单`,
      'warn',
    );
  }

  saving.value = true;
  try {
    await api.updateStyle(styleId.value, built.payload);
    toast('款式已更新', 'success');
    editOpen.value = false;
    await loadDetail();
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function archiveStyle(): Promise<void> {  if (!confirmAction('确认归档该款式？归档后不可再修改。')) return;
  try {
    const result = await api.archiveStyle(styleId.value);
    toast(result.message, 'success');
    await loadDetail();
  } catch (error) {
    toastError(error);
  }
}

/* ----------------------------------------------------------- 其他成本 */
function sortCosts(list: StyleOtherCost[]): StyleOtherCost[] {
  return [...list].sort((left, right) => left.sortOrder - right.sortOrder);
}

function openCostCreate(): void {
  if (!otherCostsEnabled.value) {
    toast('需先执行迁移 0004 才能维护其他成本', 'warn');
    return;
  }
  if (!canEditCosts.value) {
    toast(isSettled.value ? '款式已结算，报价与成本已冻结' : '款式已归档，所有信息只读', 'warn');
    return;
  }
  if (otherCosts.value.length >= OTHER_COST_LIMIT) {
    toast(`单个款式最多 ${OTHER_COST_LIMIT} 条其他成本，请先删除不用的记录`, 'warn');
    return;
  }
  costTarget.value = null;
  costForm.name = '';
  costForm.amount = '';
  costError.value = '';
  costOpen.value = true;
}

function openCostEdit(cost: StyleOtherCost): void {
  if (!canEditCosts.value) {
    toast(isSettled.value ? '款式已结算，报价与成本已冻结' : '款式已归档，所有信息只读', 'warn');
    return;
  }
  costTarget.value = cost;
  costForm.name = cost.name;
  costForm.amount = cost.amount;
  costError.value = '';
  costOpen.value = true;
}

/** 提交新增/编辑：重名、上限等后端错误直接展示后端 message（AC-12） */
async function submitCost(): Promise<void> {
  if (costSaving.value) return;

  const name = costForm.name.trim();
  if (!name) {
    costError.value = '请填写成本名称';
    return;
  }
  if (name.length > 30) {
    costError.value = '成本名称最多 30 个字符';
    return;
  }
  const amount = parseMoneyInput(costForm.amount);
  if (amount.error) {
    costError.value = amount.error;
    return;
  }
  if (amount.value === null) {
    costError.value = '请填写成本金额（未确定金额可先填 0）';
    return;
  }

  costSaving.value = true;
  costError.value = '';
  try {
    if (costTarget.value) {
      const result = await api.updateOtherCost(styleId.value, costTarget.value.id, {
        name,
        amount: amount.value,
      });
      otherCosts.value = sortCosts(
        otherCosts.value.map((cost) => (cost.id === result.item.id ? result.item : cost)),
      );
      toast(result.message || '成本已更新', 'success');
    } else {
      const result = await api.createOtherCost(styleId.value, { name, amount: amount.value });
      otherCosts.value = sortCosts([...otherCosts.value, result.item]);
      toast(result.message || '成本已添加', 'success');
    }
    costOpen.value = false;
  } catch (error) {
    const message =
      error instanceof ApiError
        ? error.message
        : error instanceof Error
          ? error.message
          : '操作失败';
    costError.value = message;
    toastError(error);
  } finally {
    costSaving.value = false;
  }
}

async function deleteCost(cost: StyleOtherCost): Promise<void> {
  if (!canEditCosts.value) {
    toast(isSettled.value ? '款式已结算，报价与成本已冻结' : '款式已归档，所有信息只读', 'warn');
    return;
  }
  if (!confirmAction(`确认删除其他成本「${cost.name}」？删除不影响工资与结算金额。`)) return;
  try {
    await api.deleteOtherCost(styleId.value, cost.id);
    otherCosts.value = otherCosts.value.filter((item) => item.id !== cost.id);
    toast('成本已删除', 'success');
  } catch (error) {
    toastError(error);
  }
}

/** 上下移：本地先排序，再按步长 10 重排 sortOrder（只提交变化的行） */
async function moveCost(index: number, direction: -1 | 1): Promise<void> {
  if (!canEditCosts.value) {
    toast(isSettled.value ? '款式已结算，报价与成本已冻结' : '款式已归档，所有信息只读', 'warn');
    return;
  }
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= otherCosts.value.length) return;

  const list = [...otherCosts.value];
  [list[index], list[targetIndex]] = [list[targetIndex], list[index]];
  otherCosts.value = list;

  try {
    const updates = list
      .map((cost, order) => ({ cost, nextSort: (order + 1) * 10 }))
      .filter(({ cost, nextSort }) => cost.sortOrder !== nextSort);
    await Promise.all(
      updates.map(({ cost, nextSort }) =>
        api.updateOtherCost(styleId.value, cost.id, { sortOrder: nextSort }),
      ),
    );
    otherCosts.value = list.map((cost, order) => ({ ...cost, sortOrder: (order + 1) * 10 }));
  } catch (error) {
    toastError(error);
    // 失败回滚为服务端顺序
    await loadDetail();
  }
}

function openPrice(process: StyleDetail['processes'][number]): void {
  priceTarget.value = process;
  priceForm.unitPrice = process.unitPrice ?? '';
  priceForm.reason = '';
  priceOpen.value = true;
}

async function submitPrice(): Promise<void> {
  if (!priceTarget.value) return;
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(priceForm.unitPrice)) {
    toast('工价最多三位小数且不能为负数', 'warn');
    return;
  }
  const hasSettlements = (detail.value?.stats.settlementCount ?? 0) > 0;
  if (
    hasSettlements &&
    !confirmAction(
      '该款已有结算记录。修改工价后，未结算工资按新工价计算，已结算工资保持不变。是否继续？',
    )
  ) {
    return;
  }
  saving.value = true;
  try {
    const result = await api.changePrice(priceTarget.value.id, priceForm.unitPrice, priceForm.reason || undefined);
    toast(result.message, 'success');
    if (result.warning) toast(result.warning, 'warn');
    priceOpen.value = false;
    await loadDetail();
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

function openProcess(): void {
  processForm.name = '';
  processForm.groupName = '';
  processForm.unitPrice = '';
  processOpen.value = true;
}

async function submitProcess(): Promise<void> {
  if (!processForm.name.trim()) {
    toast('请填写工序名称', 'warn');
    return;
  }
  saving.value = true;
  try {
    const result = await api.createProcess(styleId.value, {
      name: processForm.name.trim(),
      unitPrice: processForm.unitPrice.trim() || undefined,
    });
    toast('工序已新增', 'success');
    if (result.warning) toast(result.warning, 'warn');
    processOpen.value = false;
    await loadDetail();
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function deleteProcess(process: StyleDetail['processes'][number]): Promise<void> {
  if (!confirmAction(`确认删除工序「${process.name}」？已产生报工的工序不能删除。`)) return;
  try {
    await api.deleteProcess(process.id);
    toast('工序已删除', 'success');
    await loadDetail();
  } catch (error) {
    toastError(error);
  }
}

async function renameProcess(process: StyleDetail['processes'][number]): Promise<void> {
  const name = window.prompt('修改工序名称', process.name);
  if (!name || name.trim() === process.name) return;
  try {
    await api.updateProcess(process.id, { name: name.trim() });
    toast('工序名称已更新', 'success');
    await loadDetail();
  } catch (error) {
    toastError(error);
  }
}

async function assignGroup(process: StyleDetail['processes'][number]): Promise<void> {
  const input = window.prompt(`设置「${process.name}」分组（输入名称；留空=未分组）`, process.groupName ?? '');
  if (input === null) return;
  const name = input.trim();
  let groupId: string | null = null;
  if (name) {
    const existing = groups.value.find((group) => group.name === name);
    if (existing) groupId = existing.id;
    else {
      const created = await api.createProcessGroup(name);
      groupId = created.id;
    }
  }
  try {
    await api.assignProcessGroup(process.id, groupId);
    toast(name ? `已归入分组：${name}` : '已取消分组', 'success');
    await loadDetail();
  } catch (error) {
    toastError(error);
  }
}

async function moveProcess(index: number, direction: -1 | 1): Promise<void> {
  if (!detail.value) return;
  const list = [...detail.value.processes];
  const target = index + direction;
  if (target < 0 || target >= list.length) return;
  [list[index], list[target]] = [list[target], list[index]];
  try {
    await api.reorderProcesses(
      styleId.value,
      list.map((item, sortOrder) => ({ id: item.id, sortOrder })),
    );
    await loadDetail();
  } catch (error) {
    toastError(error);
  }
}

async function applyTemplate(): Promise<void> {
  if (templates.value.length === 0) {
    toast('暂无工序模板', 'warn');
    return;
  }
  const name = window.prompt(`输入要套用的模板名称：\n${templates.value.map((item) => item.name).join(' / ')}`);
  if (!name) return;
  const template = templates.value.find((item) => item.name === name.trim());
  if (!template) {
    toast('模板名称不存在', 'warn');
    return;
  }
  try {
    const result = await api.applyProcessTemplate(styleId.value, template.id);
    toast(result.message, 'success');
    await loadDetail();
  } catch (error) {
    toastError(error);
  }
}

async function previewProcessBatch(): Promise<void> {
  if (!processBatchText.value.trim()) {
    toast('请粘贴工序文本', 'warn');
    return;
  }
  try {
    processBatchPreview.value = await api.processPreview(styleId.value, processBatchText.value);
    if (processBatchPreview.value.errors.length > 0) {
      toast(`有 ${processBatchPreview.value.errors.length} 行需要修正`, 'warn');
    }
  } catch (error) {
    toastError(error);
  }
}

async function saveProcessBatch(): Promise<void> {
  if (!processBatchPreview.value?.canSave) {
    toast('请先解析并修正错误', 'warn');
    return;
  }
  saving.value = true;
  try {
    const result = await api.processBatchSave(
      styleId.value,
      processBatchPreview.value.items.map((item) => ({
        name: item.name,
        unitPrice: item.unitPrice,
      })),
    );
    toast(result.message, 'success');
    processBatchOpen.value = false;
    processBatchText.value = '';
    processBatchPreview.value = null;
    await loadDetail();
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

function openBundle(): void {
  bundleForm.size = '';
  bundleForm.quantity = 100;
  bundleForm.remark = '';
  bundleOpen.value = true;
}

async function submitBundle(): Promise<void> {
  saving.value = true;
  try {
    const created = await api.createBundle(styleId.value, {
      size: bundleForm.size.trim() || undefined,
      quantity: bundleForm.quantity,
      remark: bundleForm.remark.trim() || undefined,
    });
    toast(`捆号 ${created.bundleNo} 已创建`, 'success');
    bundleOpen.value = false;
    await Promise.all([loadBundles(), loadDetail()]);
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function previewBatch(): Promise<void> {
  if (!batchText.value.trim()) {
    toast('请粘贴捆号文本', 'warn');
    return;
  }
  try {
    batchPreview.value = await api.previewBundlesText(styleId.value, batchText.value);
    if (batchPreview.value.errors.length > 0) {
      toast(`有 ${batchPreview.value.errors.length} 行需要修正`, 'warn');
    }
  } catch (error) {
    toastError(error);
  }
}

async function submitBatch(): Promise<void> {
  if (!batchPreview.value?.canSave) {
    toast('请先解析并修正错误行', 'warn');
    return;
  }
  saving.value = true;
  try {
    const result = await api.createBundlesBatch(
      styleId.value,
      batchPreview.value.items.map((item) => ({
        size: item.size ?? undefined,
        quantity: item.quantity,
      })),
    );
    toast(`已批量创建 ${result.count} 个捆号`, 'success');
    batchOpen.value = false;
    batchText.value = '';
    batchPreview.value = null;
    await Promise.all([loadBundles(), loadDetail()]);
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

function openEditBundle(bundle: BundleRow): void {
  editBundleTarget.value = bundle;
  editBundleForm.size = bundle.size ?? '';
  editBundleForm.quantity = bundle.quantity;
  editBundleForm.remark = bundle.remark ?? '';
  editBundleOpen.value = true;
}

async function submitEditBundle(): Promise<void> {
  if (!editBundleTarget.value) return;
  saving.value = true;
  try {
    await api.updateBundle(editBundleTarget.value.id, {
      size: editBundleForm.size.trim(),
      quantity: editBundleForm.quantity,
      remark: editBundleForm.remark.trim(),
    });
    toast('捆号已更新', 'success');
    editBundleOpen.value = false;
    await Promise.all([loadBundles(), loadDetail()]);
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function deleteBundle(bundle: BundleRow): Promise<void> {
  if (!confirmAction(`确认删除捆号 ${bundle.bundleNo}？有报工历史的捆号永久禁止删除。`)) return;
  try {
    await api.deleteBundle(bundle.id);
    toast('捆号已删除', 'success');
    await Promise.all([loadBundles(), loadDetail()]);
  } catch (error) {
    toastError(error);
  }
}

function openImport(): void {
  importFile.value = null;
  importRows.value = [];
  importInfo.value = null;
  importOpen.value = true;
}

async function onFileChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  importFile.value = file;
  importing.value = true;
  try {
    const result = await api.previewBundles(styleId.value, file);
    importRows.value = result.rows;
    importInfo.value = result;
  } catch (error) {
    toastError(error);
    importRows.value = [];
    importInfo.value = null;
  } finally {
    importing.value = false;
  }
}

async function confirmImport(): Promise<void> {
  if (!importInfo.value?.canImport) {
    toast('存在错误行，请修正 Excel 后重新上传', 'warn');
    return;
  }
  importing.value = true;
  try {
    const result = await api.confirmBundles(
      styleId.value,
      importRows.value.map((row) => ({
        bundleNo: row.bundleNo ?? undefined,
        size: row.size ?? undefined,
        quantity: row.quantity,
        remark: row.remark ?? undefined,
      })),
    );
    toast(`成功导入 ${result.imported} 条捆号`, 'success');
    importOpen.value = false;
    await Promise.all([loadBundles(), loadDetail()]);
  } catch (error) {
    toastError(error);
  } finally {
    importing.value = false;
  }
}

async function downloadTemplate(): Promise<void> {
  try {
    await download(api.bundleTemplate(styleId.value), '捆号导入模板.xlsx');
  } catch (error) {
    toastError(error);
  }
}

function toggleAllReports(event: Event): void {
  const checked = (event.target as HTMLInputElement).checked;
  selectedReports.value = checked ? reports.value.filter((row) => row.status === 'pending').map((row) => row.id) : [];
}

async function batchApprove(): Promise<void> {
  if (selectedReports.value.length === 0) {
    toast('请先勾选待审核报工', 'warn');
    return;
  }
  try {
    const result = await api.batchReview(selectedReports.value, 'approve');
    toast(`通过 ${result.successCount} 条${result.failedCount ? `，失败 ${result.failedCount} 条` : ''}`, result.failedCount ? 'warn' : 'success');
    await Promise.all([loadReports(), loadDetail()]);
  } catch (error) {
    toastError(error);
  }
}

async function approveOne(row: ReportRow): Promise<void> {
  try {
    await api.approveReport(row.id);
    toast('审核通过', 'success');
    await Promise.all([loadReports(), loadDetail()]);
  } catch (error) {
    toastError(error);
  }
}

function openReject(row: ReportRow): void {
  rejectTarget.value = row;
  rejectReason.value = '';
  rejectOpen.value = true;
}

async function submitReject(): Promise<void> {
  if (!rejectTarget.value) return;
  if (rejectReason.value.trim().length < 2) {
    toast('请填写驳回原因（至少 2 个字）', 'warn');
    return;
  }
  saving.value = true;
  try {
    await api.rejectReport(rejectTarget.value.id, rejectReason.value.trim());
    toast('已驳回，实际完成人可重新报工', 'success');
    rejectOpen.value = false;
    await Promise.all([loadReports(), loadDetail()]);
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function deleteReport(row: ReportRow): Promise<void> {
  if (!confirmAction(`确认删除该报工？删除后捆号历史标记不会重置。`)) return;
  try {
    await api.deleteReport(row.id);
    toast('报工已删除', 'success');
    await Promise.all([loadReports(), loadDetail()]);
  } catch (error) {
    toastError(error);
  }
}

function openSettle(row: PayrollSummary): void {
  settleTarget.value = row;
  settleForm.paymentMethod = 'cash';
  settleForm.remark = '';
  settleOpen.value = true;
}

async function submitSettle(): Promise<void> {
  if (!settleTarget.value) return;
  saving.value = true;
  try {
    const result = await api.createSettlement({
      employeeId: settleTarget.value.employeeId,
      styleId: styleId.value,
      paymentMethod: settleForm.paymentMethod,
      remark: settleForm.remark.trim() || undefined,
    });
    toast(`结算完成：¥${result.totalAmount}`, 'success');
    if (result.styleSettled) toast('该款全部员工已结算，款式已自动标记为已结算', 'info');
    settleOpen.value = false;
    await Promise.all([loadPayroll(), loadDetail()]);
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function openPayrollDetail(row: PayrollSummary): Promise<void> {
  try {
    payrollDetail.value = await api.payrollDetail(row.employeeId, styleId.value);
    payrollDetailOpen.value = true;
  } catch (error) {
    toastError(error);
  }
}
</script>

<template>
  <div v-if="detail">
    <div class="page-head">
      <div>
        <div class="flex items-center gap-8" style="flex-wrap: wrap">
          <span class="page-title">{{ detail.name }}</span>
          <span class="tag" :class="statusTone(detail.status)">{{ statusText(detail.status) }}</span>
        </div>
        <div class="page-sub">
          <span class="mono">{{ detail.styleNo }}</span> ·
          <span v-if="detail.productionScope === 'all'">全公司可生产</span>
          <span v-else>限定车间：{{ detail.workshops.map((w) => w.name).join('、') || '未设置' }}</span>
          · 创建人 {{ detail.createdBy ?? '-' }}
        </div>
      </div>
      <div class="toolbar">
        <button class="btn" @click="router.push('/styles')">返回列表</button>
        <button
          class="btn"
          :disabled="isArchived"
          :title="isArchived ? '已归档款式只读' : isSettled ? '已结算：仅可修改客户公司 / 件数 / 交期，报价只读' : '编辑款式信息'"
          @click="openEditStyle"
        >
          编辑款式
        </button>
        <button v-if="isProduction" class="btn btn-primary" @click="completeStyle">标记完成</button>
        <button v-if="canArchive" class="btn" @click="archiveStyle">归档</button>
      </div>
    </div>

    <div class="stats mb-12">
      <div class="stat">
        <div class="stat-label">工序数</div>
        <div class="stat-value">{{ detail.processes.length }}</div>
      </div>
      <div class="stat">
        <div class="stat-label">捆号 / 总件数</div>
        <div class="stat-value">{{ detail.stats.bundleCount }} / {{ detail.stats.bundleQuantity }}</div>
      </div>
      <div class="stat">
        <div class="stat-label">待审核报工</div>
        <div class="stat-value">{{ detail.stats.reports.pending ?? 0 }}</div>
      </div>
      <div class="stat">
        <div class="stat-label">已通过报工</div>
        <div class="stat-value">{{ detail.stats.reports.approved ?? 0 }}</div>
      </div>
      <div class="stat">
        <div class="stat-label">参与员工 / 已结算</div>
        <div class="stat-value">{{ detail.stats.employeeCount }} / {{ detail.stats.settlementCount }}</div>
      </div>
      <div class="stat">
        <div class="stat-label">单件工序总价</div>
        <div class="stat-value">¥{{ detail.stats.processTotalPrice }}</div>
      </div>
      <div class="stat">
        <div class="stat-label">未定价工序</div>
        <div class="stat-value" :class="{ neg: detail.stats.unpricedProcessCount > 0 }">
          {{ detail.stats.unpricedProcessCount }}
        </div>
      </div>
    </div>

    <div v-if="detail.stats.unpricedProcessCount > 0" class="alert alert-danger">
      有 {{ detail.stats.unpricedProcessCount }} 道工序未定价：{{ detail.stats.unpricedProcessNames.join('、') }}。
      员工不能报未定价工序，款式完成前必须补录工价（可以为 0）。
    </div>

    <div class="tabs">
      <button class="tab" :class="{ active: tab === 'overview' }" @click="switchTab('overview')">概览</button>
      <button class="tab" :class="{ active: tab === 'processes' }" @click="switchTab('processes')">工序与工价</button>
      <button class="tab" :class="{ active: tab === 'bundles' }" @click="switchTab('bundles')">捆号管理</button>
      <button class="tab" :class="{ active: tab === 'reports' }" @click="switchTab('reports')">报工记录</button>
      <button class="tab" :class="{ active: tab === 'payroll' }" @click="switchTab('payroll')">工资与结算</button>
    </div>

    <!-- 概览 -->
    <div v-if="tab === 'overview'" class="grid-2">
      <div class="card">
        <div class="card-head"><h3>基本信息</h3></div>
        <div class="card-body">
          <div v-if="!basicInfoEnabled" class="alert alert-warn">
            经营信息（客户公司 / 件数 / 报价 / 交期 / 其他成本）暂不可用：需先执行迁移 0004。现有款式、工序与工资功能不受影响。
          </div>
          <dl class="detail-list">
            <dt>款式编号</dt><dd class="mono">{{ detail.styleNo }}</dd>
            <dt>款式名称</dt><dd>{{ detail.name }}</dd>
            <dt>备注</dt><dd>{{ detail.remark || '—' }}</dd>
            <dt>状态</dt><dd>{{ statusText(detail.status) }}</dd>
            <dt>创建时间</dt><dd>{{ formatDateTime(detail.createdAt) }}</dd>
            <dt>完成时间</dt><dd>{{ formatDateTime(detail.completedAt) }}</dd>
            <dt>结算时间</dt><dd>{{ formatDateTime(detail.settledAt) }}</dd>
            <dt>生产范围</dt>
            <dd>{{ detail.productionScope === 'all' ? '全公司员工' : detail.workshops.map((w) => w.name).join('、') }}</dd>
            <dt>客户公司</dt>
            <dd>
              <span v-if="detail.customerName">{{ detail.customerName }}</span>
              <span v-else class="muted">未填写</span>
            </dd>
            <dt>订单件数</dt>
            <dd class="mono">
              <span v-if="detail.orderQuantity !== null">{{ formatQuantity(detail.orderQuantity) }} 件</span>
              <span v-else class="muted">—</span>
            </dd>
            <dt>整件报价</dt>
            <dd class="mono">
              <span v-if="detail.wholeGarmentPrice !== null">¥{{ formatAmount3(detail.wholeGarmentPrice) }}</span>
              <span v-else class="muted">未填写</span>
            </dd>
            <dt>预计交期</dt>
            <dd class="mono">{{ formatIsoDate(detail.expectedDeliveryDate) }}</dd>
          </dl>
          <div class="alert alert-info mt-16" style="margin-bottom: 0">
            同一款式的同一工序始终只有一套当前工价。修改工价只影响未结算工资，已结算工资保持不变。
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>工序工价一览</h3></div>
        <div class="table-scroll">
          <table class="table">
            <thead><tr><th>工序</th><th>分组</th><th class="num">单价</th><th>报工历史</th></tr></thead>
            <tbody>
              <tr v-for="process in detail.processes" :key="process.id">
                <td>{{ process.name }}</td>
                <td class="muted">{{ process.groupName || '—' }}</td>
                <td class="num mono">{{ process.unitPrice ?? '未定价' }}</td>
                <td><span v-if="process.hasReported" class="tag tag-green">有</span><span v-else class="muted">无</span></td>
              </tr>
              <tr v-if="detail.processes.length === 0"><td colspan="4" class="empty">还没有工序</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- 经营参考 + 其他成本（不影响工资） -->
    <div v-if="tab === 'overview'" class="grid-2 mt-16">
      <div class="card">
        <div class="card-head">
          <h3>经营参考（仅供参考，不影响工资）</h3>
        </div>
        <div class="card-body">
          <div class="kv-row">
            <span>整件报价</span>
            <span class="flex items-center gap-8">
              <span class="kv-value" :class="{ muted: detail.wholeGarmentPrice === null }">
                {{ detail.wholeGarmentPrice === null ? '未填写' : `¥${quoteFixedText}` }}
              </span>
              <button
                v-if="detail.wholeGarmentPrice === null && canEditQuote && basicInfoEnabled"
                class="btn-link"
                type="button"
                @click="openEditStyle"
              >
                去填写
              </button>
            </span>
          </div>
          <div class="kv-row">
            <span>工序总价</span>
            <span class="flex items-center gap-8">
              <span class="kv-value">¥{{ processTotalText }}</span>
              <span v-if="detail.stats.unpricedProcessCount > 0" class="tag tag-orange">
                未定价 {{ detail.stats.unpricedProcessCount }} 道
              </span>
            </span>
          </div>
          <div class="kv-row">
            <span>差额（报价 − 工序总价）</span>
            <span class="kv-value" :class="{ neg: quoteDiffText !== null && isNegativeDecimal(quoteDiffText) }">
              {{ quoteDiffText === null ? '—' : `¥${quoteDiffText}` }}
            </span>
          </div>
          <div class="kv-row">
            <span>成本合计（整单）</span>
            <span class="kv-value">
              ¥{{ otherCostTotalText }}
              <span class="hint">（{{ otherCosts.length }} 项）</span>
            </span>
          </div>
          <div class="kv-row">
            <span>整单参考毛利</span>
            <span
              class="kv-value"
              :class="{ neg: referenceMarginTotalText !== null && isNegativeDecimal(referenceMarginTotalText) }"
            >
              {{ referenceMarginTotalText === null ? '—' : `¥${referenceMarginTotalText}` }}
            </span>
          </div>
          <div class="kv-row">
            <span>折合单件毛利</span>
            <span
              class="kv-value"
              :class="{ neg: referenceMarginText !== null && isNegativeDecimal(referenceMarginText) }"
            >
              {{ referenceMarginText === null ? '—' : `¥${referenceMarginText}` }}
              <span v-if="otherCostPerPieceText !== null" class="hint">
                （单件其他成本 ¥{{ otherCostPerPieceText }}）
              </span>
            </span>
          </div>
          <p v-if="detail.wholeGarmentPrice === null" class="hint mt-12">
            报价为空，差额与毛利参考显示「—」。填写整件报价后才能做毛利参考。
          </p>
          <p v-else-if="orderQuantity === null" class="hint mt-12">
            未填订单件数，其他成本无法参与整单核算，毛利参考显示「—」。
            <button v-if="canEditQuote && basicInfoEnabled" class="btn-link" type="button" @click="openEditStyle">
              去填写件数
            </button>
          </p>
          <p v-else-if="referenceMarginTotalText !== null && isNegativeDecimal(referenceMarginTotalText)" class="hint neg mt-12">
            整单毛利为负（报价低于工序+其他成本），请确认是否为让利单。
          </p>
          <p v-if="quoteMissing && canEditQuote && basicInfoEnabled" class="hint mt-12">
            未填写整件报价，无法做毛利参考。
            <button class="btn-link" type="button" @click="openEditStyle">去填写</button>
          </p>
          <p v-if="quoteBelowProcessTotal" class="hint mt-12">
            报价低于工序总价，差额为负值属让利单，不影响工资计算。
          </p>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <h3 class="flex items-center gap-8">
            其他成本
            <span class="tag tag-gray">{{ otherCosts.length }} / {{ OTHER_COST_LIMIT }}</span>
          </h3>
          <button
            class="btn btn-sm btn-primary"
            :disabled="!canEditCosts || !otherCostsEnabled || otherCosts.length >= OTHER_COST_LIMIT"
            @click="openCostCreate"
          >
            新增成本
          </button>
        </div>

        <div v-if="!otherCostsEnabled" class="card-body">
          <div class="alert alert-warn" style="margin-bottom: 0">其他成本暂不可用：需先执行迁移 0004。</div>
        </div>

        <template v-else>
          <div class="table-scroll">
            <table class="table">
              <thead>
                <tr><th>名称</th><th class="num">金额</th><th>操作</th></tr>
              </thead>
              <tbody>
                <tr v-for="(cost, index) in otherCosts" :key="cost.id">
                  <td>{{ cost.name }}</td>
                  <td class="num mono">¥{{ formatAmount3(cost.amount) }}</td>
                  <td>
                    <div class="actions">
                      <button class="btn btn-sm" :disabled="!canEditCosts || index === 0" @click="moveCost(index, -1)">上移</button>
                      <button
                        class="btn btn-sm"
                        :disabled="!canEditCosts || index === otherCosts.length - 1"
                        @click="moveCost(index, 1)"
                      >
                        下移
                      </button>
                      <button class="btn btn-sm" :disabled="!canEditCosts" @click="openCostEdit(cost)">编辑</button>
                      <button class="btn btn-sm btn-danger" :disabled="!canEditCosts" @click="deleteCost(cost)">删除</button>
                    </div>
                  </td>
                </tr>
                <tr v-if="otherCosts.length === 0">
                  <td colspan="3" class="empty">还没有其他成本。可记录面料、辅料、外发加工等，仅用于经营参考。</td>
                </tr>
              </tbody>
              <tfoot v-if="otherCosts.length > 0">
                <tr>
                  <td>成本合计</td>
                  <td class="num mono">¥{{ otherCostTotalText }}</td>
                  <td></td>
                </tr>
              </tfoot>
            </table>
          </div>
          <div class="card-body hint">
            其他成本不写入工资、审核与结算，也不会出现在员工端；单款最多 {{ OTHER_COST_LIMIT }} 条。
            <span v-if="isSettled">已结算款式报价与成本已冻结。</span>
            <span v-else-if="isArchived">已归档款式所有信息只读。</span>
          </div>
        </template>
      </div>
    </div>

    <!-- 工序 -->
    <div v-if="tab === 'processes'" class="card">
      <div class="card-head">
        <h3>工序与工价</h3>
        <div class="toolbar">
          <button class="btn btn-sm" :disabled="!isProduction" @click="processBatchOpen = true; processBatchPreview = null">批量录入</button>
          <button class="btn btn-sm" :disabled="!isProduction" @click="applyTemplate">套用模板</button>
          <button class="btn btn-primary btn-sm" :disabled="!isProduction" @click="openProcess">新增工序</button>
        </div>
      </div>
      <div class="table-scroll">
        <table class="table">
          <thead>
            <tr><th>工序名称</th><th>分组</th><th class="num">当前工价</th><th>报工历史</th><th>操作</th></tr>
          </thead>
          <tbody>
            <tr v-for="process in detail.processes" :key="process.id">
              <td><strong>{{ process.name }}</strong></td>
              <td class="muted">{{ process.groupName || '-' }}</td>
              <td class="num mono">
                {{ process.unitPrice ?? '未定价' }}
                <span v-if="process.priceStatus === 'unpriced'" class="tag tag-red" style="margin-left: 6px">未定价</span>
                <span v-else-if="process.unitPrice === '0.000'" class="tag tag-orange" style="margin-left: 6px">0 元，请确认</span>
              </td>
              <td><span v-if="process.hasReported" class="tag tag-green">已有报工</span><span v-else class="muted">无</span></td>
              <td>
                <div class="actions">
                  <button class="btn btn-sm" :disabled="!canChangePrice" @click="openPrice(process)">{{ process.unitPrice ? '修改工价' : '补录工价' }}</button>
                  <button class="btn btn-sm" :disabled="!isProduction" @click="renameProcess(process)">改名</button>
                  <button class="btn btn-sm" :disabled="!isProduction" @click="assignGroup(process)">分组</button>
                  <button class="btn btn-sm" :disabled="!isProduction" @click="moveProcess(detail.processes.indexOf(process), -1)">上移</button>
                  <button class="btn btn-sm" :disabled="!isProduction" @click="moveProcess(detail.processes.indexOf(process), 1)">下移</button>
                  <button class="btn btn-sm btn-danger" :disabled="!isProduction" @click="deleteProcess(process)">删除</button>
                </div>
              </td>
            </tr>
            <tr v-if="detail.processes.length === 0"><td colspan="5" class="empty">还没有工序，请先新增</td></tr>
          </tbody>
          <tfoot>
            <tr>
              <td colspan="5">
                <div class="summary-row">
                  <span class="summary-item">
                    <span>工序总价</span>
                    <b class="mono">¥{{ processTotalText }}</b>
                  </span>
                  <span class="summary-item">
                    <span>整件报价</span>
                    <b class="mono" :class="{ muted: detail.wholeGarmentPrice === null }">
                      {{ detail.wholeGarmentPrice === null ? '—' : `¥${quoteFixedText}` }}
                    </b>
                  </span>
                  <span class="summary-item">
                    <span>差额</span>
                    <b class="mono" :class="{ neg: quoteDiffText !== null && isNegativeDecimal(quoteDiffText) }">
                      {{ quoteDiffText === null ? '—' : `¥${quoteDiffText}` }}
                    </b>
                  </span>
                  <span class="summary-item">
                    <span>未定价</span>
                    <b class="mono" :class="{ neg: detail.stats.unpricedProcessCount > 0 }">
                      {{ detail.stats.unpricedProcessCount }} 道
                    </b>
                  </span>
                </div>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div class="card-body hint">
        单价支持三位小数（如 0.005）。生产中、已完成未结算的款式可改价；已结算、已归档款式禁止改价。改价只影响未结算工资，已结算金额保持不变。
      </div>
    </div>

    <!-- 捆号 -->
    <div v-if="tab === 'bundles'" class="card">
      <div class="card-head">
        <div class="toolbar">
          <input v-model="bundleQuery.keyword" class="input" placeholder="捆号 / 码数 / 备注" @keyup.enter="loadBundles" />
          <select v-model="bundleQuery.reported" class="select" @change="loadBundles">
            <option value="">全部</option>
            <option value="0">未报工</option>
            <option value="1">已有报工</option>
          </select>
          <button class="btn" @click="loadBundles">查询</button>
        </div>
        <div class="toolbar">
          <button class="btn btn-sm" @click="downloadTemplate">下载模板</button>
          <button class="btn btn-sm" :disabled="!isProduction" @click="openImport">Excel 导入</button>
          <button class="btn btn-sm" :disabled="!isProduction" @click="batchOpen = true">批量新增</button>
          <button class="btn btn-sm btn-primary" :disabled="!isProduction" @click="openBundle">新增捆号</button>
        </div>
      </div>
      <div class="table-scroll">
        <table class="table">
          <thead>
            <tr><th>捆号</th><th>码数</th><th class="num">数量</th><th>备注</th><th>报工历史</th><th>操作</th></tr>
          </thead>
          <tbody>
            <tr v-for="bundle in bundles" :key="bundle.id">
              <td class="mono">{{ bundle.bundleNo }}</td>
              <td>{{ bundle.size || '-' }}</td>
              <td class="num">{{ bundle.quantity }}</td>
              <td class="muted">{{ bundle.remark || '-' }}</td>
              <td>
                <span v-if="bundle.hasReported" class="tag tag-green">已有报工</span>
                <span v-else class="tag tag-gray">未报工</span>
              </td>
              <td>
                <div class="actions">
                  <button class="btn btn-sm" @click="openEditBundle(bundle)">编辑</button>
                  <button class="btn btn-sm btn-danger" :disabled="bundle.hasReported" @click="deleteBundle(bundle)">删除</button>
                </div>
              </td>
            </tr>
            <tr v-if="bundles.length === 0"><td colspan="6" class="empty">还没有捆号</td></tr>
          </tbody>
        </table>
      </div>
      <Pager v-model:page="bundleQuery.page" :page-size="bundleQuery.pageSize" :total="bundleTotal" @update:page="loadBundles" />
    </div>

    <!-- 报工 -->
    <div v-if="tab === 'reports'" class="card">
      <div class="card-head">
        <div class="toolbar">
          <select v-model="reportQuery.status" class="select" @change="loadReports">
            <option value="pending">待审核</option>
            <option value="approved">已通过</option>
            <option value="rejected">已驳回</option>
            <option value="">全部</option>
          </select>
          <button class="btn btn-sm" @click="loadReports">刷新</button>
        </div>
        <button class="btn btn-primary btn-sm" @click="batchApprove">批量通过（{{ selectedReports.length }}）</button>
      </div>
      <div class="table-scroll">
        <table class="table">
          <thead>
            <tr>
              <th style="width: 36px"><input type="checkbox" @change="toggleAllReports" /></th>
              <th>工序</th>
              <th>捆号</th>
              <th>员工</th>
              <th>来源</th>
              <th>报工时间</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in reports" :key="row.id">
              <td><input v-model="selectedReports" type="checkbox" :value="row.id" :disabled="row.status !== 'pending'" /></td>
              <td><strong>{{ row.process.name }}</strong><div class="hint">{{ row.process.unitPrice ? `¥${row.process.unitPrice}/件` : '未定价' }}</div></td>
              <td class="mono">{{ row.bundle.bundleNo }} <span class="hint">（{{ row.bundle.quantity }} 件）</span></td>
              <td>{{ row.employee.name }}<div class="hint">{{ row.employee.employeeNo }}</div></td>
              <td>{{ statusText(row.source) }}</td>
              <td class="hint">{{ formatDateTime(row.reportedAt) }}</td>
              <td>
                <span class="tag" :class="statusTone(row.status)">{{ statusText(row.status) }}</span>
                <div v-if="row.rejectReason" class="hint">{{ row.rejectReason }}</div>
              </td>
              <td>
                <div class="actions">
                  <template v-if="row.status === 'pending'">
                    <button class="btn btn-sm btn-primary" @click="approveOne(row)">通过</button>
                    <button class="btn btn-sm" @click="openReject(row)">驳回</button>
                  </template>
                  <button class="btn btn-sm btn-danger" @click="deleteReport(row)">删除</button>
                </div>
              </td>
            </tr>
            <tr v-if="reports.length === 0"><td colspan="8" class="empty">没有符合条件的报工</td></tr>
          </tbody>
        </table>
      </div>
      <Pager v-model:page="reportQuery.page" :page-size="reportQuery.pageSize" :total="reportTotal" @update:page="loadReports" />
    </div>

    <!-- 工资 -->
    <div v-if="tab === 'payroll'" class="card">
      <div class="card-head">
        <h3>员工工资（按当前工价计算）</h3>
        <div class="toolbar">
          <input v-model="payrollKeyword" class="input" placeholder="姓名 / 编号" @keyup.enter="loadPayroll" />
          <button class="btn btn-sm" @click="loadPayroll">查询</button>
        </div>
      </div>
      <div class="table-scroll">
        <table class="table">
          <thead>
            <tr><th>员工</th><th class="num">计件数量</th><th class="num">应发金额</th><th>结算状态</th><th class="num">系统结算金额</th><th class="num">差额</th><th>操作</th></tr>
          </thead>
          <tbody>
            <tr v-for="row in payroll" :key="row.employeeId">
              <td><strong>{{ row.name }}</strong><div class="hint">{{ row.employeeNo }}</div></td>
              <td class="num">{{ row.quantity }}</td>
              <td class="num mono"><strong>{{ money(row.amount) }}</strong></td>
              <td>
                <span v-if="row.settled" class="tag tag-green">已结算</span>
                <span v-else class="tag tag-orange">待结算</span>
                <div v-if="row.settledAt" class="hint">{{ formatDateTime(row.settledAt) }}</div>
              </td>
              <td class="num mono">{{ row.settledAmount ? money(row.settledAmount) : '-' }}</td>
              <td class="num mono">{{ row.difference ?? '-' }}</td>
              <td>
                <div class="actions">
                  <button class="btn btn-sm" @click="openPayrollDetail(row)">明细</button>
                  <button v-if="!row.settled" class="btn btn-sm btn-primary" @click="openSettle(row)">结算</button>
                  <router-link v-else-if="row.settlementId" class="btn btn-sm" :to="`/settlements/${row.settlementId}`">结算单</router-link>
                </div>
              </td>
            </tr>
            <tr v-if="payroll.length === 0"><td colspan="7" class="empty">暂无已审核通过的报工</td></tr>
          </tbody>
        </table>
      </div>
      <div class="card-body hint">
        结算单位是「员工 + 款式」，只统计审核通过的报工，金额由后端使用 Decimal 精确计算。
      </div>
    </div>

    <!-- 改价 -->
    <Modal v-if="priceOpen && priceTarget" :title="`修改工价 · ${priceTarget.name}`" @close="priceOpen = false">
      <div v-if="(detail?.stats.settlementCount ?? 0) > 0" class="alert alert-warn">
        该款已有结算记录。修改工价后，未结算工资按新工价计算，已结算工资保持不变。本期不提供结算修正和差额补发。
      </div>
      <div class="field">
        <label>当前工价</label>
        <div class="mono">{{ priceTarget.unitPrice }}</div>
      </div>
      <div class="field">
        <label>新工价（元 / 件，最多三位小数）</label>
        <input v-model="priceForm.unitPrice" class="input mono" inputmode="decimal" />
      </div>
      <div class="field">
        <label>修改原因（可选）</label>
        <input v-model="priceForm.reason" class="input" maxlength="200" />
      </div>
      <template #footer>
        <button class="btn" @click="priceOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="submitPrice">确认修改</button>
      </template>
    </Modal>

    <Modal v-if="editOpen" title="编辑款式" wide @close="editOpen = false">
      <div v-if="isSettled" class="alert alert-warn">
        款式已结算：仅可修改客户公司、订单件数、预计交付日期；名称、备注、生产范围与整件报价只读。报价与成本修改会被拒绝（STYLE_PRICE_FROZEN）。
      </div>
      <div v-if="!basicInfoEnabled" class="alert alert-warn">
        需先执行迁移 0004 才能保存经营信息；本次保存只更新名称、备注与生产范围。
      </div>

      <div class="grid-2">
        <div class="field">
          <label>款式名称</label>
          <input v-model="editForm.name" class="input" maxlength="100" :disabled="!canEditBaseInfo" />
        </div>
        <div class="field">
          <label>备注</label>
          <input v-model="editForm.remark" class="input" maxlength="200" :disabled="!canEditBaseInfo" />
        </div>
      </div>

      <div class="field">
        <label>生产范围</label>
        <div class="flex gap-12">
          <label class="check">
            <input v-model="editForm.productionScope" type="radio" value="all" :disabled="!canEditBaseInfo" /> 全公司
          </label>
          <label class="check">
            <input v-model="editForm.productionScope" type="radio" value="workshops" :disabled="!canEditBaseInfo" /> 指定车间
          </label>
        </div>
      </div>
      <div v-if="editForm.productionScope === 'workshops'" class="field">
        <label>车间</label>
        <div class="flex gap-12" style="flex-wrap: wrap">
          <label v-for="workshop in allWorkshops" :key="workshop.id" class="check">
            <input
              type="checkbox"
              :checked="editForm.workshopIds.includes(workshop.id)"
              :disabled="!canEditBaseInfo"
              @change="toggleEditWorkshop(workshop.id)"
            />
            {{ workshop.name }}
          </label>
        </div>
      </div>

      <h4 style="margin: 4px 0 10px">经营信息</h4>
      <div class="grid-2">
        <div class="field">
          <label>客户公司</label>
          <input
            v-model="editForm.customerName"
            class="input"
            maxlength="50"
            placeholder="留空=未填写"
            :disabled="!canEditDescriptive || !basicInfoEnabled"
          />
        </div>
        <div class="field">
          <label>订单件数</label>
          <input
            v-model="editForm.orderQuantity"
            class="input mono"
            inputmode="numeric"
            placeholder="留空=未填写"
            :disabled="!canEditDescriptive || !basicInfoEnabled"
          />
        </div>
        <div class="field">
          <label>整件报价（元 / 件）</label>
          <input
            v-model="editForm.wholeGarmentPrice"
            class="input mono"
            inputmode="decimal"
            placeholder="最多三位小数，留空=未填写"
            :disabled="!canEditQuote || !basicInfoEnabled"
          />
        </div>
        <div class="field">
          <label>预计交付日期</label>
          <input
            v-model="editForm.expectedDeliveryDate"
            class="input mono"
            type="date"
            :disabled="!canEditDescriptive || !basicInfoEnabled"
          />
        </div>
      </div>
      <p v-if="isSettled" class="hint">已结算款式报价只读；如需调整请先与财务确认，本期不提供结算修正。</p>
      <p v-else class="hint">经营信息只用于经营参考，不参与工资计算，员工端不可见。</p>

      <template #footer>
        <button class="btn" :disabled="saving" @click="editOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="saveEditStyle">
          {{ saving ? '提交中…' : '保存' }}
        </button>
      </template>
    </Modal>

    <Modal v-if="costOpen" :title="costTarget ? '编辑其他成本' : '新增其他成本'" @close="costOpen = false">
      <div class="field">
        <label>成本名称（1–30 字，同款不可重名）</label>
        <input v-model="costForm.name" class="input" maxlength="30" placeholder="如：面料、辅料、外发加工" />
      </div>
      <div class="field">
        <label>金额（元，允许 0，最多三位小数）</label>
        <input v-model="costForm.amount" class="input mono" inputmode="decimal" placeholder="0.000" />
      </div>
      <div v-if="costError" class="alert alert-danger" style="margin-bottom: 0">{{ costError }}</div>
      <p class="hint mt-12">
        其他成本仅用于经营参考，不参与工资、审核与结算；单款最多 {{ OTHER_COST_LIMIT }} 条。
      </p>
      <template #footer>
        <button class="btn" :disabled="costSaving" @click="costOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="costSaving" @click="submitCost">
          {{ costSaving ? '提交中…' : '保存' }}
        </button>
      </template>
    </Modal>

    <Modal v-if="processBatchOpen" title="批量录入工序" wide @close="processBatchOpen = false">
      <div class="field">
        <label>一行一道工序；行尾数字作为单价，没有数字表示未定价</label>
        <textarea v-model="processBatchText" class="textarea mono" rows="8" placeholder="平车 0.150&#10;上领 0.250&#10;上袖&#10;锁边 0.080" />
      </div>
      <button class="btn btn-sm mb-12" @click="previewProcessBatch">解析预览</button>
      <template v-if="processBatchPreview">
        <div class="mb-12">
          <span class="tag tag-blue">共 {{ processBatchPreview.total }} 道</span>
          <span class="tag tag-orange" style="margin-left: 6px">未定价 {{ processBatchPreview.unpricedCount }}</span>
          <span v-if="processBatchPreview.errors.length" class="tag tag-red" style="margin-left: 6px">
            {{ processBatchPreview.errors.length }} 个错误
          </span>
        </div>
        <div class="table-scroll">
          <table class="table">
            <thead><tr><th>行号</th><th>工序</th><th class="num">单价</th></tr></thead>
            <tbody>
              <tr v-for="item in processBatchPreview.items" :key="item.lineNo">
                <td>{{ item.lineNo }}</td>
                <td>{{ item.name }}</td>
                <td class="num mono">{{ item.unitPrice ?? '未定价' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-for="err in processBatchPreview.errors" :key="`${err.lineNo}-${err.message}`" class="error-text">
          第 {{ err.lineNo }} 行：{{ err.message }}
        </div>
      </template>
      <template #footer>
        <button class="btn" @click="processBatchOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="saving || !processBatchPreview?.canSave" @click="saveProcessBatch">确认保存</button>
      </template>
    </Modal>

    <Modal v-if="processOpen" title="新增工序" @close="processOpen = false">
      <div class="field">
        <label>工序名称</label>
        <input v-model="processForm.name" class="input" maxlength="100" />
      </div>
      <div class="field">
        <label>单价（元 / 件）</label>
        <input v-model="processForm.unitPrice" class="input mono" inputmode="decimal" placeholder="留空=未定价" />
      </div>
      <template #footer>
        <button class="btn" @click="processOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="submitProcess">保存</button>
      </template>
    </Modal>

    <Modal v-if="bundleOpen" title="新增捆号" @close="bundleOpen = false">
      <div class="field">
        <label>码数 / 尺码（可选）</label>
        <input v-model="bundleForm.size" class="input" maxlength="30" />
      </div>
      <div class="field">
        <label>数量（必须大于 0）</label>
        <input v-model.number="bundleForm.quantity" class="input" type="number" min="1" />
      </div>
      <div class="field">
        <label>备注（可选）</label>
        <input v-model="bundleForm.remark" class="input" maxlength="200" />
      </div>
      <template #footer>
        <button class="btn" @click="bundleOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="submitBundle">保存</button>
      </template>
    </Modal>

    <Modal v-if="batchOpen" title="批量新增捆号" wide @close="batchOpen = false">
      <div class="field">
        <label>每行一个码数，后面每个数字是一捆的数量</label>
        <textarea v-model="batchText" class="textarea mono" rows="8" placeholder="180# 10 20 30 30&#10;165# 15 15 20&#10;S 20 30" />
        <span class="hint">示例会生成 4+3+2=9 捆；编号从历史最大编号继续，删除后不复用。</span>
      </div>
      <button class="btn btn-sm mb-12" @click="previewBatch">解析预览</button>
      <template v-if="batchPreview">
        <div class="mb-12">
          <span class="tag tag-blue">共 {{ batchPreview.totalBundles }} 捆</span>
          <span class="tag tag-green" style="margin-left: 6px">共 {{ batchPreview.totalPieces }} 件</span>
          <span v-if="batchPreview.errors.length" class="tag tag-red" style="margin-left: 6px">
            {{ batchPreview.errors.length }} 个错误
          </span>
        </div>
        <div class="table-scroll">
          <table class="table">
            <thead><tr><th>行号</th><th>预计捆号</th><th>码数</th><th class="num">件数</th></tr></thead>
            <tbody>
              <tr v-for="item in batchPreview.items" :key="`${item.lineNo}-${item.proposedBundleNo}`">
                <td>{{ item.lineNo }}</td>
                <td class="mono">#{{ item.proposedBundleNo }}</td>
                <td>{{ item.size || '均码' }}</td>
                <td class="num">{{ item.quantity }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-for="err in batchPreview.errors" :key="`${err.lineNo}-${err.message}`" class="error-text">
          第 {{ err.lineNo }} 行：{{ err.message }}
        </div>
        <p class="hint">{{ batchPreview.notice }}</p>
      </template>
      <template #footer>
        <button class="btn" @click="batchOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="saving || !batchPreview?.canSave" @click="submitBatch">确认保存</button>
      </template>
    </Modal>

    <Modal v-if="importOpen" title="Excel 导入捆号" wide @close="importOpen = false">
      <div class="alert alert-info">
        表头需包含：捆号（可选，留空自动分配）、码数、数量、备注。导入前先预览校验，确认后再写入。
      </div>
      <div class="flex gap-12 items-center mb-12">
        <input type="file" accept=".xlsx,.xls" @change="onFileChange" />
        <button class="btn btn-sm" @click="downloadTemplate">下载模板</button>
      </div>
      <div v-if="importing" class="muted">解析中…</div>
      <template v-if="importInfo">
        <div class="mb-12">
          <span class="tag tag-blue">共 {{ importInfo.total }} 行</span>
          <span class="tag tag-green" style="margin-left: 6px">可导入 {{ importInfo.validCount }}</span>
          <span class="tag tag-red" style="margin-left: 6px">错误 {{ importInfo.invalidCount }}</span>
        </div>
        <div class="table-scroll">
          <table class="table">
            <thead><tr><th>行号</th><th>捆号</th><th>码数</th><th class="num">数量</th><th>备注</th><th>校验</th></tr></thead>
            <tbody>
              <tr v-for="row in importRows" :key="row.lineNo">
                <td class="mono">{{ row.lineNo }}</td>
                <td class="mono">{{ row.bundleNo ?? '自动' }}</td>
                <td>{{ row.size || '-' }}</td>
                <td class="num">{{ row.quantity ?? '-' }}</td>
                <td class="muted">{{ row.remark || '-' }}</td>
                <td>
                  <span v-if="row.valid" class="tag tag-green">通过</span>
                  <span v-else class="tag tag-red">{{ row.errors.join('；') }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
      <template #footer>
        <button class="btn" @click="importOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="importing || !importInfo?.canImport" @click="confirmImport">确认导入</button>
      </template>
    </Modal>

    <Modal v-if="editBundleOpen && editBundleTarget" :title="`编辑捆号 ${editBundleTarget.bundleNo}`" @close="editBundleOpen = false">
      <div v-if="editBundleTarget.hasReported" class="alert alert-warn">该捆号已有报工历史，数量与码数不可修改，只能修改备注。</div>
      <div class="field">
        <label>码数</label>
        <input v-model="editBundleForm.size" class="input" maxlength="30" :disabled="editBundleTarget.hasReported" />
      </div>
      <div class="field">
        <label>数量</label>
        <input v-model.number="editBundleForm.quantity" class="input" type="number" min="1" :disabled="editBundleTarget.hasReported" />
      </div>
      <div class="field">
        <label>备注</label>
        <input v-model="editBundleForm.remark" class="input" maxlength="200" />
      </div>
      <template #footer>
        <button class="btn" @click="editBundleOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="submitEditBundle">保存</button>
      </template>
    </Modal>

    <Modal v-if="rejectOpen && rejectTarget" title="驳回报工" @close="rejectOpen = false">
      <div class="alert alert-info">
        {{ rejectTarget.process.name }} · 捆号 {{ rejectTarget.bundle.bundleNo }} · {{ rejectTarget.employee.name }}
      </div>
      <div class="field">
        <label>驳回原因（必填）</label>
        <textarea v-model="rejectReason" class="textarea" maxlength="200" placeholder="例如：该捆实际由张三完成" />
      </div>
      <template #footer>
        <button class="btn" @click="rejectOpen = false">取消</button>
        <button class="btn btn-danger" :disabled="saving" @click="submitReject">确认驳回</button>
      </template>
    </Modal>

    <Modal v-if="settleOpen && settleTarget" :title="`结算 · ${settleTarget.name}`" @close="settleOpen = false">
      <div class="alert alert-warn">
        结算仅表示已在现场核对并通过现金/转账完成发放，系统不执行实际付款。确认后金额将按当前工价记录。
      </div>
      <dl class="detail-list mb-12">
        <dt>员工</dt><dd>{{ settleTarget.name }}（{{ settleTarget.employeeNo }}）</dd>
        <dt>计件数量</dt><dd>{{ settleTarget.quantity }}</dd>
        <dt>应发金额</dt><dd class="mono"><strong>{{ money(settleTarget.amount) }}</strong></dd>
      </dl>
      <div class="field">
        <label>发放方式</label>
        <select v-model="settleForm.paymentMethod" class="select">
          <option value="cash">现金</option>
          <option value="wechat_transfer">微信转账</option>
          <option value="other">其他</option>
        </select>
      </div>
      <div class="field">
        <label>备注（可选）</label>
        <input v-model="settleForm.remark" class="input" maxlength="200" />
      </div>
      <template #footer>
        <button class="btn" @click="settleOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="submitSettle">确认已发放并登记</button>
      </template>
    </Modal>

    <Modal v-if="payrollDetailOpen && payrollDetail" title="工资明细" wide mask-closable @close="payrollDetailOpen = false">
      <div class="alert alert-info">
        {{ payrollDetail.employee.name }}（{{ payrollDetail.employee.employeeNo }}） · {{ payrollDetail.style.name }} ·
        合计 {{ payrollDetail.totalQuantity }} 件 / <strong>{{ money(payrollDetail.totalAmount) }}</strong>
      </div>
      <h4 style="margin: 4px 0 8px">工序汇总</h4>
      <div class="table-scroll">
        <table class="table">
          <thead><tr><th>工序</th><th class="num">数量</th><th class="num">单价</th><th class="num">金额</th></tr></thead>
          <tbody>
            <tr v-for="process in payrollDetail.processes" :key="process.styleProcessId">
              <td>{{ process.processName }}</td>
              <td class="num">{{ process.quantity }}</td>
              <td class="num mono">{{ process.unitPrice ?? '未定价' }}</td>
              <td class="num mono">{{ process.amount }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <h4 style="margin: 18px 0 8px">报工明细</h4>
      <div class="table-scroll">
        <table class="table">
          <thead><tr><th>工序</th><th>捆号</th><th>码数</th><th class="num">数量</th><th class="num">单价</th><th class="num">金额</th><th>报工时间</th></tr></thead>
          <tbody>
            <tr v-for="report in payrollDetail.reports" :key="report.reportId">
              <td>{{ report.processName }}</td>
              <td class="mono">{{ report.bundleNo }}</td>
              <td>{{ report.size || '-' }}</td>
              <td class="num">{{ report.quantity }}</td>
              <td class="num mono">{{ report.unitPrice }}</td>
              <td class="num mono">{{ report.amount }}</td>
              <td class="hint">{{ formatDateTime(report.reportedAt) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="payrollDetail.settlement" class="alert alert-warn mt-16">
        已结算金额 ¥{{ payrollDetail.settlement.totalAmount }}，与当前工价计算金额差额 ¥{{ payrollDetail.settlement.difference }}。
      </div>
    </Modal>
  </div>

  <div v-else-if="loading" class="empty">加载中…</div>
  <div v-else class="empty">款式不存在或无权访问</div>
</template>

<style scoped>
.check { display: inline-flex; gap: 6px; align-items: center; font-size: 14px; }
</style>

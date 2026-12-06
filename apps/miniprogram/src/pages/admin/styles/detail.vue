<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';

import { api } from '../../../api';
import BottomSheet from '../../../components/BottomSheet.vue';
import type {
  BundleStatusData,
  ProcessGroup,
  StyleDetail,
  StyleFeatures,
  StyleOtherCost,
  WorkshopRow,
} from '../../../types';
import { guard } from '../../../utils/auth';
import { formatMoney, sumAmounts } from '../../../utils/money';
import { confirm, prompt, statusText, toast, toastError, toneClass } from '../../../utils/request';

/**
 * 款式详情：基本信息（含其他成本 + 经营参考）/ 工序工价 / 捆号 / 员工工资。
 * 所有弹窗统一 BottomSheet；status 规则：archived 全只读、settled 仅描述三字段可改。
 */
type Tab = 'basic' | 'processes' | 'bundles' | 'payroll' | 'reports';

const styleId = ref('');
const detail = ref<StyleDetail | null>(null);
const features = ref<StyleFeatures>({
  basicInfoEnabled: false,
  otherCostsEnabled: false,
});
const tab = ref<Tab>('basic');
const loading = ref(false);
const errorText = ref('');
const saving = ref(false);

const workshops = ref<WorkshopRow[]>([]);
const groups = ref<ProcessGroup[]>([]);
const templates = ref<Array<{ id: string; name: string }>>([]);

const editBasicOpen = ref(false);
const editBasicForm = reactive({
  customerName: '',
  orderQuantity: '',
  wholeGarmentPrice: '',
  expectedDeliveryDate: '',
});

const editProfileOpen = ref(false);
const editProfileForm = reactive({
  name: '',
  remark: '',
  productionScope: 'all' as 'all' | 'workshops',
  workshopIds: [] as string[],
});

const costOpen = ref(false);
const costEditingId = ref<string | null>(null);
const costForm = reactive({ name: '', amount: '' });

const processOpen = ref(false);
const processForm = reactive({ name: '', unitPrice: '' });

/** 只有真正改过内容才做「放弃填写」确认 */
const editBasicDirty = computed(() => {
  if (!detail.value) return false;
  return (
    editBasicForm.customerName !== (detail.value.customerName ?? '') ||
    editBasicForm.orderQuantity !==
      (detail.value.orderQuantity === null ? '' : String(detail.value.orderQuantity)) ||
    editBasicForm.wholeGarmentPrice !== (detail.value.wholeGarmentPrice ?? '') ||
    editBasicForm.expectedDeliveryDate !== (detail.value.expectedDeliveryDate ?? '')
  );
});

const editProfileDirty = computed(() => {
  if (!detail.value) return false;
  const originalWorkshopIds = detail.value.workshops.map((item) => item.id).sort().join(',');
  return (
    editProfileForm.name !== detail.value.name ||
    editProfileForm.remark !== (detail.value.remark ?? '') ||
    editProfileForm.productionScope !== detail.value.productionScope ||
    [...editProfileForm.workshopIds].sort().join(',') !== originalWorkshopIds
  );
});

const batchOpen = ref(false);
const batchText = ref('');
const batchPreview = ref<{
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
} | null>(null);

const bundleStatus = ref<BundleStatusData | null>(null);
const bundleLoading = ref(false);

const payroll = ref<
  Array<{
    employeeId: string;
    employeeNo: string;
    name: string;
    quantity: number;
    amount: string;
    settled: boolean;
    settledAmount: string | null;
  }>
>([]);
const payrollLoading = ref(false);

/** 本款报工（与审核页同源接口，仅做单条处理，不批量） */
const reports = ref<
  Array<{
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
  }>
>([]);
const reportStatus = ref<'pending' | 'approved' | 'rejected'>('pending');
const reportsLoading = ref(false);
const reportsError = ref('');

const status = computed(() => detail.value?.status ?? 'production');
const isProduction = computed(() => status.value === 'production');
const isArchived = computed(() => status.value === 'archived');
const isSettled = computed(() => status.value === 'settled');
const canChangePrice = computed(
  () => status.value === 'production' || status.value === 'completed',
);
const canArchive = computed(() => status.value === 'settled');
const canEditBasic = computed(() => !isArchived.value);
const canEditPrice = computed(() => !isSettled.value && !isArchived.value);
const canEditCosts = computed(
  () => status.value === 'production' || status.value === 'completed',
);
const unpriced = computed(() => detail.value?.stats.unpricedProcessCount ?? 0);
const otherCosts = computed<StyleOtherCost[]>(() => detail.value?.otherCosts ?? []);
const otherCostTotal = computed(() => detail.value?.otherCostTotal ?? '0.000');
const quote = computed(() => detail.value?.wholeGarmentPrice ?? null);
const quoteDiff = computed(() => detail.value?.quoteDiff ?? null);
/** 单件口径毛利（后端已按件数摊分其他成本） */
const referenceMargin = computed(() => detail.value?.referenceMargin ?? null);
/** 整单参考毛利 = 单件 × 件数 */
const referenceMarginTotal = computed(() => detail.value?.referenceMarginTotal ?? null);
const otherCostPerPiece = computed(() => detail.value?.otherCostPerPiece ?? null);
const orderQuantity = computed(() => detail.value?.orderQuantity ?? null);
const processTotal = computed(() => detail.value?.stats.processTotalPrice ?? '0.000');
const payrollTotal = computed(() =>
  sumAmounts(payroll.value.map((row) => (row.settled ? (row.settledAmount ?? row.amount) : row.amount))),
);

onLoad((options) => {
  styleId.value = String(options?.id ?? '');
});

onShow(() => {
  if (!guard('admin')) return;
  if (!styleId.value) return;
  void loadAll();
});

async function loadAll(): Promise<void> {
  loading.value = !detail.value;
  errorText.value = '';
  try {
    const [style, workshopList, groupList, templateList, capability] = await Promise.all([
      api.styleDetail(styleId.value),
      api.workshops(),
      api.processGroups().catch(() => []),
      api.templates(),
      api.styleFeatures(),
    ]);
    detail.value = style;
    workshops.value = workshopList;
    groups.value = groupList;
    templates.value = templateList;
    features.value = capability;
    if (tab.value === 'bundles') await loadBundleStatus();
    if (tab.value === 'payroll') await loadPayroll();
    if (tab.value === 'reports') await loadReports();
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

async function switchTab(next: Tab): Promise<void> {
  tab.value = next;
  if (next === 'bundles') await loadBundleStatus();
  if (next === 'payroll') await loadPayroll();
  if (next === 'reports') await loadReports();
}

function isNegative(value: string | null): boolean {
  return value !== null && value.trim().startsWith('-');
}

// ---------------------------------------------------------------------------
// 经营信息（4 字段）
// ---------------------------------------------------------------------------
function openEditBasic(): void {
  if (!detail.value) return;
  editBasicForm.customerName = detail.value.customerName ?? '';
  editBasicForm.orderQuantity =
    detail.value.orderQuantity === null ? '' : String(detail.value.orderQuantity);
  editBasicForm.wholeGarmentPrice = detail.value.wholeGarmentPrice ?? '';
  editBasicForm.expectedDeliveryDate = detail.value.expectedDeliveryDate ?? '';
  editBasicOpen.value = true;
}

async function saveEditBasic(): Promise<void> {
  if (isArchived.value) {
    toast('款式已归档，所有信息只读');
    return;
  }
  if (editBasicForm.customerName.trim().length > 50) {
    toast('客户公司最多 50 个字');
    return;
  }
  const quantityText = editBasicForm.orderQuantity.trim();
  if (quantityText) {
    const quantity = Number(quantityText);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999999) {
      toast('订单件数需为 1-999999 的整数');
      return;
    }
  }
  const priceText = editBasicForm.wholeGarmentPrice.trim();
  if (priceText && !/^\d{1,6}(\.\d{1,3})?$/.test(priceText)) {
    toast('整件报价需在 0 ~ 999999.999 之间且最多三位小数');
    return;
  }
  const dateText = editBasicForm.expectedDeliveryDate.trim();
  if (dateText && !/^\d{4}-\d{2}-\d{2}$/.test(dateText)) {
    toast('预计交付日期格式需为 YYYY-MM-DD');
    return;
  }

  saving.value = true;
  try {
    await api.updateStyle(styleId.value, {
      customerName: editBasicForm.customerName.trim() || null,
      orderQuantity: quantityText ? Number(quantityText) : null,
      // 已结算时后端冻结报价，不提交该字段
      ...(isSettled.value ? {} : { wholeGarmentPrice: priceText || null }),
      expectedDeliveryDate: dateText || null,
    });
    toast('经营信息已更新', 'success');
    editBasicOpen.value = false;
    await loadAll();
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

// ---------------------------------------------------------------------------
// 名称 / 备注 / 生产范围
// ---------------------------------------------------------------------------
function openEditProfile(): void {
  if (!detail.value) return;
  editProfileForm.name = detail.value.name;
  editProfileForm.remark = detail.value.remark ?? '';
  editProfileForm.productionScope = detail.value.productionScope;
  editProfileForm.workshopIds = detail.value.workshops.map((item) => item.id);
  editProfileOpen.value = true;
}

function toggleWorkshop(id: string): void {
  const index = editProfileForm.workshopIds.indexOf(id);
  if (index >= 0) editProfileForm.workshopIds.splice(index, 1);
  else editProfileForm.workshopIds.push(id);
}

async function saveEditProfile(): Promise<void> {
  if (!editProfileForm.name.trim()) {
    toast('请填写款式名称');
    return;
  }
  if (editProfileForm.productionScope === 'workshops' && editProfileForm.workshopIds.length === 0) {
    toast('请选择至少一个车间');
    return;
  }
  saving.value = true;
  try {
    await api.updateStyle(styleId.value, {
      name: editProfileForm.name.trim(),
      remark: editProfileForm.remark.trim(),
      // 已结算不能改生产范围（后端 STYLE_NOT_PRODUCTION）
      ...(isProduction.value
        ? {
            productionScope: editProfileForm.productionScope,
            workshopIds: editProfileForm.workshopIds,
          }
        : {}),
    });
    toast('款式已更新', 'success');
    editProfileOpen.value = false;
    await loadAll();
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

// ---------------------------------------------------------------------------
// 其他成本
// ---------------------------------------------------------------------------
function openCosts(): void {
  costEditingId.value = null;
  costForm.name = '';
  costForm.amount = '';
  costOpen.value = true;
}

function editCost(cost: StyleOtherCost): void {
  costEditingId.value = cost.id;
  costForm.name = cost.name;
  costForm.amount = cost.amount;
}

function resetCostForm(): void {
  costEditingId.value = null;
  costForm.name = '';
  costForm.amount = '';
}

async function saveCost(): Promise<void> {
  if (!canEditCosts.value) {
    toast('当前状态不允许修改其他成本');
    return;
  }
  const name = costForm.name.trim();
  const amount = costForm.amount.trim() || '0';
  if (!name) {
    toast('请填写成本名称');
    return;
  }
  if (name.length > 30) {
    toast('成本名称最多 30 个字');
    return;
  }
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(amount)) {
    toast('金额需在 0 ~ 999999.999 之间且最多三位小数');
    return;
  }

  saving.value = true;
  try {
    if (costEditingId.value) {
      await api.updateOtherCost(styleId.value, costEditingId.value, { name, amount });
      toast('成本已更新', 'success');
    } else {
      await api.createOtherCost(styleId.value, { name, amount });
      toast('成本已添加', 'success');
    }
    resetCostForm();
    await loadAll();
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function removeCost(cost: StyleOtherCost): Promise<void> {
  const ok = await confirm(`删除成本「${cost.name}」（¥${formatMoney(cost.amount)}）？`, '删除');
  if (!ok) return;
  try {
    await api.deleteOtherCost(styleId.value, cost.id);
    toast('成本已删除', 'success');
    await loadAll();
  } catch (error) {
    toastError(error);
  }
}

async function moveCost(index: number, direction: -1 | 1): Promise<void> {
  const list = [...otherCosts.value];
  const target = index + direction;
  if (target < 0 || target >= list.length) return;
  [list[index], list[target]] = [list[target], list[index]];
  try {
    await Promise.all(
      list.map((cost, order) =>
        api.updateOtherCost(styleId.value, cost.id, { sortOrder: (order + 1) * 10 }),
      ),
    );
    await loadAll();
  } catch (error) {
    toastError(error);
  }
}

// ---------------------------------------------------------------------------
// 工序
// ---------------------------------------------------------------------------
function openProcess(): void {
  processForm.name = '';
  processForm.unitPrice = '';
  processOpen.value = true;
}

async function saveProcess(): Promise<void> {
  if (!processForm.name.trim()) {
    toast('请填写工序名称');
    return;
  }
  saving.value = true;
  try {
    const result = await api.createStyleProcess(styleId.value, {
      name: processForm.name.trim(),
      unitPrice: processForm.unitPrice.trim() || null,
    });
    toast(result.warning || '工序已新增', result.warning ? 'none' : 'success');
    processOpen.value = false;
    await loadAll();
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function previewBatch(): Promise<void> {
  if (!batchText.value.trim()) {
    toast('请粘贴工序文本');
    return;
  }
  try {
    batchPreview.value = await api.processPreview(styleId.value, batchText.value);
    if (batchPreview.value.errors.length > 0) {
      toast(`有 ${batchPreview.value.errors.length} 行需要修正`);
    }
  } catch (error) {
    toastError(error);
  }
}

async function saveBatch(): Promise<void> {
  if (!batchPreview.value?.canSave) {
    toast('请先解析并修正错误');
    return;
  }
  saving.value = true;
  try {
    const result = await api.processBatchSave(
      styleId.value,
      batchPreview.value.items.map((item) => ({
        name: item.name,
        unitPrice: item.unitPrice,
      })),
    );
    toast(result.message, 'success');
    batchOpen.value = false;
    batchText.value = '';
    batchPreview.value = null;
    await loadAll();
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function changePrice(process: StyleDetail['processes'][number]): Promise<void> {
  if (!canChangePrice.value) {
    toast('已结算或已归档的款式不允许改价');
    return;
  }
  const input = await prompt(
    `修改「${process.name}」工价（元/件，最多三位小数）`,
    process.unitPrice ?? '',
  );
  if (input === null) return;
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(input.trim())) {
    toast('工价最多三位小数且不能为负数');
    return;
  }
  try {
    const result = await api.changeProcessPrice(process.id, input.trim());
    toast(result.message, 'success');
    if (result.warning) toast(result.warning);
    await loadAll();
  } catch (error) {
    toastError(error);
  }
}

async function renameProcess(process: StyleDetail['processes'][number]): Promise<void> {
  const input = await prompt('修改工序名称', process.name);
  if (input === null || !input.trim() || input.trim() === process.name) return;
  try {
    await api.updateStyleProcess(process.id, { name: input.trim() });
    toast('工序名称已更新', 'success');
    await loadAll();
  } catch (error) {
    toastError(error);
  }
}

async function assignGroup(process: StyleDetail['processes'][number]): Promise<void> {
  if (groups.value.length === 0) {
    const create = await prompt('还没有工序分组，输入分组名称创建', '缝纫');
    if (create === null || !create.trim()) return;
    try {
      await api.createProcessGroup(create.trim());
      toast('分组已创建', 'success');
      await loadAll();
    } catch (error) {
      toastError(error);
    }
    return;
  }

  const labels = ['取消分组', ...groups.value.map((item) => item.name)];
  uni.showActionSheet({
    itemList: labels,
    success: async (result) => {
      const group = result.tapIndex === 0 ? null : groups.value[result.tapIndex - 1];
      try {
        await api.assignProcessGroup(process.id, group?.id ?? null);
        toast('工序分组已更新', 'success');
        await loadAll();
      } catch (error) {
        toastError(error);
      }
    },
  });
}

async function reorder(index: number, direction: -1 | 1): Promise<void> {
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
    toast('顺序已更新', 'success');
    await loadAll();
  } catch (error) {
    toastError(error);
  }
}

async function applyTemplate(): Promise<void> {
  if (templates.value.length === 0) {
    toast('暂无工序模板');
    return;
  }
  uni.showActionSheet({
    itemList: templates.value.map((item) => item.name),
    success: async (result) => {
      const template = templates.value[result.tapIndex];
      try {
        const res = await api.applyProcessTemplate(styleId.value, template.id);
        toast(res.message, 'success');
        await loadAll();
      } catch (error) {
        toastError(error);
      }
    },
  });
}

async function deleteProcess(process: StyleDetail['processes'][number]): Promise<void> {
  const ok = await confirm(`删除工序「${process.name}」？有报工历史的工序不能删除。`, '删除');
  if (!ok) return;
  try {
    await api.deleteStyleProcess(process.id);
    toast('工序已删除', 'success');
    await loadAll();
  } catch (error) {
    toastError(error);
  }
}

// ---------------------------------------------------------------------------
// 状态流转 / 捆号 / 工资
// ---------------------------------------------------------------------------
async function complete(): Promise<void> {
  const ok = await confirm(
    '标记完成前必须处理完待审核报工、待处理争议，并补齐所有未定价工序。是否继续？',
    '标记完成',
  );
  if (!ok) return;
  try {
    const result = await api.completeStyle(styleId.value);
    toast(result.message, 'success');
    await loadAll();
  } catch (error) {
    toastError(error);
  }
}

async function archive(): Promise<void> {
  const ok = await confirm('归档后该款式全部只读，不可再修改。是否继续？', '归档');
  if (!ok) return;
  try {
    const result = await api.archiveStyle(styleId.value);
    toast(result.message, 'success');
    await loadAll();
  } catch (error) {
    toastError(error);
  }
}

async function loadBundleStatus(): Promise<void> {
  bundleLoading.value = true;
  try {
    bundleStatus.value = await api.bundleStatus(styleId.value);
  } catch (error) {
    toastError(error);
  } finally {
    bundleLoading.value = false;
  }
}

async function loadPayroll(): Promise<void> {
  payrollLoading.value = true;
  try {
    payroll.value = await api.payrollByStyle(styleId.value);
  } catch (error) {
    toastError(error);
  } finally {
    payrollLoading.value = false;
  }
}

function openBundles(): void {
  uni.navigateTo({ url: `/pages/admin/bundles/index?styleId=${styleId.value}` });
}

// ---------------------------------------------------------------------------
// 本款报工（单条通过/驳回/删除，与审核页共用接口）
// ---------------------------------------------------------------------------
async function loadReports(): Promise<void> {
  reportsLoading.value = true;
  reportsError.value = '';
  try {
    const result = await api.adminReports({
      styleId: styleId.value,
      status: reportStatus.value,
      pageSize: 50,
    });
    reports.value = result.items;
  } catch (error) {
    reportsError.value = error instanceof Error ? error.message : '加载失败';
  } finally {
    reportsLoading.value = false;
  }
}

function switchReportStatus(next: 'pending' | 'approved' | 'rejected'): void {
  reportStatus.value = next;
  void loadReports();
}

async function approveReport(id: string): Promise<void> {
  const ok = await confirm('确认通过这条报工？通过后计入工资。', '通过');
  if (!ok) return;
  try {
    await api.batchReview([id], 'approve');
    toast('已通过', 'success');
    await Promise.all([loadReports(), loadAll()]);
  } catch (error) {
    toastError(error);
  }
}

async function rejectReport(id: string): Promise<void> {
  const reason = await prompt('驳回原因（必填，至少 2 个字）', '');
  if (reason === null) return;
  if (reason.trim().length < 2) {
    toast('驳回原因至少 2 个字');
    return;
  }
  try {
    await api.batchReview([id], 'reject', reason.trim());
    toast('已驳回', 'success');
    await Promise.all([loadReports(), loadAll()]);
  } catch (error) {
    toastError(error);
  }
}

/** 已结算/已归档的款式不允许删除报工（与后端口径一致） */
const reportDeleteBlocked = computed(
  () => status.value === 'settled' || status.value === 'archived',
);

async function deleteReport(id: string): Promise<void> {
  if (reportDeleteBlocked.value) {
    toast('款式已结算或已归档，报工不能删除');
    return;
  }
  const ok = await confirm('确认删除该报工？删除后不可恢复。', '删除');
  if (!ok) return;
  try {
    await api.deleteReport(id);
    toast('报工已删除', 'success');
    await Promise.all([loadReports(), loadAll()]);
  } catch (error) {
    toastError(error);
  }
}

function openSettlement(): void {
  uni.navigateTo({ url: `/pages/admin/settlement?styleId=${styleId.value}` });
}

function openReview(): void {
  uni.navigateTo({ url: '/pages/admin/review' });
}

function deliveryText(value: string | null): string {
  return value || '—';
}

function quantityText(value: number | null): string {
  return value === null || value === undefined ? '—' : `${value} 件`;
}

function priceText(value: string | null): string {
  return value === null ? '未填写' : `¥${formatMoney(value)}`;
}
</script>

<template>
  <view v-if="detail" class="page">
    <!-- 头部 -->
    <view class="head">
      <view class="head-main">
        <view class="row" style="gap: 12rpx">
          <text class="title">{{ detail.name }}</text>
          <text class="tag" :class="toneClass(detail.status)">{{ statusText(detail.status) }}</text>
        </view>
        <view class="muted small style-no">{{ detail.styleNo }}</view>
      </view>
      <view class="head-actions">
        <button v-if="isProduction" class="btn primary sm" @click="complete">完成</button>
        <button v-if="canArchive" class="btn sm" @click="archive">归档</button>
      </view>
    </view>

    <!-- 统计 -->
    <view class="stats">
      <view class="stat-box">
        <view class="stat-label">工序数</view>
        <view class="stat-value">{{ detail.processes.length }}</view>
      </view>
      <view class="stat-box">
        <view class="stat-label">捆号数</view>
        <view class="stat-value">{{ detail.stats.bundleCount }}</view>
      </view>
      <view class="stat-box">
        <view class="stat-label">工序总价</view>
        <view class="stat-value small-value">¥{{ formatMoney(processTotal) }}</view>
      </view>
      <view class="stat-box">
        <view class="stat-label">未定价</view>
        <view class="stat-value" :class="{ danger: unpriced > 0 }">{{ unpriced }}</view>
      </view>
    </view>

    <view v-if="unpriced > 0" class="alert danger">
      有 {{ unpriced }} 道工序未定价：{{ detail.stats.unpricedProcessNames.join('、') }}。完成前必须补录工价（可以为 0），未定价工序不可报工。
    </view>

    <view v-if="isArchived" class="alert warn">款式已归档，所有信息只读。</view>
    <view v-else-if="isSettled" class="alert warn">
      款式已结算：客户公司/订单件数/交期仍可修改，整件报价与其他成本已冻结。
    </view>

    <view class="tabs">
      <view class="tab" :class="{ active: tab === 'basic' }" @click="switchTab('basic')">基本信息</view>
      <view class="tab" :class="{ active: tab === 'processes' }" @click="switchTab('processes')">工序工价</view>
      <view class="tab" :class="{ active: tab === 'bundles' }" @click="switchTab('bundles')">捆号</view>
      <view class="tab" :class="{ active: tab === 'payroll' }" @click="switchTab('payroll')">员工工资</view>
      <view class="tab" :class="{ active: tab === 'reports' }" @click="switchTab('reports')">报工</view>
    </view>

    <!-- ============ 基本信息 ============ -->
    <view v-if="tab === 'basic'">
      <view v-if="!features.basicInfoEnabled" class="alert warn">
        当前数据库尚未执行迁移 0004，经营信息仅可查看（为空），暂不能保存。请联系技术负责人执行迁移。
      </view>

      <view class="card">
        <view class="row between">
          <view class="card-title" style="margin: 0">经营信息</view>
          <view class="row" style="gap: 16rpx">
            <text class="link" :class="{ disabled: !canEditBasic || !features.basicInfoEnabled }" @click="canEditBasic && features.basicInfoEnabled && openEditBasic()">编辑</text>
            <text class="link" :class="{ disabled: isArchived }" @click="!isArchived && openEditProfile()">名称/范围</text>
          </view>
        </view>

        <view class="kv">
          <view class="kv-item">
            <view class="stat-label">客户公司</view>
            <view class="kv-value" :class="{ empty: !detail.customerName }">
              {{ detail.customerName || '未填写' }}
            </view>
          </view>
          <view class="kv-item">
            <view class="stat-label">订单件数</view>
            <view class="kv-value">{{ quantityText(detail.orderQuantity) }}</view>
          </view>
          <view class="kv-item">
            <view class="stat-label">整件报价</view>
            <view class="kv-value" :class="{ empty: !detail.wholeGarmentPrice }">
              {{ priceText(detail.wholeGarmentPrice) }}
            </view>
          </view>
          <view class="kv-item">
            <view class="stat-label">预计交付</view>
            <view class="kv-value" :class="{ empty: !detail.expectedDeliveryDate }">
              {{ deliveryText(detail.expectedDeliveryDate) }}
            </view>
          </view>
        </view>

        <view class="divider"></view>
        <view class="kv-row">
          <text class="muted">生产范围</text>
          <text class="value-text">
            {{ detail.productionScope === 'all' ? '全公司' : detail.workshops.map((w) => w.name).join('、') }}
          </text>
        </view>
        <view class="kv-row">
          <text class="muted">备注</text>
          <text class="value-text">{{ detail.remark || '—' }}</text>
        </view>
      </view>

      <!-- 其他成本 -->
      <view class="card">
        <view class="row between">
          <view class="card-title" style="margin: 0">其他成本</view>
          <text
            class="link"
            :class="{ disabled: !canEditCosts || !features.otherCostsEnabled }"
            @click="canEditCosts && features.otherCostsEnabled && openCosts()"
          >
            管理
          </text>
        </view>
        <view class="muted small hint">独立成本记录，仅供参考，不参与工资/结算/审核。</view>

        <view v-if="!features.otherCostsEnabled" class="alert warn" style="margin-top: 16rpx">
          当前数据库尚未执行迁移 0004，其他成本暂不可用。
        </view>

        <view v-else-if="otherCosts.length === 0" class="empty-state small-empty">还没有其他成本</view>

        <view v-else>
          <view v-for="cost in otherCosts" :key="cost.id" class="cost-row">
            <text class="cost-name">{{ cost.name }}</text>
            <text class="cost-amount">¥{{ formatMoney(cost.amount) }}</text>
          </view>
          <view class="cost-total">
            <text class="muted">成本合计</text>
            <text class="amount">¥{{ formatMoney(otherCostTotal) }}</text>
          </view>
        </view>
      </view>

      <!-- 经营参考 -->
      <view class="card">
        <view class="card-title">经营参考</view>
        <view class="muted small hint">经营参考（仅供参考，不影响工资）</view>
        <view class="reference">
          <view class="ref-row">
            <text class="muted">整件报价</text>
            <text class="ref-value" :class="{ empty: quote === null }">
              {{ quote === null ? '—' : `¥${formatMoney(quote)}` }}
            </text>
          </view>
          <view class="ref-row">
            <text class="muted">工序总价</text>
            <text class="ref-value">¥{{ formatMoney(processTotal) }}</text>
          </view>
          <view class="ref-row">
            <text class="muted">差额（报价 − 工序总价）</text>
            <text class="ref-value" :class="{ danger: isNegative(quoteDiff), empty: quoteDiff === null }">
              {{ quoteDiff === null ? '—' : `¥${formatMoney(quoteDiff)}` }}
            </text>
          </view>
          <view class="ref-row">
            <text class="muted">成本合计（整单）</text>
            <text class="ref-value">¥{{ formatMoney(otherCostTotal) }}</text>
          </view>
          <view class="ref-row">
            <text class="muted">整单参考毛利</text>
            <text
              class="ref-value"
              :class="{ danger: isNegative(referenceMarginTotal), empty: referenceMarginTotal === null }"
            >
              {{ referenceMarginTotal === null ? '—' : `¥${formatMoney(referenceMarginTotal)}` }}
            </text>
          </view>
          <view class="ref-row">
            <text class="muted">折合单件毛利</text>
            <text
              class="ref-value"
              :class="{ danger: isNegative(referenceMargin), empty: referenceMargin === null }"
            >
              {{ referenceMargin === null ? '—' : `¥${formatMoney(referenceMargin)}` }}
            </text>
          </view>
          <view v-if="otherCostPerPiece !== null" class="ref-row">
            <text class="muted">折合单件其他成本</text>
            <text class="ref-value">¥{{ formatMoney(otherCostPerPiece) }}</text>
          </view>
        </view>
        <view v-if="quote === null" class="muted small hint">
          未填写整件报价，无法做毛利参考。
        </view>
        <view v-else-if="orderQuantity === null" class="muted small hint">
          未填订单件数，其他成本无法参与整单核算，毛利参考显示「—」。
        </view>
      </view>

      <view class="card">
        <view class="card-title">快捷操作</view>
        <view class="form-actions">
          <button class="btn sm" @click="openBundles">管理捆号</button>
          <button class="btn sm" @click="openSettlement">去结算</button>
          <button class="btn sm" @click="openReview">审核报工</button>
        </view>
        <view class="muted small hint">
          参与员工 {{ detail.stats.employeeCount }} 人 · 已结算 {{ detail.stats.settlementCount }} 笔
        </view>
      </view>
    </view>

    <!-- ============ 工序工价 ============ -->
    <view v-if="tab === 'processes'">
      <view class="card summary-card">
        <view class="summary-grid">
          <view>
            <view class="stat-label">已定价总价</view>
            <view class="summary-value">¥{{ formatMoney(processTotal) }}</view>
          </view>
          <view>
            <view class="stat-label">未定价</view>
            <view class="summary-value" :class="{ danger: unpriced > 0 }">{{ unpriced }} 道</view>
          </view>
          <view>
            <view class="stat-label">整件报价</view>
            <view class="summary-value">{{ quote === null ? '—' : `¥${formatMoney(quote)}` }}</view>
          </view>
          <view>
            <view class="stat-label">差额</view>
            <view class="summary-value" :class="{ danger: isNegative(quoteDiff) }">
              {{ quoteDiff === null ? '—' : `¥${formatMoney(quoteDiff)}` }}
            </view>
          </view>
        </view>
      </view>

      <view class="toolbar">
        <button class="btn primary sm" :disabled="!isProduction" @click="openProcess">+ 单条工序</button>
        <button
          class="btn sm"
          :disabled="!isProduction"
          @click="batchOpen = true; batchPreview = null"
        >
          批量录入
        </button>
        <!-- <button class="btn sm" :disabled="!isProduction" @click="applyTemplate">套用模板</button> -->
      </view>

      <view v-if="detail && detail.processes.length === 0" class="empty-state">
        还没有工序，先单条添加或批量粘贴录入
      </view>

      <view v-for="(process, index) in detail ? detail.processes : []" :key="process.id" class="card process-card">
        <view class="row between">
          <view>
            <view class="process-name">{{ process.name }}</view>
            <view class="muted small">{{ process.groupName || '未分组' }}</view>
          </view>
          <view class="right">
            <text v-if="process.priceStatus === 'unpriced'" class="tag tag-danger">未定价</text>
            <text v-else-if="process.priceStatus === 'zero'" class="tag tag-warning">0 元</text>
            <text v-else class="price">¥{{ process.unitPrice }}</text>
            <view class="muted small report-flag">
              {{ process.hasReported ? '有报工历史' : '无报工' }}
            </view>
          </view>
        </view>
        <view class="actions">
          <button class="btn sm" :disabled="!canChangePrice" @click="changePrice(process)">
            {{ process.unitPrice ? '改价' : '补价' }}
          </button>
          <button class="btn sm" :disabled="!isProduction" @click="renameProcess(process)">改名</button>
          <!-- <button class="btn sm" :disabled="!isProduction" @click="assignGroup(process)">分组</button> -->
          <!-- <button class="btn sm" :disabled="!isProduction || index === 0" @click="reorder(index, -1)">
            上移
          </button>
          <button
            class="btn sm"
            :disabled="!isProduction || index === detail.processes.length - 1"
            @click="reorder(index, 1)"
          >
            下移
          </button> -->
          <button class="btn sm danger" :disabled="!isProduction" @click="deleteProcess(process)">
            删除
          </button>
        </view>
      </view>
    </view>

    <!-- ============ 捆号 ============ -->
    <view v-if="tab === 'bundles'">
      <view class="toolbar between">
        <text class="muted small">共 {{ bundleStatus?.bundles.length ?? 0 }} 捆</text>
        <button class="btn primary sm" :disabled="isArchived" @click="openBundles">
          新增 / 批量录入
        </button>
      </view>

      <view v-if="bundleLoading" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
      <view v-else-if="(bundleStatus?.bundles.length ?? 0) === 0" class="empty-state">
        还没有捆号，录入后员工才能报工
      </view>

      <view v-for="bundle in bundleStatus?.bundles ?? []" :key="bundle.id" class="card bundle-card">
        <view class="row between">
          <text class="bundle-no">#{{ bundle.bundleNo }}</text>
          <text class="muted small">{{ bundle.size || '均码' }} · {{ bundle.quantity }} 件</text>
        </view>
        <view class="chips">
          <!-- <text
            v-for="report in bundle.reports"
            :key="report.styleProcessId"
            class="chip"
            :class="{ active: report.status === 'approved', reported: report.status === 'pending' }"
          >
            {{ report.processName }}：{{ report.employeeName || '未报' }}
          </text> -->
        </view>
      </view>
    </view>

    <!-- ============ 员工工资 ============ -->
    <view v-if="tab === 'payroll'">
      <view class="toolbar between">
        <view>
          <view class="muted small">按当前工价计算；已结算显示登记金额</view>
          <view class="amount-text">合计 ¥{{ formatMoney(payrollTotal) }}</view>
        </view>
        <view class="row" style="gap: 12rpx">
          <button class="btn sm" @click="openReview">审核</button>
          <button class="btn primary sm" :disabled="isArchived" @click="openSettlement">去结算</button>
        </view>
      </view>

      <view v-if="payrollLoading" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
      <view v-else-if="payroll.length === 0" class="empty-state">暂无已通过报工</view>

      <view v-for="row in payroll" :key="row.employeeId" class="card payroll-card">
        <view class="row between">
          <view>
            <view class="process-name">{{ row.name }}</view>
            <view class="muted small">{{ row.employeeNo }} · {{ row.quantity }} 件</view>
          </view>
          <view class="right">
            <view class="price">¥{{ formatMoney(row.amount) }}</view>
            <text class="tag" :class="row.settled ? 'tag-success' : 'tag-warning'">
              {{ row.settled ? `已结算 ¥${formatMoney(row.settledAmount)}` : '未结算' }}
            </text>
          </view>
        </view>
      </view>
    </view>

    <!-- ============ 报工 ============ -->
    <view v-if="tab === 'reports'">
      <view class="tabs report-tabs">
        <view
          class="tab"
          :class="{ active: reportStatus === 'pending' }"
          @click="switchReportStatus('pending')"
        >
          待审核
        </view>
        <view
          class="tab"
          :class="{ active: reportStatus === 'approved' }"
          @click="switchReportStatus('approved')"
        >
          已通过
        </view>
        <view
          class="tab"
          :class="{ active: reportStatus === 'rejected' }"
          @click="switchReportStatus('rejected')"
        >
          已驳回
        </view>
      </view>

      <view class="row between report-head">
        <text class="muted small">
          共 {{ reports.length }} 条{{ reportDeleteBlocked ? ' · 已结算/归档不可删除' : '' }}
        </text>
        <text class="link" @click="openReview">去审核页 ›</text>
      </view>

      <view v-if="reportsLoading" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>

      <view v-else-if="reportsError" class="error-state">
        <view class="error-text">{{ reportsError }}</view>
        <button class="btn primary" @click="loadReports">重新加载</button>
      </view>

      <view v-else-if="reports.length === 0" class="empty-state">
        当前筛选下没有报工记录
      </view>

      <view v-for="report in reports" :key="report.id" class="card report-card">
        <view class="row between">
          <view class="report-title">
            {{ report.process.name }} · 捆号 {{ report.bundle.bundleNo }}
          </view>
          <text class="tag" :class="toneClass(report.status)">{{ statusText(report.status) }}</text>
        </view>
        <view class="muted small report-meta">
          {{ report.employee.name }}（{{ report.employee.employeeNo }}） ·
          {{ report.bundle.quantity }} 件<text v-if="report.bundle.size"> · {{ report.bundle.size }}</text>
        </view>
        <view v-if="report.operatorRemark" class="muted small report-meta">
          代报备注：{{ report.operatorRemark }}
        </view>
        <view v-if="report.rejectReason" class="alert danger report-reject">
          驳回原因：{{ report.rejectReason }}
        </view>

        <view class="actions">
          <button
            v-if="report.status === 'pending'"
            class="btn primary sm"
            :disabled="reportsLoading"
            @click="approveReport(report.id)"
          >
            通过
          </button>
          <button
            v-if="report.status === 'pending'"
            class="btn sm"
            :disabled="reportsLoading"
            @click="rejectReport(report.id)"
          >
            驳回
          </button>
          <button
            class="btn sm danger"
            :disabled="reportDeleteBlocked || reportsLoading"
            @click="deleteReport(report.id)"
          >
            删除
          </button>
        </view>
      </view>
    </view>

    <!-- ============ 弹窗：经营信息 ============ -->
    <BottomSheet v-model:show="editBasicOpen" title="编辑经营信息" :dirty="editBasicDirty" max-height="78vh" show-footer>
      <view class="field">
        <view class="field-label">客户公司</view>
        <input v-model="editBasicForm.customerName" class="input" maxlength="50" placeholder="下单公司名称" />
      </view>
      <view class="field">
        <view class="field-label">订单件数</view>
        <input v-model="editBasicForm.orderQuantity" class="input" type="number" placeholder="1-999999" />
      </view>
      <view class="field">
        <view class="field-label">整件报价（元）{{ isSettled ? '· 已结算冻结' : '' }}</view>
        <input
          v-model="editBasicForm.wholeGarmentPrice"
          class="input"
          type="digit"
          :disabled="isSettled"
          placeholder="最多三位小数"
        />
      </view>
      <view class="field">
        <view class="field-label">预计交付日期</view>
        <picker
          mode="date"
          :value="editBasicForm.expectedDeliveryDate || '2026-01-01'"
          @change="editBasicForm.expectedDeliveryDate = String($event.detail.value)"
        >
          <view class="picker-box" :class="{ placeholder: !editBasicForm.expectedDeliveryDate }">
            <text class="picker-value">
              {{ editBasicForm.expectedDeliveryDate || '选择日期（YYYY-MM-DD）' }}
            </text>
            <text class="picker-arrow">›</text>
          </view>
        </picker>
        <text v-if="editBasicForm.expectedDeliveryDate" class="link clear-link" @click="editBasicForm.expectedDeliveryDate = ''">
          清除日期
        </text>
      </view>
      <view class="muted small hint">留空表示清除该项；仅供参考，不影响工资。</view>

      <template #footer>
        <view class="form-actions">
          <button class="btn ghost" @click="editBasicOpen = false">取消</button>
          <button class="btn primary" :disabled="saving" @click="saveEditBasic">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </view>
      </template>
    </BottomSheet>

    <!-- ============ 弹窗：名称与生产范围 ============ -->
    <BottomSheet v-model:show="editProfileOpen" title="编辑名称与生产范围" :dirty="editProfileDirty" max-height="78vh" show-footer>
      <view class="field">
        <view class="field-label">名称</view>
        <input v-model="editProfileForm.name" class="input" maxlength="100" />
      </view>
      <view class="field">
        <view class="field-label">备注</view>
        <input v-model="editProfileForm.remark" class="input" maxlength="200" />
      </view>
      <view class="field">
        <view class="field-label">生产范围{{ isProduction ? '' : '（非生产中不可调整）' }}</view>
        <view class="row" style="gap: 16rpx">
          <view
            class="chip"
            :class="{ active: editProfileForm.productionScope === 'all' }"
            @click="isProduction && (editProfileForm.productionScope = 'all')"
          >
            全公司
          </view>
          <view
            class="chip"
            :class="{ active: editProfileForm.productionScope === 'workshops' }"
            @click="isProduction && (editProfileForm.productionScope = 'workshops')"
          >
            指定车间
          </view>
        </view>
      </view>
      <view v-if="editProfileForm.productionScope === 'workshops'" class="field">
        <view class="field-label">车间</view>
        <view class="chips">
          <view
            v-for="workshop in workshops"
            :key="workshop.id"
            class="chip"
            :class="{ active: editProfileForm.workshopIds.includes(workshop.id) }"
            @click="isProduction && toggleWorkshop(workshop.id)"
          >
            {{ workshop.name }}
          </view>
        </view>
      </view>

      <template #footer>
        <view class="form-actions">
          <button class="btn ghost" @click="editProfileOpen = false">取消</button>
          <button class="btn primary" :disabled="saving" @click="saveEditProfile">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </view>
      </template>
    </BottomSheet>

    <!-- ============ 弹窗：其他成本管理 ============ -->
    <BottomSheet v-model:show="costOpen" title="其他成本" :dirty="!!costForm.name || !!costForm.amount" max-height="80vh" show-footer>
      <view v-if="!features.otherCostsEnabled" class="alert warn">
        当前数据库尚未执行迁移 0004，其他成本不可用。
      </view>
      <template v-else>
        <view class="muted small hint">单款最多 20 条；名称不可重复；仅供参考，不影响工资。</view>

        <view v-if="otherCosts.length === 0" class="empty-state small-empty">还没有其他成本</view>
        <view v-for="(cost, index) in otherCosts" :key="cost.id" class="cost-manage-row">
          <view class="cost-main">
            <view class="cost-name">{{ cost.name }}</view>
            <view class="muted small">¥{{ formatMoney(cost.amount) }}</view>
          </view>
          <view class="cost-actions">
            <text
              class="mini-link"
              :class="{ disabled: !canEditCosts || index === 0 }"
              @click="canEditCosts && index > 0 && moveCost(index, -1)"
            >
              上移
            </text>
            <text
              class="mini-link"
              :class="{ disabled: !canEditCosts || index === otherCosts.length - 1 }"
              @click="canEditCosts && index < otherCosts.length - 1 && moveCost(index, 1)"
            >
              下移
            </text>
            <text class="mini-link" :class="{ disabled: !canEditCosts }" @click="canEditCosts && editCost(cost)">编辑</text>
            <text class="mini-link danger-text" :class="{ disabled: !canEditCosts }" @click="canEditCosts && removeCost(cost)">删除</text>
          </view>
        </view>

        <view class="cost-total">
          <text class="muted">成本合计</text>
          <text class="amount">¥{{ formatMoney(otherCostTotal) }}</text>
        </view>

        <view class="divider"></view>
        <view class="section-title">
          {{ costEditingId ? '编辑成本' : '新增成本' }}
        </view>
        <view class="field">
          <view class="field-label">名称（1-30 字）</view>
          <input v-model="costForm.name" class="input" maxlength="30" placeholder="例如 线材" />
        </view>
        <view class="field">
          <view class="field-label">金额（元，可为 0）</view>
          <input v-model="costForm.amount" class="input" type="digit" placeholder="例如 12.500" />
        </view>
        <view v-if="costEditingId" class="link clear-link" @click="resetCostForm">取消编辑</view>
      </template>

      <template #footer>
        <view class="form-actions">
          <button class="btn ghost" @click="costOpen = false">关闭</button>
          <button
            class="btn primary"
            :disabled="saving || !canEditCosts || !features.otherCostsEnabled"
            @click="saveCost"
          >
            {{ saving ? '保存中…' : costEditingId ? '保存修改' : '添加成本' }}
          </button>
        </view>
      </template>
    </BottomSheet>

    <!-- ============ 弹窗：单条工序 ============ -->
    <BottomSheet v-model:show="processOpen" title="新增工序" :dirty="!!processForm.name || !!processForm.unitPrice" max-height="60vh" show-footer>
      <view class="field">
        <view class="field-label">工序名称</view>
        <input v-model="processForm.name" class="input" maxlength="100" />
      </view>
      <view class="field">
        <view class="field-label">单价（留空表示未定价）</view>
        <input v-model="processForm.unitPrice" class="input" type="digit" placeholder="例如 0.150；留空=未定价" />
      </view>
      <view class="muted small hint">未定价工序不能报工，也不能把款式标记为完成。</view>

      <template #footer>
        <view class="form-actions end">
          <button class="btn ghost" @click="processOpen = false">取消</button>
          <button class="btn primary" :disabled="saving" @click="saveProcess">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </view>
      </template>
    </BottomSheet>

    <!-- ============ 弹窗：批量工序 ============ -->
    <BottomSheet v-model:show="batchOpen" title="批量录入工序" :dirty="!!batchText" max-height="85vh" show-footer>
      <view class="muted small hint">
        一行一道工序；行尾数字作为单价，没有数字表示未定价。例如：平车 0.150 / 上袖
      </view>
      <textarea
          :adjust-position="false"
        v-model="batchText"
        class="textarea"
        style="margin-top: 16rpx"
        placeholder="平车 0.150&#10;上领 0.250&#10;上袖&#10;锁边 0.080"
      />
      <button class="btn sm" style="margin: 16rpx 0" @click="previewBatch">解析预览</button>

      <view v-if="batchPreview">
        <view class="row between small">
          <text>共 {{ batchPreview.total }} 道</text>
          <text>未定价 {{ batchPreview.unpricedCount }}</text>
        </view>
        <view v-for="item in batchPreview.items" :key="item.lineNo" class="preview-row">
          <text>{{ item.lineNo }}. {{ item.name }}</text>
          <text :class="item.priceStatus === 'unpriced' ? 'danger-text' : ''">
            {{ item.unitPrice ?? '未定价' }}
          </text>
        </view>
        <view
          v-for="err in batchPreview.errors"
          :key="`${err.lineNo}-${err.message}`"
          class="danger-text small"
        >
          第 {{ err.lineNo }} 行：{{ err.message }}
        </view>
      </view>

      <template #footer>
        <view class="form-actions end">
          <button class="btn ghost" @click="batchOpen = false">取消</button>
          <button
            class="btn primary"
            :disabled="saving || !batchPreview?.canSave"
            @click="saveBatch"
          >
            {{ saving ? '保存中…' : '确认保存' }}
          </button>
        </view>
      </template>
    </BottomSheet>
  </view>

  <view v-else-if="loading" class="page">
    <view class="skeleton-card">
      <view class="skeleton skeleton-line w60"></view>
      <view class="skeleton skeleton-line w40"></view>
    </view>
    <view class="skeleton-card">
      <view class="skeleton skeleton-line"></view>
      <view class="skeleton skeleton-line w40"></view>
    </view>
  </view>

  <view v-else class="page">
    <view class="error-state">
      <view class="error-text">{{ errorText || '款式不存在' }}</view>
      <button class="btn primary" @click="loadAll">重新加载</button>
    </view>
  </view>
</template>

<style scoped lang="scss">
@use '../../../styles/tokens' as *;

.page {
  padding-bottom: 60rpx;
}

.head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 18rpx;
}

.head-main {
  flex: 1;
  min-width: 0;
}

.title {
  font-size: 38rpx;
  font-weight: 700;
}

.style-no {
  margin-top: 6rpx;
  font-variant-numeric: tabular-nums;
}

.head-actions {
  display: flex;
  gap: 12rpx;
}

.stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 12rpx;
  margin-bottom: 18rpx;
}

.stats .stat-box {
  padding: 18rpx 10rpx;
  text-align: center;
}

.stats .stat-value {
  font-size: 32rpx;
  margin-top: 4rpx;
}

.small-value {
  font-size: 26rpx !important;
}

.danger {
  color: $c-danger;
}

.kv {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12rpx 20rpx;
  margin-top: 16rpx;
  padding: 16rpx 20rpx;
  background: #f7f9f8;
  border-radius: $radius-tag;
}

.kv-value {
  font-size: $font-sub;
  margin-top: 4rpx;
}

.kv-value.empty {
  color: $c-text-sub;
}

.value-text {
  font-size: $font-sub;
  max-width: 60%;
  text-align: right;
}

.hint {
  margin-top: 8rpx;
}

.link {
  color: $c-primary;
  font-size: $font-sub;
}

.link.disabled,
.mini-link.disabled {
  color: $c-text-sub;
  opacity: 0.6;
}

.clear-link {
  display: inline-block;
  margin-top: 10rpx;
}

.cost-row {
  display: flex;
  justify-content: space-between;
  padding: 16rpx 0;
  border-bottom: 1rpx solid $c-border;
  font-size: $font-sub;
}

.cost-name {
  font-size: $font-sub;
  color: $c-text;
}

.cost-amount {
  font-variant-numeric: tabular-nums;
}

.cost-total {
  display: flex;
  justify-content: space-between;
  padding-top: 16rpx;
  font-size: $font-sub;
}

.cost-manage-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16rpx 0;
  border-bottom: 1rpx solid $c-border;
}

.cost-main {
  flex: 1;
  min-width: 0;
}

.cost-actions {
  display: flex;
  gap: 16rpx;
}

.mini-link {
  color: $c-primary;
  font-size: $font-tag;
}

.danger-text {
  color: $c-danger;
}

.reference {
  margin-top: 12rpx;
}

.ref-row {
  display: flex;
  justify-content: space-between;
  padding: 12rpx 0;
  font-size: $font-sub;
  border-bottom: 1rpx solid $c-border;
}

.ref-row:last-child {
  border-bottom: none;
}

.ref-value {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.ref-value.empty {
  color: $c-text-sub;
  font-weight: 400;
}

.summary-card {
  padding: 20rpx;
}

.summary-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12rpx 20rpx;
}

.summary-value {
  font-size: $font-body;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  margin-top: 6rpx;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 12rpx;
  margin-bottom: 16rpx;
}

.toolbar.between {
  justify-content: space-between;
}

.process-card,
.bundle-card,
.payroll-card,
.report-card {
  padding: 24rpx;
}

.report-tabs {
  margin-bottom: 12rpx;
}

/* 5 个 tab 时压缩内边距，避免「员工工资」被挤断 */
.tabs .tab {
  padding: 14rpx 6rpx;
}

.report-head {
  margin-bottom: 12rpx;
}

.report-title {
  font-size: $font-body;
  font-weight: 600;
}

.report-meta {
  margin-top: 8rpx;
}

.report-reject {
  margin: 12rpx 0 0;
}

.process-name {
  font-size: $font-body;
  font-weight: 600;
}

.price {
  font-size: 32rpx;
  font-weight: 700;
  color: $c-primary;
}

.report-flag {
  margin-top: 6rpx;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10rpx;
  margin-top: 16rpx;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8rpx;
  margin-top: 12rpx;
}

.chip.reported {
  background: $c-warning-soft;
  color: $c-warning;
}

.bundle-no {
  font-size: 32rpx;
  font-weight: 700;
}

.preview-row {
  display: flex;
  justify-content: space-between;
  padding: 12rpx 0;
  border-bottom: 1rpx solid $c-border;
  font-size: $font-sub;
}

.small-empty {
  padding: 40rpx 0;
}
</style>

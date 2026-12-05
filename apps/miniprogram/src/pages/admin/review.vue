<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import { api } from '../../api';
import AdminNav from '../../components/AdminNav.vue';
import PickerSheet from '../../components/PickerSheet.vue';
import type { AdminEmployee, StyleSummary } from '../../types';
import { guard } from '../../utils/auth';
import { confirm, formatDateTime, prompt, statusText, toast, toastError } from '../../utils/request';

interface ReportRow {
  id: string;
  status: string;
  source: string;
  reportedAt: string;
  rejectReason: string | null;
  operatorRemark: string | null;
  style: { id: string; name: string; styleNo: string };
  process: { id: string; name: string; unitPrice: string | null };
  bundle: { id: string; bundleNo: number; size: string | null; quantity: number };
  employee: { id: string; name: string; employeeNo: string };
}

const ALL = '';

const status = ref<'' | 'pending' | 'approved' | 'rejected'>('pending');
/** rawKeyword 为输入框值，keyword 为防抖后参与查询的值 */
const rawKeyword = ref('');
const keyword = ref('');
const styleId = ref(ALL);
const styleProcessId = ref(ALL);
const employeeId = ref(ALL);
const dateFrom = ref('');
const dateTo = ref('');

const styles = ref<StyleSummary[]>([]);
const processes = ref<Array<{ id: string; name: string }>>([]);
const employees = ref<AdminEmployee[]>([]);
const rows = ref<ReportRow[]>([]);
const selected = ref<string[]>([]);
/** 有未处理质疑的报工 id（红色角标 + 行高亮） */
const disputedReportIds = ref<string[]>([]);
const page = ref(1);
const total = ref(0);
const loading = ref(false);
const loadError = ref('');
const submitting = ref(false);
/** 全公司待审核条数（与当前筛选无关，用于顶部提示与页签徽标） */
const pendingTotal = ref(0);
/** 高级筛选默认收起，优先露出待审列表 */
const filtersOpen = ref(false);

/** 搜索防抖定时器 */
let searchTimer: ReturnType<typeof setTimeout> | null = null;

const selectedStyle = computed(() => styles.value.find((item) => item.id === styleId.value) ?? null);
const selectedProcess = computed(() => processes.value.find((item) => item.id === styleProcessId.value) ?? null);
const selectedEmployee = computed(() => employees.value.find((item) => item.id === employeeId.value) ?? null);

/** 全选只作用于「当前筛选已加载的这批行」 */
const allChecked = computed(() => rows.value.length > 0 && selected.value.length === rows.value.length);
const selectedQuantity = computed(() =>
  rows.value
    .filter((row) => selected.value.includes(row.id))
    .reduce((sum, row) => sum + row.bundle.quantity, 0),
);

const styleItems = computed(() => [
  { id: ALL, label: '全部款式' },
  ...styles.value.map((item) => ({ id: item.id, label: `${item.name}（${item.styleNo}）` })),
]);
const processItems = computed(() => [
  { id: ALL, label: '全部工序' },
  ...processes.value.map((item) => ({
    id: item.id,
    label: item.name,
  })),
]);
const employeeItems = computed(() => [
  { id: ALL, label: '全部员工' },
  ...employees.value.map((item) => ({
    id: item.id,
    label: item.name,
    description: item.employeeNo,
  })),
]);

/** 款式是否已结算：已结算报工不可删除（AC-17 前端拦截说明） */
function styleStatusOf(id: string): string {
  return styles.value.find((item) => item.id === id)?.status ?? '';
}
function isSettledRow(row: ReportRow): boolean {
  return styleStatusOf(row.style.id) === 'settled';
}
function isDisputed(row: ReportRow): boolean {
  return disputedReportIds.value.includes(row.id);
}

onShow(async () => {
  if (!guard('admin')) return;
  await Promise.all([loadBase(), loadDisputes()]);
  await load(true);
});

async function loadBase(): Promise<void> {
  try {
    const [styleResult, employeeResult] = await Promise.all([
      api.adminStyles({ pageSize: 100 }),
      api.adminEmployees({ pageSize: 200 }),
    ]);
    styles.value = styleResult.items;
    employees.value = employeeResult.items;
    if (styleId.value) await loadProcesses(styleId.value);
  } catch (error) {
    toastError(error);
  }
}

async function loadDisputes(): Promise<void> {
  try {
    const result = await api.adminDisputes({ page: 1, pageSize: 100, status: 'pending' });
    disputedReportIds.value = result.items
      .map((item) => item.report?.id ?? '')
      .filter((id) => id !== '');
  } catch {
    // 质疑角标为增强信息，不影响主流程
    disputedReportIds.value = [];
  }
}

async function loadProcesses(id: string): Promise<void> {
  if (!id) {
    processes.value = [];
    return;
  }
  try {
    const result = await api.styleProcesses(id);
    processes.value = result.items;
  } catch (error) {
    processes.value = [];
    toastError(error);
  }
}

async function load(reset = false): Promise<void> {
  if (reset) {
    page.value = 1;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const result = await api.adminReports({
      page: page.value,
      pageSize: 20,
      status: status.value || undefined,
      keyword: keyword.value.trim() || undefined,
      styleId: styleId.value || undefined,
      styleProcessId: styleProcessId.value || undefined,
      employeeId: employeeId.value || undefined,
      dateFrom: dateFrom.value || undefined,
      dateTo: dateTo.value || undefined,
    });
    rows.value = reset ? result.items : [...rows.value, ...result.items];
    total.value = result.total;
    if (reset) selected.value = [];

    // 待审核总量：当前就在待审核且无筛选时直接复用结果，否则单独取一次
    if (status.value === 'pending' && reset && !keyword.value.trim() && !styleId.value && !styleProcessId.value && !employeeId.value && !dateFrom.value && !dateTo.value) {
      pendingTotal.value = result.total;
    } else {
      api
        .adminReports({ page: 1, pageSize: 1, status: 'pending' })
        .then((pending) => {
          pendingTotal.value = pending.total;
        })
        .catch(() => {
          // 顶部计数为增强信息，失败不影响审核
        });
    }
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载报工失败';
    toastError(error);
    if (reset) rows.value = [];
  } finally {
    loading.value = false;
  }
}

async function onStylePick(id: string): Promise<void> {
  styleId.value = id;
  styleProcessId.value = ALL;
  await loadProcesses(id);
  await load(true);
}

async function onProcessPick(id: string): Promise<void> {
  styleProcessId.value = id;
  await load(true);
}

async function onEmployeePick(id: string): Promise<void> {
  employeeId.value = id;
  await load(true);
}

async function onDateChange(field: 'from' | 'to', event: { detail: { value: string } }): Promise<void> {
  if (field === 'from') dateFrom.value = event.detail.value;
  else dateTo.value = event.detail.value;
  await load(true);
}

async function resetFilters(): Promise<void> {
  rawKeyword.value = '';
  keyword.value = '';
  styleId.value = ALL;
  styleProcessId.value = ALL;
  employeeId.value = ALL;
  dateFrom.value = '';
  dateTo.value = '';
  processes.value = [];
  await load(true);
}

/** 实时查询：输入 300ms 后自动加载，不再需要「查询」按钮 */
watch(rawKeyword, (value) => {
  if (searchTimer !== null) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    keyword.value = value.trim();
    void load(true);
    searchTimer = null;
  }, 300);
});

function switchStatus(next: typeof status.value): void {
  status.value = next;
  void load(true);
}

function toggle(id: string): void {
  const index = selected.value.indexOf(id);
  if (index >= 0) selected.value.splice(index, 1);
  else selected.value.push(id);
}

function toggleAll(): void {
  selected.value = allChecked.value ? [] : rows.value.map((item) => item.id);
}

function loadMore(): void {
  if (rows.value.length >= total.value) return;
  page.value += 1;
  void load();
}

async function approve(ids: string[]): Promise<void> {
  if (submitting.value) return;
  if (ids.length === 0) {
    toast('请先勾选报工');
    return;
  }
  if (!(await confirm(`确认通过 ${ids.length} 条报工？`, '批量通过'))) return;
  submitting.value = true;
  try {
    const result = await api.batchReview(ids, 'approve');
    if (result.failedCount > 0) {
      toast(`成功 ${result.successCount} 条，失败 ${result.failedCount} 条：${result.failures[0]?.message ?? ''}`, 'none');
    } else {
      toast(`已通过 ${result.successCount} 条`, 'success');
    }
    await load(true);
  } catch (error) {
    toastError(error);
  } finally {
    submitting.value = false;
  }
}

async function reject(ids: string[]): Promise<void> {
  if (submitting.value) return;
  if (ids.length === 0) {
    toast('请先勾选报工');
    return;
  }
  const reason = await prompt('填写驳回原因（必填）', '例如：该捆由他人完成');
  if (reason === null) return;
  if (reason.trim().length < 2) {
    toast('驳回原因至少 2 个字');
    return;
  }
  submitting.value = true;
  try {
    const result = await api.batchReview(ids, 'reject', reason.trim());
    if (result.failedCount > 0) {
      toast(`成功 ${result.successCount} 条，失败 ${result.failedCount} 条：${result.failures[0]?.message ?? ''}`, 'none');
    } else {
      toast(`已驳回 ${result.successCount} 条`, 'success');
    }
    await load(true);
  } catch (error) {
    toastError(error);
  } finally {
    submitting.value = false;
  }
}

async function remove(row: ReportRow): Promise<void> {
  if (isSettledRow(row)) {
    toast('该款式已结算，报工不可删除');
    return;
  }
  const text = `确认删除报工？\n款式：${row.style.name}（${row.style.styleNo}）\n工序：${row.process.name}\n捆号：#${row.bundle.bundleNo} · ${row.bundle.quantity} 件\n删除后不可恢复，已结算报工不能删除。`;
  if (!(await confirm(text, '确认删除'))) return;
  try {
    await api.deleteReport(row.id);
    toast('报工已删除', 'success');
    await load(true);
  } catch (error) {
    toastError(error);
  }
}
</script>

<template>
  <view class="page with-nav">
    <view class="page-head">
      <view class="page-title">报工审核</view>
      <view class="page-sub">
        <text v-if="pendingTotal > 0" class="pending-strong">待审核 {{ pendingTotal }} 条</text>
        <text v-else>暂无待审核报工</text>
      </view>
    </view>

    <view class="card filters">
      <view class="row" style="gap: 10rpx">
        <input
          v-model="rawKeyword"
          class="input"
          style="flex: 1; min-width: 0"
          placeholder="搜索员工 / 款式"
          confirm-type="search"
        />
        <text v-if="rawKeyword" class="search-clear" @click="rawKeyword = ''">清除</text>
      </view>

      <view class="filter-toggle" @click="filtersOpen = !filtersOpen">
        <text>{{ filtersOpen ? '收起筛选' : '款式 / 工序 / 员工 / 日期筛选' }}</text>
        <text class="filter-arrow" :class="{ open: filtersOpen }">›</text>
      </view>

      <view v-if="filtersOpen" class="filter-grid">
        <PickerSheet
          :model-value="styleId"
          :items="styleItems"
          title="选择款式"
          placeholder="全部款式"
          @update:model-value="onStylePick"
        />
        <PickerSheet
          :model-value="styleProcessId"
          :items="processItems"
          title="选择工序"
          placeholder="全部工序"
          :searchable="processes.length > 6"
          empty-text="先选择款式后可筛选工序"
          @update:model-value="onProcessPick"
        />
        <PickerSheet
          :model-value="employeeId"
          :items="employeeItems"
          title="选择员工"
          placeholder="全部员工"
          @update:model-value="onEmployeePick"
        />
        <view class="date-row">
          <view class="date-cell">
            <picker mode="date" :value="dateFrom" @change="onDateChange('from', $event)">
              <view class="picker-box mini" :class="{ placeholder: !dateFrom }">
                <text class="picker-value">{{ dateFrom || '开始日期' }}</text>
                <text class="picker-arrow">›</text>
              </view>
            </picker>
          </view>
          <view class="date-cell">
            <picker mode="date" :value="dateTo" @change="onDateChange('to', $event)">
              <view class="picker-box mini" :class="{ placeholder: !dateTo }">
                <text class="picker-value">{{ dateTo || '结束日期' }}</text>
                <text class="picker-arrow">›</text>
              </view>
            </picker>
          </view>
        </view>
      </view>

      <view class="row between" style="margin-top: 6rpx">
        <text class="muted small">
          当前筛选共 {{ total }} 条<text v-if="dateFrom || dateTo"> · 已限定日期</text>
        </text>
        <text class="link-text" @click="resetFilters">清除筛选</text>
      </view>
    </view>

    <view class="tabs">
      <view class="tab" :class="{ active: status === 'pending' }" @click="switchStatus('pending')">待审核</view>
      <view class="tab" :class="{ active: status === 'approved' }" @click="switchStatus('approved')">已通过</view>
      <view class="tab" :class="{ active: status === 'rejected' }" @click="switchStatus('rejected')">已驳回</view>
      <view class="tab" :class="{ active: status === '' }" @click="switchStatus('')">全部</view>
    </view>

    <view class="card top-bar">
      <view class="row between">
        <view class="row" @click="toggleAll">
          <view class="checkbox" :class="{ checked: allChecked }">{{ allChecked ? '✓' : '' }}</view>
          <text class="small">全选当前筛选（已加载 {{ rows.length }} / 共 {{ total }} 条）</text>
        </view>
        <text class="muted small">已选 {{ selected.length }} 条</text>
      </view>
    </view>

    <!-- 骨架 -->
    <view v-if="loading && rows.length === 0">
      <view v-for="index in 3" :key="index" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
    </view>
    <!-- 失败 -->
    <view v-else-if="loadError && rows.length === 0" class="error-state">
      <view class="error-text">{{ loadError }}</view>
      <button class="btn ghost sm" @click="load(true)">重试</button>
    </view>
    <!-- 空 -->
    <view v-else-if="rows.length === 0" class="empty-state">
      当前筛选没有报工
      <view class="small" style="margin-top: 12rpx">换一个状态标签或清除筛选试试</view>
    </view>

    <view
      v-for="row in rows"
      :key="row.id"
      class="card report"
      :class="{ disputed: isDisputed(row) }"
    >
      <view class="row between">
        <view class="row" @click="toggle(row.id)">
          <view class="checkbox" :class="{ checked: selected.includes(row.id) }">{{ selected.includes(row.id) ? '✓' : '' }}</view>
          <view class="style-name">{{ row.style.name }}</view>
        </view>
        <view class="row" style="gap: 8rpx">
          <text v-if="isDisputed(row)" class="tag red">质疑</text>
          <view class="tag" :class="row.status === 'pending' ? 'orange' : row.status === 'approved' ? 'green' : 'red'">
            {{ statusText(row.status) }}
          </view>
        </view>
      </view>
      <view class="muted small" style="margin-left: 52rpx">{{ row.style.styleNo }} · {{ statusText(row.source) }}</view>

      <view class="highlight">
        <view class="hi-item">
          <view class="hi-label">工序</view>
          <view class="hi-value">{{ row.process.name }}</view>
          <view class="muted small">{{ row.process.unitPrice ? `¥${row.process.unitPrice}/件` : '未定价' }}</view>
        </view>
        <view class="hi-item">
          <view class="hi-label">捆号</view>
          <view class="hi-value">#{{ row.bundle.bundleNo }}</view>
          <view class="muted small">{{ row.bundle.size || '均码' }} · {{ row.bundle.quantity }} 件</view>
        </view>
        <view class="hi-item">
          <view class="hi-label">员工</view>
          <view class="hi-value">{{ row.employee.name }}</view>
          <view class="muted small">{{ row.employee.employeeNo }}</view>
        </view>
      </view>

      <view class="muted small">{{ formatDateTime(row.reportedAt) }}</view>
      <view v-if="row.rejectReason" class="alert danger" style="margin: 10rpx 0 0">驳回原因：{{ row.rejectReason }}</view>
      <view v-if="row.operatorRemark" class="muted small">代报备注：{{ row.operatorRemark }}</view>

      <view class="row" style="gap: 10rpx; margin-top: 16rpx">
        <template v-if="row.status === 'pending'">
          <button class="btn primary sm" style="flex: 1" :disabled="submitting" @click="approve([row.id])">通过</button>
          <button class="btn danger sm" style="flex: 1" :disabled="submitting" @click="reject([row.id])">驳回</button>
        </template>
        <button
          class="btn danger sm"
          style="flex: 1"
          :disabled="isSettledRow(row)"
          @click="remove(row)"
        >
          {{ isSettledRow(row) ? '已结算不可删除' : '删除' }}
        </button>
      </view>
    </view>

    <view v-if="rows.length < total" class="more" @click="loadMore">{{ loading ? '加载中…' : '加载更多' }}</view>

    <view v-if="selected.length > 0" class="batch-bar">
      <view>
        <view class="muted small">已选 {{ selected.length }} 条 · {{ selectedQuantity }} 件</view>
        <view class="small">通过后进入工资统计</view>
      </view>
      <view class="row" style="gap: 12rpx">
        <button class="btn danger sm" :disabled="submitting" @click="reject(selected)">批量驳回</button>
        <button class="btn primary sm" :disabled="submitting" @click="approve(selected)">
          {{ submitting ? '提交中…' : '批量通过' }}
        </button>
      </view>
    </view>

    <AdminNav active="review" />
  </view>
</template>

<style scoped lang="scss">
@use '../../styles/tokens' as *;

.page {
  padding-bottom: 220rpx;
}

.filters {
  padding: 20rpx;
}

.pending-strong {
  color: $c-warning;
  font-weight: 600;
}

/* 高级筛选折叠入口：一行文字 + 箭头，不占高度 */
.filter-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 16rpx;
  padding: 8rpx 4rpx;
  font-size: $font-tag;
  color: $c-text-sub;
}

.filter-arrow {
  font-size: 28rpx;
  transition: transform 0.15s ease;
}

.filter-arrow.open {
  transform: rotate(90deg);
}

.filter-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12rpx;
  margin-top: 14rpx;
}

/* 栅格子项必须可收缩：否则选中长款式名会把右侧工序控件挤出屏幕 */
.filter-grid > * {
  min-width: 0;
}

.search-clear {
  color: $c-text-sub;
  font-size: $font-tag;
  flex-shrink: 0;
}

.date-row {
  display: flex;
  gap: 10rpx;
}

.date-cell {
  flex: 1;
  min-width: 0;
}

.picker-box.mini {
  width: 100%;
  height: 72rpx;
  font-size: $font-tag;
  padding: 0 16rpx;
  box-sizing: border-box;
}

.top-bar {
  padding: 18rpx 24rpx;
}

.checkbox {
  width: 40rpx;
  height: 40rpx;
  border-radius: 8rpx;
  border: 2rpx solid $c-border;
  margin-right: 14rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: $font-tag;
  color: #ffffff;
  flex-shrink: 0;
  box-sizing: border-box;
}

.checkbox.checked {
  background: $c-primary;
  border-color: $c-primary;
}

.style-name {
  font-size: $font-body;
  font-weight: 700;
}

.highlight {
  display: flex;
  background: $c-bg;
  border-radius: $radius-control;
  padding: 18rpx;
  margin: 16rpx 0;
}

.hi-item {
  flex: 1;
  min-width: 0;
}

.hi-label {
  font-size: 22rpx;
  color: $c-text-sub;
}

.hi-value {
  font-size: $font-body;
  font-weight: 700;
  margin: 4rpx 0;
}

.report.disputed {
  border-left: 6rpx solid $c-danger;
  background: $c-danger-soft;
}

.more {
  text-align: center;
  color: $c-primary;
  font-size: $font-sub;
  padding: 20rpx 0;
}

.link-text {
  color: $c-primary;
  font-size: $font-tag;
}

.batch-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 110rpx;
  background: $c-card;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 18rpx 28rpx;
  border-top: 1rpx solid $c-border;
  box-shadow: $shadow-card;
  z-index: 70;
}
</style>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import BottomNav from '../../components/BottomNav.vue';
import BottomSheet from '../../components/BottomSheet.vue';
import PickerSheet from '../../components/PickerSheet.vue';
import { api } from '../../api';
import type { BundleOption, ProcessOption, ReportableStyle } from '../../types';
import { getProfile, guard } from '../../utils/auth';
import { formatMoney, formatQuantity } from '../../utils/money';
import { confirm, prompt, toast, toastError } from '../../utils/request';

/** 报工页 = 员工端首页：概览 + 搜索 + 可生产款式列表 + 工序/捆号两步选择 */

const profile = getProfile();

interface Overview {
  monthQuantity: number;
  monthAmount: string;
  pendingReports: number;
  unsettledAmount: string;
}

interface PickerItemRow {
  id: string;
  label: string;
  description?: string;
  group?: string | null;
  disabled?: boolean;
  disabledText?: string;
}

const loadingStyles = ref(false);
const stylesError = ref('');
const styles = ref<ReportableStyle[]>([]);

const rawKeyword = ref('');
const keyword = ref('');
let searchTimer: ReturnType<typeof setTimeout> | null = null;
watch(rawKeyword, (value) => {
  if (searchTimer !== null) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    keyword.value = value.trim().toLowerCase();
    searchTimer = null;
  }, 300);
});

const filteredStyles = computed(() => {
  if (!keyword.value) return styles.value;
  return styles.value.filter(
    (style) =>
      style.name.toLowerCase().includes(keyword.value) ||
      style.styleNo.toLowerCase().includes(keyword.value),
  );
});

const overview = ref<Overview | null>(null);
const overviewLoading = ref(false);

const selectedStyle = ref<ReportableStyle | null>(null);
const processes = ref<ProcessOption[]>([]);
const recentProcessIds = ref<string[]>([]);
const processId = ref('');
const processPickerVisible = ref(false);
const loadingOptions = ref(false);

const bundlesSheetVisible = ref(false);
const bundles = ref<BundleOption[]>([]);
const loadingBundles = ref(false);
const bundleKeyword = ref('');
const selectedBundleIds = ref<string[]>([]);
const submitting = ref(false);

const selectedProcess = computed(
  () => processes.value.find((item) => item.id === processId.value) ?? null,
);

const processItems = computed<PickerItemRow[]>(() =>
  processes.value.map((process) => ({
    id: process.id,
    label: process.name,
    description: process.priced ? `¥${process.unitPrice}/件` : '未定价',
    group: process.groupName ?? '未分组',
    disabled: !process.priced,
    disabledText: '未定价',
  })),
);

const processGroups = computed(() => {
  const groups = new Set<string>();
  processes.value.forEach((process) => groups.add(process.groupName ?? '未分组'));
  return Array.from(groups);
});

const filteredBundles = computed(() => {
  const word = bundleKeyword.value.trim().toLowerCase();
  if (!word) return bundles.value;
  return bundles.value.filter(
    (bundle) =>
      String(bundle.bundleNo).includes(word) ||
      (bundle.size ?? '').toLowerCase().includes(word),
  );
});

const availableBundles = computed(() => bundles.value.filter((item) => !item.reported));
/**
 * 当前筛选结果里「还能报」的捆号 —— 全选的作用域。
 * 必须基于 filteredBundles：否则搜了「12」再点全选，会把没显示的捆也一起选上。
 */
const visibleAvailableBundles = computed(() =>
  filteredBundles.value.filter((item) => !item.reported),
);
const selectedBundles = computed(() =>
  bundles.value.filter((item) => selectedBundleIds.value.includes(item.id)),
);
const selectedQuantity = computed(() =>
  selectedBundles.value.reduce((sum, item) => sum + item.quantity, 0),
);
/** 当前可见的可报捆是否已被全部选中（决定「全选 / 取消全选」文案） */
const allVisibleSelected = computed(
  () =>
    visibleAvailableBundles.value.length > 0 &&
    visibleAvailableBundles.value.every((item) => selectedBundleIds.value.includes(item.id)),
);

onShow(() => {
  if (!guard('employee')) return;
  void loadStyles();
  void loadOverview();
});

async function loadStyles(): Promise<void> {
  loadingStyles.value = true;
  stylesError.value = '';
  try {
    styles.value = await api.reportableStyles();
  } catch (error) {
    stylesError.value = error instanceof Error ? error.message : '款式加载失败';
  } finally {
    loadingStyles.value = false;
  }
}

async function loadOverview(): Promise<void> {
  overviewLoading.value = true;
  try {
    const data = await api.myDashboard();
    overview.value = {
      monthQuantity: data.month.quantity,
      monthAmount: data.month.amount,
      pendingReports: data.pendingReports,
      unsettledAmount: data.unsettled.amount,
    };
  } catch {
    // 概览失败不影响报工主流程，保持空态
    overview.value = null;
  } finally {
    overviewLoading.value = false;
  }
}

/** ① 选款式 → 加载工序，直接唤起工序选择器 */
async function openStyle(style: ReportableStyle): Promise<void> {
  selectedStyle.value = style;
  processId.value = '';
  processes.value = [];
  recentProcessIds.value = [];
  loadingOptions.value = true;
  try {
    const result = await api.reportOptions(style.id);
    processes.value = result.processes ?? [];
    recentProcessIds.value = result.recentProcessIds ?? [];
    if (processes.value.length === 0) {
      toast('该款式还没有工序，请联系管理员');
      return;
    }
    processPickerVisible.value = true;
  } catch (error) {
    toastError(error);
  } finally {
    loadingOptions.value = false;
  }
}

/** ② 选工序 → 加载捆号并打开捆号面板 */
async function onProcessPicked(item: { id: string; label: string }): Promise<void> {
  processId.value = item.id;
  await loadBundles();
}

async function loadBundles(): Promise<void> {
  if (!selectedStyle.value || !processId.value) return;

  loadingBundles.value = true;
  selectedBundleIds.value = [];
  bundleKeyword.value = '';
  try {
    const result = await api.reportOptions(selectedStyle.value.id, processId.value);
    bundles.value = result.bundles ?? [];
    bundlesSheetVisible.value = true;
  } catch (error) {
    toastError(error);
  } finally {
    loadingBundles.value = false;
  }
}

function reopenProcessPicker(): void {
  bundlesSheetVisible.value = false;
  processPickerVisible.value = true;
}

function toggleBundle(bundle: BundleOption): void {
  if (bundle.reported) {
    if (bundle.reportedByMe) {
      toast(`这捆你已报工（${bundle.reportedStatus === 'pending' ? '待审核' : '已通过'}）`);
      return;
    }
    void dispute(bundle);
    return;
  }

  const index = selectedBundleIds.value.indexOf(bundle.id);
  if (index >= 0) {
    selectedBundleIds.value.splice(index, 1);
  } else {
    selectedBundleIds.value.push(bundle.id);
  }
}

/**
 * 全选 / 取消全选：只作用于「当前筛选结果中还能报的捆」。
 * 取消全选也只移除可见的那部分，筛选外已选中的保持不动，避免误清空。
 */
function toggleAll(): void {
  const ids = visibleAvailableBundles.value.map((item) => item.id);
  if (ids.length === 0) return;

  if (allVisibleSelected.value) {
    selectedBundleIds.value = selectedBundleIds.value.filter((id) => !ids.includes(id));
    return;
  }

  const merged = new Set([...selectedBundleIds.value, ...ids]);
  selectedBundleIds.value = [...merged];
}

async function dispute(bundle: BundleOption): Promise<void> {
  if (!bundle.activeReportId) return;
  const ok = await confirm(
    `捆号 ${bundle.bundleNo} 的「${selectedProcess.value?.name ?? ''}」目前由 ${bundle.reportedByName ?? '他人'} 报工。\n如你才是实际完成人，可发起归属争议，由管理员处理。`,
    '发起争议',
  );
  if (!ok) return;

  const reason = await prompt('请简要说明情况（可选）', '例如：这捆是我做的');
  if (reason === null) return;

  try {
    await api.createDispute({
      reportId: bundle.activeReportId,
      reason: reason.trim() || undefined,
    });
    toast('争议已提交，请等待管理员处理', 'success');
  } catch (error) {
    toastError(error);
  }
}

async function submit(): Promise<void> {
  if (!selectedStyle.value || !selectedProcess.value || selectedBundleIds.value.length === 0) {
    toast('请选择要报工的捆号');
    return;
  }

  const ok = await confirm(
    `确认提交报工？\n款式：${selectedStyle.value.name}\n工序：${selectedProcess.value.name}\n捆号：${selectedBundleIds.value.length} 捆 · ${selectedQuantity.value} 件`,
    '提交报工',
  );
  if (!ok) return;

  submitting.value = true;
  try {
    const result = await api.createReports(
      selectedBundleIds.value.map((bundleId) => ({
        styleId: selectedStyle.value!.id,
        styleProcessId: selectedProcess.value!.id,
        bundleId,
      })),
    );

    if (result.failedCount > 0) {
      toast(
        `成功 ${result.successCount} 条，失败 ${result.failedCount} 条：${result.failures[0]?.message ?? ''}`,
      );
    } else {
      toast(`报工成功 ${result.successCount} 条，等待管理员审核`, 'success');
    }

    selectedBundleIds.value = [];
    const refreshed = await api.reportOptions(
      selectedStyle.value.id,
      selectedProcess.value.id,
    );
    bundles.value = refreshed.bundles ?? [];
    void loadStyles();
    void loadOverview();
  } catch (error) {
    toastError(error);
  } finally {
    submitting.value = false;
  }
}

function closeBundleSheet(): void {
  if (submitting.value) return;
  selectedBundleIds.value = [];
}

function clearKeyword(): void {
  rawKeyword.value = '';
  keyword.value = '';
}
</script>

<template>
  <view class="page with-nav">
    <view class="page-head">
      <view class="who">{{ profile?.name || '我的报工' }} · {{ profile?.companyName || '' }}</view>
      <view class="page-title">报工</view>
    </view>

    <!-- 概览压成一行文字，不占大块卡片；明细在「记录」「工资」页 -->
    <view class="overview-line">
      <text>本月 {{ overviewLoading && !overview ? '—' : formatQuantity(overview?.monthQuantity) }} 件</text>
      <text class="dot">·</text>
      <text>待审核 {{ overviewLoading && !overview ? '—' : (overview?.pendingReports ?? 0) }} 条</text>
      <text class="dot">·</text>
      <text>未结算 ¥{{ overviewLoading && !overview ? '—' : formatMoney(overview?.unsettledAmount) }}</text>
    </view>

    <view class="search-bar">
      <input
        v-model="rawKeyword"
        class="search-input"
        confirm-type="search"
        placeholder="搜索款式名称或编号"
      />
      <text v-if="rawKeyword" class="search-clear" @click="clearKeyword">清除</text>
    </view>

    <!-- 骨架 -->
    <view v-if="loadingStyles && styles.length === 0">
      <view v-for="index in 3" :key="index" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
    </view>

    <!-- 失败 -->
    <view v-else-if="stylesError && styles.length === 0" class="error-state">
      <view class="error-text">{{ stylesError }}</view>
      <button class="btn primary" @click="loadStyles">重新加载</button>
    </view>

    <!-- 空态 -->
    <view v-else-if="filteredStyles.length === 0" class="empty-state">
      {{ keyword ? '没有匹配的款式，换个关键字试试' : '暂无可报工的款式，请确认管理员已分配车间' }}
    </view>

    <!-- 款式列表 -->
    <view
      v-for="style in filteredStyles"
      :key="style.id"
      class="card style-card"
      @click="openStyle(style)"
    >
      <view class="row between">
        <view class="style-name">{{ style.name }}</view>
        <text class="tag tag-primary">{{ style.styleNo }}</text>
      </view>
      <view class="style-meta">
        {{ style.processCount }} 道工序 · 待报 {{ style.pendingBundleCount }} 个捆号
      </view>
      <view class="row between style-foot">
        <text class="muted small">点此选择工序</text>
        <text class="style-arrow">›</text>
      </view>
    </view>

    <view v-if="stylesError && styles.length > 0" class="alert warn">
      {{ stylesError }}（可下拉或重新进入刷新）
    </view>

    <!-- 工序选择（PickerSheet，v-model 传 id） -->
    <PickerSheet
      v-model="processId"
      v-model:visible="processPickerVisible"
      :items="processItems"
      :common-ids="recentProcessIds"
      :groups="processGroups"
      :show-trigger="false"
      title="选择工序"
      placeholder="请选择工序"
      empty-text="该款式还没有工序"
      disabled-text="未定价"
      @change="onProcessPicked"
    />

    <!-- 捆号选择 -->
    <BottomSheet
      v-model:show="bundlesSheetVisible"
      :title="`选择捆号 · ${selectedStyle?.name ?? ''}`"
      max-height="85vh"
      :dirty="selectedBundleIds.length > 0"
      show-footer
      @close="closeBundleSheet"
    >
      <view class="sheet-meta">
        <view class="row between">
          <view>
            <view class="muted small">当前工序</view>
            <view class="sheet-process">
              {{ selectedProcess?.name || '未选择' }}
              <text v-if="selectedProcess?.unitPrice" class="muted small">
                ¥{{ selectedProcess?.unitPrice }}/件
              </text>
            </view>
          </view>
          <text class="link" @click="reopenProcessPicker">更换工序</text>
        </view>
      </view>

      <view class="search-bar">
        <input
          v-model="bundleKeyword"
          class="search-input"
          confirm-type="search"
          placeholder="搜索捆号或码数"
        />
      </view>

      <view class="row between bundle-tools">
        <text class="muted small">
          <template v-if="bundleKeyword.trim()">
            筛选出 {{ filteredBundles.length }} 捆，其中 {{ visibleAvailableBundles.length }} 捆可报
          </template>
          <template v-else>
            {{ availableBundles.length }} 捆可报 / 共 {{ bundles.length }} 捆
          </template>
        </text>
        <text v-if="visibleAvailableBundles.length > 0" class="link" @click="toggleAll">
          {{ allVisibleSelected ? '取消全选' : `全选可报（${visibleAvailableBundles.length}）` }}
        </text>
      </view>

      <view v-if="loadingBundles" class="empty-state">加载中…</view>
      <view v-else-if="bundles.length === 0" class="empty-state">
        该款式还没有捆号，请联系管理员录入
      </view>
      <view v-else-if="filteredBundles.length === 0" class="empty-state">
        没有匹配的捆号
      </view>
      <view v-else class="bundle-grid">
        <view
          v-for="bundle in filteredBundles"
          :key="bundle.id"
          class="bundle"
          :class="{
            selected: selectedBundleIds.includes(bundle.id),
            reported: bundle.reported,
            mine: bundle.reportedByMe,
          }"
          @click="toggleBundle(bundle)"
        >
          <view class="bundle-no">#{{ bundle.bundleNo }}</view>
          <view class="bundle-size">{{ bundle.size || '均码' }}</view>
          <view class="bundle-qty">{{ bundle.quantity }} 件</view>
          <view v-if="bundle.reported" class="bundle-flag">
            {{ bundle.reportedByMe ? '我已报' : (bundle.reportedByName || '已报工') }}
          </view>
        </view>
      </view>

      <template #footer>
        <view class="row between">
          <view>
            <view class="muted small">
              已选 {{ selectedBundleIds.length }} 捆
            </view>
            <view class="amount-text">{{ selectedQuantity }} 件</view>
          </view>
          <button
            class="btn primary submit-btn"
            :disabled="submitting || selectedBundleIds.length === 0"
            @click="submit"
          >
            {{ submitting ? '提交中…' : '提交报工' }}
          </button>
        </view>
      </template>
    </BottomSheet>

    <BottomNav active="report" />
  </view>
</template>

<style scoped lang="scss">
@use '../../styles/tokens' as *;

.who {
  font-size: $font-tag;
  color: $c-text-sub;
  margin-bottom: 4rpx;
}

/* 概览：一行文字，弱化权重，不抢主操作 */
.overview-line {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8rpx;
  margin-bottom: 20rpx;
  padding: 0 4rpx;
  font-size: $font-tag;
  color: $c-text-sub;
  font-variant-numeric: tabular-nums;
}

.overview-line .dot {
  color: $c-border;
}

.style-card {
  padding: 26rpx;
}

.style-name {
  font-size: 32rpx;
  font-weight: 600;
  color: $c-text;
}

.style-meta {
  font-size: $font-tag;
  color: $c-text-sub;
  margin-top: 10rpx;
}

.style-foot {
  margin-top: 16rpx;
  padding-top: 14rpx;
  border-top: 1rpx solid $c-border;
}

.style-arrow {
  color: $c-text-sub;
  font-size: 32rpx;
}

.sheet-meta {
  padding: 8rpx 0 16rpx;
  border-bottom: 1rpx solid $c-border;
  margin-bottom: 16rpx;
}

.sheet-process {
  font-size: $font-body;
  font-weight: 600;
  margin-top: 6rpx;
}

.link {
  color: $c-primary;
  font-size: $font-sub;
}

.bundle-tools {
  margin-bottom: 16rpx;
}

.bundle-grid {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 14rpx;
  padding-bottom: 12rpx;
}

.bundle {
  background: $c-card;
  border: 2rpx solid $c-border;
  border-radius: $radius-tag;
  padding: 18rpx 12rpx;
  text-align: center;
}

.bundle.selected {
  border-color: $c-primary;
  background: $c-primary-soft;
}

.bundle.reported {
  background: #f4f6f5;
  border-color: $c-border;
  color: $c-text-sub;
}

.bundle.mine {
  background: #f1f4f2;
}

.bundle-no {
  font-size: $font-body;
  font-weight: 700;
}

.bundle-size {
  font-size: $font-tag;
  margin-top: 6rpx;
}

.bundle-qty {
  font-size: $font-tag;
  margin-top: 2rpx;
}

.bundle-flag {
  font-size: 20rpx;
  margin-top: 8rpx;
  color: $c-warning;
}

.submit-btn {
  width: 280rpx;
}
</style>

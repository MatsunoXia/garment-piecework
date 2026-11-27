<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import { api } from '../../api';
import PickerSheet from '../../components/PickerSheet.vue';
import type { AdminEmployee, StyleSummary } from '../../types';
import { guard } from '../../utils/auth';
import { confirm, toast, toastError } from '../../utils/request';
import { formatMoney, fromMilli, toMilli } from '../../utils/money';

interface ProcessOption {
  id: string;
  name: string;
  unitPrice: string | null;
}

interface BundleItem {
  id: string;
  bundleNo: number;
  size: string | null;
  quantity: number;
  reported: boolean;
  reportedByName: string | null;
}

const employees = ref<AdminEmployee[]>([]);
const styles = ref<StyleSummary[]>([]);
const processes = ref<ProcessOption[]>([]);
const bundles = ref<BundleItem[]>([]);

/** 选择器全部按 id 维护，列表刷新后选中不丢 */
const employeeId = ref('');
const styleId = ref('');
const processId = ref('');
const bundleIds = ref<string[]>([]);
const remark = ref('');
const loading = ref(false);
const loadError = ref('');
const submitting = ref(false);

const selectedEmployee = computed(() => employees.value.find((item) => item.id === employeeId.value) ?? null);
const selectedStyle = computed(() => styles.value.find((item) => item.id === styleId.value) ?? null);
const selectedProcess = computed(() => processes.value.find((item) => item.id === processId.value) ?? null);
const selectedBundles = computed(() => bundles.value.filter((item) => bundleIds.value.includes(item.id)));
const totalQuantity = computed(() => selectedBundles.value.reduce((sum, item) => sum + item.quantity, 0));
/** 预计工资 = 件数 × 单价（BigInt 千分位运算，禁止浮点累加） */
const estimatedAmount = computed(() => {
  const price = selectedProcess.value?.unitPrice;
  if (!price) return '0.00';
  return formatMoney(fromMilli(toMilli(price) * BigInt(totalQuantity.value)));
});

const employeeItems = computed(() =>
  employees.value.map((item) => ({
    id: item.id,
    label: item.name,
    description: item.employeeNo,
  })),
);
const styleItems = computed(() =>
  styles.value.map((item) => ({
    id: item.id,
    label: item.name,
    description: `${item.styleNo} · ${item.hasUnpriced ? `未定价 ${item.unpricedCount} 道` : '工序已定价'}`,
  })),
);
const processItems = computed(() =>
  processes.value.map((item) => ({
    id: item.id,
    label: item.name,
    description: item.unitPrice ? `¥${item.unitPrice}/件` : '未定价',
    disabled: !item.unitPrice,
    disabledText: '未定价',
  })),
);

onShow(async () => {
  if (!guard('admin')) return;
  await loadBase();
});

async function loadBase(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const [employeeResult, styleResult] = await Promise.all([
      api.adminEmployees({ pageSize: 200, status: 'active' }),
      api.adminStyles('production'),
    ]);
    employees.value = employeeResult.items;
    styles.value = styleResult.items;
    // 刷新后按 id 校正选中项，失效则清空，避免索引错位
    if (employeeId.value && !employees.value.some((item) => item.id === employeeId.value)) {
      employeeId.value = '';
    }
    if (styleId.value && !styles.value.some((item) => item.id === styleId.value)) {
      styleId.value = '';
      processId.value = '';
      processes.value = [];
      bundles.value = [];
      bundleIds.value = [];
    }
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载基础数据失败';
    toastError(error);
  } finally {
    loading.value = false;
  }
}

function onEmployeePick(id: string): void {
  employeeId.value = id;
}

async function onStylePick(id: string): Promise<void> {
  styleId.value = id;
  processId.value = '';
  bundleIds.value = [];
  processes.value = [];
  bundles.value = [];
  if (!id) return;
  try {
    const result = await api.styleProcesses(id);
    processes.value = result.items;
  } catch (error) {
    toastError(error);
  }
}

async function onProcessPick(id: string): Promise<void> {
  const process = processes.value.find((item) => item.id === id);
  if (process && !process.unitPrice) {
    toast('该工序尚未定价，不能代报');
    return;
  }
  processId.value = id;
  bundleIds.value = [];
  bundles.value = [];
  if (!styleId.value || !id) return;
  try {
    const result = await api.bundleAvailability(styleId.value, id);
    bundles.value = result.items;
  } catch (error) {
    toastError(error);
  }
}

function toggleBundle(item: BundleItem): void {
  if (item.reported) {
    toast(`该捆已由 ${item.reportedByName ?? '他人'} 报工`);
    return;
  }
  const index = bundleIds.value.indexOf(item.id);
  if (index >= 0) bundleIds.value.splice(index, 1);
  else bundleIds.value.push(item.id);
}

async function submit(): Promise<void> {
  if (submitting.value) return;
  if (!selectedEmployee.value || !selectedStyle.value || !selectedProcess.value) {
    toast('请选择员工、款式、工序');
    return;
  }
  if (bundleIds.value.length === 0) {
    toast('请至少选择一捆');
    return;
  }
  const notice = `确认为「${selectedEmployee.value.name}（${selectedEmployee.value.employeeNo}）」代报以下内容？\n款式：${selectedStyle.value.name}\n工序：${selectedProcess.value.name}\n共 ${bundleIds.value.length} 捆 / ${totalQuantity.value} 件\n提交后立即视为已通过。`;
  if (!(await confirm(notice, '确认代报'))) return;

  submitting.value = true;
  try {
    const result = await api.proxyBatch({
      employeeId: selectedEmployee.value.id,
      remark: remark.value.trim() || undefined,
      items: bundleIds.value.map((bundleId) => ({
        styleId: selectedStyle.value!.id,
        styleProcessId: selectedProcess.value!.id,
        bundleId,
      })),
    });
    if (result.failedCount > 0) {
      toast(`成功 ${result.successCount} 捆，失败 ${result.failedCount} 捆：${result.failures[0]?.message ?? ''}`, 'none');
    } else {
      toast(`代报成功 ${result.successCount} 捆`, 'success');
    }
    bundleIds.value = [];
    remark.value = '';
    if (styleId.value && processId.value) {
      const refreshed = await api.bundleAvailability(styleId.value, processId.value);
      bundles.value = refreshed.items;
    }
  } catch (error) {
    toastError(error);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <view class="page proxy-page">
    <view class="alert warn">代报提交后立即视为已通过。请核对员工、款式、工序和多捆数量。</view>

    <view v-if="loadError" class="error-state">
      <view class="error-text">{{ loadError }}</view>
      <button class="btn ghost sm" @click="loadBase">重试</button>
    </view>

    <view v-else class="card">
      <view class="field">
        <view class="field-label">员工</view>
        <PickerSheet
          :model-value="employeeId"
          :items="employeeItems"
          title="选择员工"
          placeholder="请选择员工"
          empty-text="没有正常状态的员工"
          @update:model-value="onEmployeePick"
        />
      </view>
      <view class="field">
        <view class="field-label">款式（生产中）</view>
        <PickerSheet
          :model-value="styleId"
          :items="styleItems"
          title="选择款式"
          placeholder="请选择款式"
          empty-text="没有生产中的款式"
          @update:model-value="onStylePick"
        />
      </view>
      <view class="field" style="margin-bottom: 0">
        <view class="field-label">工序</view>
        <PickerSheet
          :model-value="processId"
          :items="processItems"
          title="选择工序"
          placeholder="请选择工序"
          empty-text="请先选择款式"
          disabled-text="未定价，不能代报"
          @update:model-value="onProcessPick"
        />
      </view>
    </view>

    <!-- 骨架 -->
    <view v-if="loading">
      <view v-for="index in 2" :key="index" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
    </view>

    <view v-else-if="processId && bundles.length === 0" class="empty-state">
      该工序暂无可代报的捆号
      <view class="small" style="margin-top: 12rpx">已报工的捆号不会出现在列表中</view>
    </view>

    <view v-if="bundles.length > 0" class="card">
      <view class="row between" style="margin-bottom: 12rpx">
        <text class="card-title" style="margin: 0">选择捆号（可多选）</text>
        <text class="muted small">已选 {{ bundleIds.length }} 捆 / {{ totalQuantity }} 件</text>
      </view>
      <view class="bundle-grid">
        <view
          v-for="item in bundles"
          :key="item.id"
          class="bundle"
          :class="{ selected: bundleIds.includes(item.id), reported: item.reported }"
          @click="toggleBundle(item)"
        >
          <view class="bundle-no">#{{ item.bundleNo }}</view>
          <view class="small">{{ item.size || '均码' }}</view>
          <view class="small">{{ item.quantity }} 件</view>
          <view v-if="item.reported" class="flag">{{ item.reportedByName || '已报' }}</view>
        </view>
      </view>
      <view class="field" style="margin-top: 18rpx; margin-bottom: 0">
        <view class="field-label">备注（选填）</view>
        <input
          v-model="remark"
          class="input"
          placeholder="例如：员工手机没电，管理员代报"
          maxlength="200"
          :adjust-position="true"
          cursor-spacing="20"
        />
      </view>
    </view>

    <view v-if="bundleIds.length > 0" class="sticky-bar submit-bar">
      <view>
        <view class="muted small">已选 {{ bundleIds.length }} 捆</view>
        <view class="sum">共 {{ totalQuantity }} 件 · 约 ¥{{ estimatedAmount }}</view>
      </view>
      <button class="btn primary" style="width: 260rpx" :disabled="submitting" @click="submit">
        {{ submitting ? '提交中…' : '确认代报' }}
      </button>
    </view>
  </view>
</template>

<style scoped lang="scss">
@use '../../styles/tokens' as *;

.proxy-page {
  padding-bottom: 200rpx;
}

.bundle-grid {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 14rpx;
}

.bundle {
  background: $c-bg;
  border-radius: $radius-control;
  padding: 18rpx 10rpx;
  text-align: center;
  border: 2rpx solid transparent;
  box-sizing: border-box;
}

.bundle.selected {
  border-color: $c-primary;
  background: $c-primary-soft;
}

.bundle.reported {
  background: $c-skeleton;
  color: $c-text-sub;
}

.bundle-no {
  font-weight: 700;
  font-size: $font-body;
}

.flag {
  font-size: 22rpx;
  color: $c-warning;
  margin-top: 4rpx;
}

.submit-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.sum {
  font-size: $font-body;
  font-weight: 700;
}
</style>

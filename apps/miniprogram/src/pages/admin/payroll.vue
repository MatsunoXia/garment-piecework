<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import { api } from '../../api';
import PickerSheet from '../../components/PickerSheet.vue';
import BottomSheet from '../../components/BottomSheet.vue';
import type { WageDetail } from '../../types';
import { guard } from '../../utils/auth';
import { formatDateTime, statusText, toastError } from '../../utils/request';
import { formatMoney, formatQuantity, sumAmounts } from '../../utils/money';

interface StyleOption {
  id: string;
  styleNo: string;
  name: string;
  status: string;
}

interface SummaryRow {
  employeeId: string;
  employeeNo: string;
  name: string;
  quantity: number;
  amount: string;
  settled: boolean;
  settledAmount: string | null;
  difference: string | null;
}

const styles = ref<StyleOption[]>([]);
const styleId = ref('');
const rows = ref<SummaryRow[]>([]);
const loading = ref(false);
const loadError = ref('');
const detail = ref<WageDetail | null>(null);
const detailOpen = ref(false);
const detailLoading = ref(false);

const selectedStyle = computed(() => styles.value.find((item) => item.id === styleId.value) ?? null);
const styleItems = computed(() =>
  styles.value.map((item) => ({
    id: item.id,
    label: item.name,
    description: `${item.styleNo} · ${item.status === 'production' ? '生产中' : item.status === 'completed' ? '已完成' : item.status === 'settled' ? '已结算' : '已归档'}`,
  })),
);
/** 金额合计用 BigInt 精确求和（禁止 Number 累加） */
const totalAmount = computed(() => formatMoney(sumAmounts(rows.value.map((row) => row.amount))));
const totalQuantity = computed(() => rows.value.reduce((sum, row) => sum + row.quantity, 0));
const unsettledCount = computed(() => rows.value.filter((row) => !row.settled).length);

onShow(async () => {
  if (!guard('admin')) return;
  await loadStyles();
});

async function loadStyles(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await api.adminStyles();
    styles.value = result.items;
    if (styleId.value && !styles.value.some((item) => item.id === styleId.value)) {
      styleId.value = '';
      rows.value = [];
    }
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载款式失败';
    toastError(error);
  } finally {
    loading.value = false;
  }
}

async function onStylePick(id: string): Promise<void> {
  styleId.value = id;
  rows.value = [];
  if (!id) return;
  loading.value = true;
  loadError.value = '';
  try {
    rows.value = await api.payrollByStyle(id);
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载工资失败';
    toastError(error);
  } finally {
    loading.value = false;
  }
}

async function openDetail(row: SummaryRow): Promise<void> {
  if (!styleId.value) return;
  detailLoading.value = true;
  detailOpen.value = true;
  try {
    detail.value = await api.payrollDetail(row.employeeId, styleId.value);
  } catch (error) {
    detailOpen.value = false;
    toastError(error);
  } finally {
    detailLoading.value = false;
  }
}
</script>

<template>
  <view class="page">
    <view class="card">
      <view class="field" style="margin-bottom: 0">
        <view class="field-label">选择款式</view>
        <PickerSheet
          :model-value="styleId"
          :items="styleItems"
          title="选择款式"
          placeholder="请选择款式"
          empty-text="还没有款式"
          @update:model-value="onStylePick"
        />
      </view>
    </view>

    <view v-if="selectedStyle" class="card summary">
      <view class="grid-2">
        <view class="summary-item">
          <view class="muted small">参与员工</view>
          <view class="summary-value">{{ rows.length }}</view>
        </view>
        <view class="summary-item">
          <view class="muted small">计件总数</view>
          <view class="summary-value">{{ formatQuantity(totalQuantity) }}</view>
        </view>
        <view class="summary-item">
          <view class="muted small">工资合计</view>
          <view class="summary-value mono">¥{{ totalAmount }}</view>
        </view>
        <view class="summary-item">
          <view class="muted small">未结算人数</view>
          <view class="summary-value" :class="{ 'text-warning': unsettledCount > 0 }">{{ unsettledCount }}</view>
        </view>
      </view>
    </view>

    <!-- 骨架 -->
    <view v-if="loading">
      <view v-for="index in 3" :key="index" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
    </view>
    <!-- 失败 -->
    <view v-else-if="loadError" class="error-state">
      <view class="error-text">{{ loadError }}</view>
      <button class="btn ghost sm" @click="styleId ? onStylePick(styleId) : loadStyles()">重试</button>
    </view>
    <!-- 空 -->
    <view v-else-if="selectedStyle && rows.length === 0" class="empty-state">
      该款式暂无已审核报工
      <view class="small" style="margin-top: 12rpx">报工通过审核后才会进入工资统计</view>
    </view>
    <view v-else-if="!selectedStyle" class="empty-state">请选择款式查看员工工资</view>

    <view v-for="row in rows" :key="row.employeeId" class="card" @click="openDetail(row)">
      <view class="row between">
        <view>
          <view class="name">{{ row.name }}</view>
          <view class="muted small">{{ row.employeeNo }} · {{ row.quantity }} 件</view>
        </view>
        <view class="right">
          <view class="money mono">¥{{ formatMoney(row.amount) }}</view>
          <view class="tag" :class="row.settled ? 'green' : 'orange'">{{ row.settled ? '已结算' : '未结算' }}</view>
        </view>
      </view>
      <view v-if="row.settled && row.settledAmount" class="muted small" style="margin-top: 8rpx">
        系统结算 ¥{{ formatMoney(row.settledAmount) }}
        <text v-if="row.difference && row.difference !== '0.000' && row.difference !== '0.00'">
          ，差额 ¥{{ formatMoney(row.difference) }}
        </text>
      </view>
    </view>

    <BottomSheet v-model:show="detailOpen" :title="detail ? `${detail.employee.name} · ${detail.style.name}` : '工资明细'">
      <view v-if="detailLoading" class="empty-state">加载中…</view>
      <template v-else-if="detail">
        <view class="alert info">
          合计 {{ detail.totalQuantity }} 件 / <text class="amount">¥{{ formatMoney(detail.totalAmount) }}</text>
        </view>

        <view class="section-title">工序汇总</view>
        <view v-for="process in detail ? detail.processes : []" :key="process.styleProcessId" class="line">
          <view class="line-main">
            <view>{{ process.processName }}</view>
            <view class="muted small">{{ process.quantity }} 件 × ¥{{ process.unitPrice }}</view>
          </view>
          <view class="amount">¥{{ formatMoney(process.amount) }}</view>
        </view>
        <view v-if="detail && detail.processes.length === 0" class="muted small">暂无工序明细</view>

        <view class="section-title">报工明细</view>
        <view v-for="report in detail ? detail.reports : []" :key="report.reportId" class="line">
          <view class="line-main">
            <view>{{ report.processName }} · 捆号 {{ report.bundleNo }}</view>
            <view class="muted small">
              {{ report.quantity }} 件 × ¥{{ report.unitPrice }} · {{ formatDateTime(report.reportedAt) }}
            </view>
          </view>
          <view class="amount">¥{{ formatMoney(report.amount) }}</view>
        </view>

        <view v-if="detail && detail.settlement" class="alert warn" style="margin-top: 20rpx">
          已结算 ¥{{ formatMoney(detail.settlement.totalAmount) }}（{{ statusText(detail.settlement.paymentMethod) }}，{{ formatDateTime(detail.settlement.settledAt) }}）
        </view>
        <view class="muted small" style="margin-top: 16rpx">
          工资口径：数量 × 当前单价，只统计已通过报工；已结算金额不随后续改价变化。
        </view>
      </template>
    </BottomSheet>
  </view>
</template>

<style scoped lang="scss">
@use '../../styles/tokens' as *;

.summary {
  border: 1rpx solid $c-border;
}

.summary-item {
  min-width: 0;
}

.summary-value {
  font-size: 40rpx;
  font-weight: 700;
  margin-top: 4rpx;
  font-variant-numeric: tabular-nums;
}

.text-warning {
  color: $c-warning;
}

.name {
  font-size: $font-body;
  font-weight: 600;
}

.money {
  font-size: 34rpx;
  font-weight: 700;
  color: $c-text;
}

.line {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16rpx;
  padding: 14rpx 0;
  border-bottom: 1rpx solid $c-border;
  font-size: $font-sub;

  &:last-child {
    border-bottom: none;
  }
}

.line-main {
  flex: 1;
  min-width: 0;
}

.line .amount {
  flex-shrink: 0;
  font-weight: 600;
}
</style>

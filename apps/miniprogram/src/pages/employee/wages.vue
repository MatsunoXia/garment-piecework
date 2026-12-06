<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import BottomNav from '../../components/BottomNav.vue';
import BottomSheet from '../../components/BottomSheet.vue';
import { api } from '../../api';
import type { WageDetail, WageRow } from '../../types';
import { guard } from '../../utils/auth';
import { formatMoney, sumAmounts } from '../../utils/money';
import { formatDateTime, statusText, toastError } from '../../utils/request';

/** 我的工资：三列合计（累计/已结算/未结算）+ 按款式汇总卡 + 明细 BottomSheet */
const settled = ref<'' | 'false' | 'true'>('');
const rows = ref<WageRow[]>([]);
const loading = ref(false);
const errorText = ref('');
const detail = ref<WageDetail | null>(null);
const detailLoading = ref(false);
const detailOpen = ref(false);

const PAGE_SIZE = 200;
const MAX_PAGES = 10;

async function load(): Promise<void> {
  loading.value = true;
  errorText.value = '';
  try {
    const first = await api.myWages({ page: 1, pageSize: PAGE_SIZE });
    const collected = [...first.items];
    let page = 1;

    // 金额合计必须覆盖全部记录，因此按 200/页 顺序拉全（最多 10 页，防止异常数据拖垮页面）
    while (collected.length < first.total && page < MAX_PAGES) {
      page += 1;
      const next = await api.myWages({ page, pageSize: PAGE_SIZE });
      if (next.items.length === 0) break;
      collected.push(...next.items);
    }

    rows.value = collected;
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

onShow(() => {
  if (!guard('employee')) return;
  void load();
});

const visibleRows = computed(() => {
  if (settled.value === 'true') return rows.value.filter((row) => row.settled);
  if (settled.value === 'false') return rows.value.filter((row) => !row.settled);
  return rows.value;
});

/** 已结算按实际登记金额（可能因改价与应发不同），未结算按当前应发 */
const settledSum = computed(() =>
  sumAmounts(
    rows.value
      .filter((row) => row.settled)
      .map((row) => row.settledAmount ?? row.amount),
  ),
);

const unsettledSum = computed(() =>
  sumAmounts(rows.value.filter((row) => !row.settled).map((row) => row.amount)),
);

const totalSum = computed(() => sumAmounts([settledSum.value, unsettledSum.value]));

function switchSettled(next: typeof settled.value): void {
  settled.value = next;
}

async function openDetail(row: WageRow): Promise<void> {
  detailOpen.value = true;
  detailLoading.value = true;
  detail.value = null;
  try {
    detail.value = await api.myWageDetail(row.styleId);
  } catch (error) {
    toastError(error);
    detailOpen.value = false;
  } finally {
    detailLoading.value = false;
  }
}
</script>

<template>
  <view class="page with-nav">
    <view class="page-head">
      <view class="page-title">我的工资</view>
      <view class="page-sub">只统计审核通过的报工，按当前工价计算</view>
    </view>

    <!-- 三列合计 -->
    <view class="card summary-card">
      <view class="summary-grid">
        <view class="summary-item">
          <view class="stat-label">累计</view>
          <view class="summary-value">¥{{ formatMoney(totalSum) }}</view>
        </view>
        <view class="summary-item">
          <view class="stat-label">已结算</view>
          <view class="summary-value success">¥{{ formatMoney(settledSum) }}</view>
        </view>
        <view class="summary-item">
          <view class="stat-label">未结算</view>
          <view class="summary-value warning">¥{{ formatMoney(unsettledSum) }}</view>
        </view>
      </view>
    </view>

    <view class="tabs">
      <view class="tab" :class="{ active: settled === '' }" @click="switchSettled('')">全部</view>
      <view class="tab" :class="{ active: settled === 'false' }" @click="switchSettled('false')">未结算</view>
      <view class="tab" :class="{ active: settled === 'true' }" @click="switchSettled('true')">已结算</view>
    </view>

    <view v-if="loading && rows.length === 0">
      <view v-for="index in 3" :key="index" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
    </view>

    <view v-else-if="errorText && rows.length === 0" class="error-state">
      <view class="error-text">{{ errorText }}</view>
      <button class="btn primary" @click="load">重新加载</button>
    </view>

    <view v-else-if="visibleRows.length === 0" class="empty-state">暂无工资记录</view>

    <view
      v-for="row in visibleRows"
      :key="row.styleId"
      class="card wage-card"
      @click="openDetail(row)"
    >
      <view class="row between">
        <view class="wage-title">{{ row.styleName }}</view>
        <text class="tag" :class="row.settled ? 'tag-success' : 'tag-warning'">
          {{ row.settled ? '已结算' : '未结算' }}
        </text>
      </view>
      <view class="muted small meta">
        {{ row.styleNo }} · {{ statusText(row.styleStatus) }}
      </view>

      <view class="wage-figures">
        <view>
          <view class="stat-label">计件数量</view>
          <view class="figures">{{ row.quantity }} 件</view>
        </view>
        <view class="right">
          <view class="stat-label">应发工资</view>
          <view class="figures money">¥{{ formatMoney(row.amount) }}</view>
        </view>
      </view>

      <view v-if="row.settled" class="muted small">
        已登记结算 ¥{{ formatMoney(row.settledAmount) }}（{{ formatDateTime(row.settledAt) }}）
      </view>
      <view class="detail-link">查看工序与报工明细 ›</view>
    </view>

    <!-- 明细弹窗 -->
    <BottomSheet v-model:show="detailOpen" :title="`${detail?.style.name || '工资明细'}`" max-height="82vh">
      <view v-if="detailLoading" class="empty-state">加载中…</view>
      <template v-else-if="detail">
        <view class="alert info">
          合计 {{ detail.totalQuantity }} 件 /
          <text class="amount">¥{{ formatMoney(detail.totalAmount) }}</text>
        </view>

        <view class="section-title">工序汇总</view>
        <view v-for="process in detail ? detail.processes : []" :key="process.styleProcessId" class="line">
          <view class="line-name">{{ process.processName }}</view>
          <view class="muted small">{{ process.quantity }} 件 × ¥{{ process.unitPrice }}</view>
          <view class="amount">¥{{ formatMoney(process.amount) }}</view>
        </view>
        <view v-if="detail && detail.processes.length === 0" class="empty-state">暂无工序明细</view>

        <view class="section-title">报工明细</view>
        <view v-for="report in detail ? detail.reports : []" :key="report.reportId" class="line">
          <view class="line-name">{{ report.processName }} · 捆号 {{ report.bundleNo }}</view>
          <view class="muted small">{{ report.quantity }} 件 × ¥{{ report.unitPrice }}</view>
          <view class="amount">¥{{ formatMoney(report.amount) }}</view>
        </view>
        <view v-if="detail && detail.reports.length === 0" class="empty-state">暂无报工明细</view>

        <view v-if="detail && detail.settlement" class="alert warn settlement-tip">
          已结算 ¥{{ formatMoney(detail.settlement.totalAmount) }}（{{ statusText(detail.settlement.paymentMethod) }}）。
          如工价调整，系统金额会更新，实际已发放金额请与管理员核对。
        </view>
      </template>
    </BottomSheet>

    <BottomNav active="wages" />
  </view>
</template>

<style scoped lang="scss">
@use '../../styles/tokens' as *;

.summary-card {
  padding: 24rpx;
}

.summary-grid {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 12rpx;
}

.summary-item {
  text-align: center;
}

.summary-value {
  font-size: 34rpx;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  margin-top: 8rpx;
}

.summary-value.success {
  color: $c-success;
}

.summary-value.warning {
  color: $c-warning;
}

.wage-card {
  padding: 26rpx;
}

.wage-title {
  font-size: 32rpx;
  font-weight: 600;
}

.meta {
  margin-top: 8rpx;
}

.wage-figures {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  margin: 16rpx 0 10rpx;
  padding: 16rpx 20rpx;
  background: #f7f9f8;
  border-radius: $radius-tag;
}

.figures {
  font-size: 32rpx;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  margin-top: 4rpx;
}

.figures.money {
  color: $c-primary;
}

.detail-link {
  color: $c-primary;
  font-size: $font-tag;
  margin-top: 8rpx;
}

.line {
  display: grid;
  grid-template-columns: 1fr auto;
  padding: 16rpx 0;
  border-bottom: 1rpx solid $c-border;
  font-size: $font-sub;
}

.line:last-of-type {
  border-bottom: none;
}

.line-name {
  color: $c-text;
}

.line .muted {
  grid-column: 1;
}

.line .amount {
  grid-row: 1 / span 2;
  grid-column: 2;
  align-self: center;
}

.settlement-tip {
  margin-top: 20rpx;
}
</style>

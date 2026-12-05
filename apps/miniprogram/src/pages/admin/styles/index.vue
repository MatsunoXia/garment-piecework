<script setup lang="ts">
import { ref, watch } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';

import { api } from '../../../api';
import AdminNav from '../../../components/AdminNav.vue';
import type { StyleSummary } from '../../../types';
import { guard } from '../../../utils/auth';
import { formatMoney, formatQuantity } from '../../../utils/money';
import { statusText, toneClass } from '../../../utils/request';

/** 款式列表：客户公司/件数/报价/交期 + 搜索筛选 + 骨架/空/失败三态 */
type StatusFilter = '' | 'production' | 'completed' | 'settled' | 'archived';

const status = ref<StatusFilter>('');
/** rawKeyword 是输入框的值，keyword 是防抖后真正参与查询的值 */
const rawKeyword = ref('');
const keyword = ref('');
const rows = ref<StyleSummary[]>([]);
const loading = ref(false);
const errorText = ref('');
let searchTimer: ReturnType<typeof setTimeout> | null = null;

/** 实时查询：输入 300ms 后自动加载，不再需要「查询」按钮 */
watch(rawKeyword, (value) => {
  if (searchTimer !== null) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    keyword.value = value.trim();
    void load();
    searchTimer = null;
  }, 300);
});

onLoad((options) => {
  const initial = String(options?.status ?? '');
  if (
    initial === 'production' ||
    initial === 'completed' ||
    initial === 'settled' ||
    initial === 'archived'
  ) {
    status.value = initial;
  }
});

async function load(): Promise<void> {
  loading.value = true;
  errorText.value = '';
  try {
    const result = await api.adminStyles({
      status: status.value || undefined,
      keyword: keyword.value.trim() || undefined,
      pageSize: 100,
    });
    rows.value = result.items;
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

onShow(() => {
  if (!guard('admin')) return;
  void load();
});

function switchStatus(next: StatusFilter): void {
  status.value = next;
  void load();
}

function openDetail(id: string): void {
  uni.navigateTo({ url: `/pages/admin/styles/detail?id=${id}` });
}

function create(): void {
  uni.navigateTo({ url: '/pages/admin/styles/create' });
}

function customerText(value: string | null): string {
  return value || '未填写';
}

function quantityText(value: number | null): string {
  return value === null || value === undefined ? '—' : `${formatQuantity(value)} 件`;
}

function priceText(value: string | null): string {
  return value === null ? '未填写' : `¥${formatMoney(value)}`;
}

function deliveryText(value: string | null): string {
  return value || '—';
}
</script>

<template>
  <view class="page with-nav">
    <view class="page-head row between">
      <view>
        <view class="page-title">款式</view>
        <view class="page-sub">工序工价、捆号、经营信息与工资</view>
      </view>
      <button class="btn primary sm" @click="create">+ 创建</button>
    </view>

    <view class="filters">
      <input
        v-model="rawKeyword"
        class="input"
        placeholder="搜索款式名称 / 编号"
        confirm-type="search"
      />
      <text v-if="rawKeyword" class="search-clear" @click="rawKeyword = ''">清除</text>
    </view>

    <view class="tabs">
      <view class="tab" :class="{ active: status === '' }" @click="switchStatus('')">全部</view>
      <view class="tab" :class="{ active: status === 'production' }" @click="switchStatus('production')">生产中</view>
      <view class="tab" :class="{ active: status === 'completed' }" @click="switchStatus('completed')">已完成</view>
      <view class="tab" :class="{ active: status === 'settled' }" @click="switchStatus('settled')">已结算</view>
      <view class="tab" :class="{ active: status === 'archived' }" @click="switchStatus('archived')">已归档</view>
    </view>

    <!-- 骨架 -->
    <view v-if="loading && rows.length === 0">
      <view v-for="index in 3" :key="index" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
        <view class="skeleton skeleton-line"></view>
      </view>
    </view>

    <!-- 失败 -->
    <view v-else-if="errorText && rows.length === 0" class="error-state">
      <view class="error-text">{{ errorText }}</view>
      <button class="btn primary" @click="load">重新加载</button>
    </view>

    <!-- 空态 -->
    <view v-else-if="rows.length === 0" class="empty-state">
      <view>{{ keyword ? '没有匹配的款式，换个关键字试试' : '还没有款式' }}</view>
      <!-- <button v-if="!keyword" class="btn primary empty-action" @click="create">创建第一个款式</button> -->
    </view>

    <view
      v-for="row in rows"
      :key="row.id"
      class="card style-card"
      @click="openDetail(row.id)"
    >
      <view class="row between">
        <view class="name">{{ row.name }}</view>
        <text class="tag" :class="toneClass(row.status)">{{ statusText(row.status) }}</text>
      </view>
      <view class="muted small mono style-no">{{ row.styleNo }}</view>

      <view class="kv">
        <view class="kv-item">
          <view class="stat-label">客户公司</view>
          <view class="kv-value" :class="{ empty: !row.customerName }">
            {{ customerText(row.customerName) }}
          </view>
        </view>
        <view class="kv-item">
          <view class="stat-label">订单件数</view>
          <view class="kv-value">{{ quantityText(row.orderQuantity) }}</view>
        </view>
        <view class="kv-item">
          <view class="stat-label">整件报价</view>
          <view class="kv-value" :class="{ empty: !row.wholeGarmentPrice }">
            {{ priceText(row.wholeGarmentPrice) }}
          </view>
        </view>
        <view class="kv-item">
          <view class="stat-label">预计交期</view>
          <view class="kv-value" :class="{ empty: !row.expectedDeliveryDate }">
            {{ deliveryText(row.expectedDeliveryDate) }}
          </view>
        </view>
      </view>

      <view class="meta">
        <text>{{ row.processCount }} 工序</text>
        <text>{{ row.bundleCount }} 捆</text>
        <text>待审 {{ row.pendingReportCount }}</text>
        <text>已结算 {{ row.settlementCount }}</text>
      </view>

      <view class="tag-row">
        <text v-if="row.hasUnpriced" class="tag tag-warning">
          {{ row.unpricedCount }} 道工序未定价
        </text>
        <text v-else-if="row.hasZeroPrice" class="tag tag-warning">存在 0 元工价</text>
        <text v-if="row.basicInfoEnabled === false" class="tag tag-muted">经营信息待迁移</text>
      </view>
    </view>

    <view v-if="errorText && rows.length > 0" class="alert warn">{{ errorText }}</view>

    <AdminNav active="styles" />
  </view>
</template>

<style scoped lang="scss">
@use '../../../styles/tokens' as *;

.filters {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin-bottom: 16rpx;
}

.filters .input {
  flex: 1;
}

.search-clear {
  color: $c-text-sub;
  font-size: $font-tag;
  flex-shrink: 0;
}

.tabs-scroll {
  white-space: nowrap;
  margin-bottom: 18rpx;
}

.tabs-scroll .tabs {
  display: inline-flex;
  margin-bottom: 0;
}

.tabs-scroll .tab {
  padding: 14rpx 24rpx;
  flex: none;
}

/* 状态栏改为等分占满整行（5 项在 375px 下仍可容纳） */
.tabs {
  gap: 2rpx;
  padding: 6rpx;
  margin-bottom: 18rpx;
}

.tabs .tab {
  flex: 1;
  padding: 12rpx 0;
  font-size: 24rpx;
  white-space: nowrap;
}

.style-card {
  padding: 26rpx;
}

.name {
  font-size: 32rpx;
  font-weight: 600;
}

.style-no {
  margin-top: 6rpx;
  font-variant-numeric: tabular-nums;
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
  color: $c-text;
  margin-top: 4rpx;
}

.kv-value.empty {
  color: $c-text-sub;
}

.meta {
  display: flex;
  gap: 18rpx;
  flex-wrap: wrap;
  margin-top: 14rpx;
  font-size: $font-tag;
  color: $c-text-sub;
}

.tag-row {
  display: flex;
  gap: 12rpx;
  flex-wrap: wrap;
  margin-top: 12rpx;
}

.empty-action {
  width: 320rpx;
  margin: 24rpx auto 0;
}
</style>

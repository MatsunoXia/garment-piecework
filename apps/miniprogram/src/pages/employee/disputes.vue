<script setup lang="ts">
import { ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import BottomNav from '../../components/BottomNav.vue';
import { api } from '../../api';
import type { DisputeRow } from '../../types';
import { guard } from '../../utils/auth';
import { formatDateTime, statusText, toneClass } from '../../utils/request';

/** 我的争议：仅做样式 token 化 + 状态标签 + 加载/空/失败态，业务逻辑不变 */
const status = ref<'' | 'pending' | 'resolved' | 'terminated'>('');
const rows = ref<DisputeRow[]>([]);
const page = ref(1);
const total = ref(0);
const loading = ref(false);
const errorText = ref('');

async function load(reset = false): Promise<void> {
  if (reset) {
    page.value = 1;
    rows.value = [];
    errorText.value = '';
  }
  loading.value = true;
  try {
    const result = await api.myDisputes({
      page: page.value,
      pageSize: 20,
      status: status.value || undefined,
    });
    rows.value = reset ? result.items : [...rows.value, ...result.items];
    total.value = result.total;
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : '加载失败';
    if (!reset) page.value = Math.max(1, page.value - 1);
  } finally {
    loading.value = false;
  }
}

onShow(() => {
  if (!guard('employee')) return;
  void load(true);
});

function switchStatus(next: typeof status.value): void {
  status.value = next;
  void load(true);
}

function loadMore(): void {
  if (loading.value || rows.value.length >= total.value) return;
  page.value += 1;
  void load();
}
</script>

<template>
  <view class="page with-nav">
    <view class="page-head">
      <view class="page-title">我的争议</view>
      <view class="page-sub">对报工归属有异议时，可在报工页点击已报捆号发起</view>
    </view>

    <view class="tabs">
      <view class="tab" :class="{ active: status === '' }" @click="switchStatus('')">全部</view>
      <view class="tab" :class="{ active: status === 'pending' }" @click="switchStatus('pending')">处理中</view>
      <view class="tab" :class="{ active: status === 'resolved' }" @click="switchStatus('resolved')">已处理</view>
      <view class="tab" :class="{ active: status === 'terminated' }" @click="switchStatus('terminated')">已终止</view>
    </view>

    <view v-if="loading && rows.length === 0">
      <view v-for="index in 2" :key="index" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
    </view>

    <view v-else-if="errorText && rows.length === 0" class="error-state">
      <view class="error-text">{{ errorText }}</view>
      <button class="btn primary" @click="load(true)">重新加载</button>
    </view>

    <view v-else-if="rows.length === 0" class="empty-state">暂无争议记录</view>

    <view v-for="row in rows" :key="row.id" class="card">
      <view class="row between">
        <view class="dispute-title">{{ row.report?.style.name || '原报工已删除' }}</view>
        <text class="tag" :class="toneClass(row.status)">{{ statusText(row.status) }}</text>
      </view>
      <view v-if="row.report" class="muted small meta">
        {{ row.report.process.name }} · 捆号 {{ row.report.bundle.bundleNo }} ·
        {{ row.report.bundle.quantity }} 件
      </view>

      <view class="divider"></view>
      <view class="row between small parties">
        <view>原员工：{{ row.originalEmployee.name }}</view>
        <view>质疑员工：{{ row.challenger.name }}</view>
      </view>

      <view v-if="row.reason" class="muted small note">说明：{{ row.reason }}</view>
      <view v-if="row.resultText" class="result">{{ row.resultText }}</view>
      <view v-if="row.rejectReason" class="result danger-text">
        驳回原因：{{ row.rejectReason }}
      </view>
      <view v-if="row.terminationReason" class="muted small note">
        {{ row.terminationReason }}
      </view>
      <view class="muted small note">发起于 {{ formatDateTime(row.createdAt) }}</view>
    </view>

    <view v-if="rows.length < total" class="more" @click="loadMore">
      {{ loading ? '加载中…' : '加载更多' }}
    </view>

    <BottomNav active="reports" />
  </view>
</template>

<style scoped lang="scss">
@use '../../styles/tokens' as *;

.dispute-title {
  font-size: 32rpx;
  font-weight: 600;
}

.meta {
  margin-top: 8rpx;
}

.parties {
  color: $c-text-sub;
}

.note {
  margin-top: 8rpx;
}

.result {
  margin-top: 10rpx;
  font-size: $font-sub;
  color: $c-primary;
}

.danger-text {
  color: $c-danger;
}

.more {
  text-align: center;
  color: $c-primary;
  font-size: $font-sub;
  padding: 24rpx 0;
}
</style>

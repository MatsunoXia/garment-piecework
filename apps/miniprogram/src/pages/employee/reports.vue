<script setup lang="ts">
import { ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import BottomNav from '../../components/BottomNav.vue';
import { api } from '../../api';
import type { MyReport } from '../../types';
import { guard } from '../../utils/auth';
import { confirm, formatDateTime, statusText, toast, toastError, toneClass } from '../../utils/request';

/** 我的报工：状态 tab + 列表（重点信息前置）+ 加载/空/失败态 + 上拉加载 */
const status = ref<'' | 'pending' | 'approved' | 'rejected'>('');
const rows = ref<MyReport[]>([]);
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
    const result = await api.myReports({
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

/**
 * 员工只能撤回还没被审核通过的报工（待审核 / 已驳回）。
 * 已通过的报工已计入工资统计，必须由管理员处理；已结算/已归档款式的报工也不再提供入口。
 * 这里只做展示层收敛，最终仍由后端与触发器校验。
 */
function canDelete(row: MyReport): boolean {
  if (row.style.status === 'settled' || row.style.status === 'archived') return false;
  return row.status !== 'approved';
}

/** 不能删除时给出准确原因，避免把「已通过未结算」误标成「已结算」 */
function deleteHint(row: MyReport): string {
  if (row.style.status === 'archived') return '已归档';
  if (row.style.status === 'settled') return '已结算';
  return '如需删除请联系管理员';
}

async function remove(row: MyReport): Promise<void> {
  const ok = await confirm(
    `确认删除这条报工？\n${row.style.name} · ${row.process.name} · 捆号 ${row.bundle.bundleNo} · ${row.bundle.quantity} 件\n删除后该捆可由他人重新报工。`,
    '删除',
  );
  if (!ok) return;
  try {
    const result = await api.deleteReport(row.id);
    toast(result.message);
    await load(true);
  } catch (error) {
    toastError(error);
  }
}
</script>

<template>
  <view class="page with-nav">
    <view class="page-head">
      <view class="page-title">我的报工</view>
      <view class="page-sub">共 {{ total }} 条记录</view>
    </view>

    <view class="tabs">
      <view class="tab" :class="{ active: status === '' }" @click="switchStatus('')">全部</view>
      <view class="tab" :class="{ active: status === 'pending' }" @click="switchStatus('pending')">待审</view>
      <view class="tab" :class="{ active: status === 'approved' }" @click="switchStatus('approved')">已通过</view>
      <view class="tab" :class="{ active: status === 'rejected' }" @click="switchStatus('rejected')">已驳回</view>
    </view>

    <!-- 骨架 -->
    <view v-if="loading && rows.length === 0">
      <view v-for="index in 3" :key="index" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
    </view>

    <!-- 失败 -->
    <view v-else-if="errorText && rows.length === 0" class="error-state">
      <view class="error-text">{{ errorText }}</view>
      <button class="btn primary" @click="load(true)">重新加载</button>
    </view>

    <!-- 空态 -->
    <view v-else-if="rows.length === 0" class="empty-state">
      暂无报工记录，去「报工」页提交吧
    </view>

    <view v-if="errorText && rows.length > 0" class="alert warn">
      {{ errorText }}（下拉或点「加载更多」重试）
    </view>

    <view v-for="row in rows" :key="row.id" class="card report-card">
      <view class="row between">
        <view class="report-title">{{ row.style.name }}</view>
        <text class="tag" :class="toneClass(row.status)">{{ statusText(row.status) }}</text>
      </view>
      <view class="muted small meta-line">
        {{ row.style.styleNo }} · {{ row.process.name }} · 捆号 {{ row.bundle.bundleNo }}
        <text v-if="row.bundle.size"> · {{ row.bundle.size }}</text>
      </view>

      <view class="report-figures">
        <view>
          <view class="stat-label">件数</view>
          <view class="figures">{{ row.bundle.quantity }} 件</view>
        </view>
        <view class="right">
          <view class="stat-label">单价</view>
          <view class="figures">¥{{ row.process.unitPrice }}/件</view>
        </view>
      </view>

      <view v-if="row.rejectReason" class="alert danger reject">
        驳回原因：{{ row.rejectReason }}
      </view>
      <view v-if="row.operatorRemark" class="muted small">
        代报备注：{{ row.operatorRemark }}
      </view>

      <view class="row between footer-line">
        <text class="muted small">{{ formatDateTime(row.reportedAt) }}</text>
        <button v-if="canDelete(row)" class="btn sm danger" @click="remove(row)">删除</button>
        <text v-else class="muted small">{{ deleteHint(row) }}</text>
      </view>
    </view>

    <view v-if="rows.length < total" class="more" @click="loadMore">
      {{ loading ? '加载中…' : '加载更多' }}
    </view>

    <BottomNav active="reports" />
  </view>
</template>

<style scoped lang="scss">
@use '../../styles/tokens' as *;

.report-card {
  padding: 26rpx;
}

.report-title {
  font-size: 32rpx;
  font-weight: 600;
}

.meta-line {
  margin-top: 8rpx;
}

.report-figures {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  margin: 16rpx 0;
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

.reject {
  margin: 12rpx 0 0;
}

.footer-line {
  margin-top: 14rpx;
  padding-top: 14rpx;
  border-top: 1rpx solid $c-border;
}

.more {
  text-align: center;
  color: $c-primary;
  font-size: $font-sub;
  padding: 24rpx 0;
}
</style>

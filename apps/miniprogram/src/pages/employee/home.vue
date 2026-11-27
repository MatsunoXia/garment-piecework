<script setup lang="ts">
import { ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import { api } from '../../api';
import { getProfile, guard } from '../../utils/auth';
import { formatMoney, formatQuantity } from '../../utils/money';

/**
 * 兼容入口页：导航已改为「报工/记录/工资/我的」，首页不再挂底部导航。
 * 保留本页仅用于旧链接与「查看概览」，主入口是报工页。
 */
const loading = ref(true);
const errorText = ref('');
const data = ref<Awaited<ReturnType<typeof api.myDashboard>> | null>(null);
const profile = getProfile();

async function load(): Promise<void> {
  loading.value = true;
  errorText.value = '';
  try {
    data.value = await api.myDashboard();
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

function goReport(): void {
  uni.reLaunch({ url: '/pages/employee/report' });
}
</script>

<template>
  <view class="page">
    <view class="page-head">
      <view class="page-title">你好，{{ data?.employee.name || profile?.name || '员工' }}</view>
      <view class="page-sub">{{ data?.employee.companyName || profile?.companyName || '' }}</view>
    </view>

    <view v-if="loading && !data">
      <view v-for="index in 3" :key="index" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
      </view>
    </view>

    <view v-else-if="errorText && !data" class="error-state">
      <view class="error-text">{{ errorText }}</view>
      <button class="btn primary" @click="load">重新加载</button>
    </view>

    <template v-else>
      <view class="card">
        <view class="card-title">本月概览</view>
        <view class="grid-2">
          <view class="stat-box">
            <view class="stat-label">本月计件</view>
            <view class="stat-value">{{ formatQuantity(data?.month.quantity) }} 件</view>
          </view>
          <view class="stat-box">
            <view class="stat-label">本月工资</view>
            <view class="stat-value">¥{{ formatMoney(data?.month.amount) }}</view>
          </view>
          <view class="stat-box">
            <view class="stat-label">待审核报工</view>
            <view class="stat-value">{{ data?.pendingReports ?? 0 }} 条</view>
          </view>
          <view class="stat-box">
            <view class="stat-label">未结算工资</view>
            <view class="stat-value">¥{{ formatMoney(data?.unsettled.amount) }}</view>
          </view>
        </view>
      </view>

      <button class="btn primary" @click="goReport">去报工</button>

      <view class="alert info tip">
        报工入口已放在底部导航第一个位置，日常从「报工」页开始即可。
      </view>
    </template>
  </view>
</template>

<style scoped lang="scss">
@use '../../styles/tokens' as *;

.tip {
  margin-top: 20rpx;
}
</style>

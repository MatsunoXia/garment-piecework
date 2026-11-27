<script setup lang="ts">
import { ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import BottomNav from '../../components/BottomNav.vue';
import { api } from '../../api';
import { clearAuth, guard } from '../../utils/auth';
import { confirm, toast, toastError } from '../../utils/request';

/** 我的：个人信息 + 微信绑定状态 + 功能列表（无日志入口） */
const profile = ref<Awaited<ReturnType<typeof api.myProfile>> | null>(null);
const loading = ref(false);
const errorText = ref('');

async function load(): Promise<void> {
  loading.value = true;
  errorText.value = '';
  try {
    profile.value = await api.myProfile();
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

function go(url: string): void {
  uni.navigateTo({ url });
}

async function rebind(): Promise<void> {
  const ok = await confirm(
    '重新绑定需要管理员生成一次性口令，口令有效期 30 分钟。是否继续？',
    '去绑定',
  );
  if (!ok) return;
  go('/pages/join/index?mode=rebind');
}

function about(): void {
  uni.showModal({
    title: '关于',
    content: '服装厂计件工资 · 员工端\n工资以审核通过的报工为准，结算仅表示线下已发放并登记。',
    showCancel: false,
  });
}

async function logout(): Promise<void> {
  const ok = await confirm('退出后需要重新登录，是否继续？', '退出');
  if (!ok) return;
  clearAuth();
  toast('已退出登录');
  uni.reLaunch({ url: '/pages/login/index' });
}
</script>

<template>
  <view class="page with-nav">
    <view v-if="loading && !profile">
      <view class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
      <view class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
      </view>
    </view>

    <view v-else-if="errorText && !profile" class="error-state">
      <view class="error-text">{{ errorText }}</view>
      <button class="btn primary" @click="load">重新加载</button>
    </view>

    <template v-else-if="profile">
      <view class="profile-head">
        <view class="avatar">{{ (profile.name || '员').slice(0, 1) }}</view>
        <view class="head-main">
          <view class="name">{{ profile.name }}</view>
          <view class="muted small">
            工号 {{ profile.employeeNo }} · {{ profile.companyName }}
          </view>
        </view>
      </view>

      <view class="card">
        <view class="card-title">所属车间</view>
        <view v-if="profile.workshops.length === 0" class="muted small">
          尚未分配车间。请联系管理员分配，否则只能参与「全公司」范围的款式。
        </view>
        <view v-else class="chip-row">
          <text v-for="workshop in profile.workshops" :key="workshop.id" class="chip">
            {{ workshop.name }}
          </text>
        </view>
        <view class="muted small hint">
          车间决定你能参与哪些款式的生产，由管理员调整。
        </view>
      </view>

      <view class="card">
        <view class="card-title">微信绑定</view>
        <view class="list-row">
          <text>绑定状态</text>
          <text class="tag" :class="profile.wechatBound ? 'tag-success' : 'tag-warning'">
            {{ profile.wechatBound ? '已绑定' : '未绑定' }}
          </text>
        </view>
        <view v-if="!profile.wechatBound" class="alert warn unbind-tip">
          当前微信尚未绑定到你的员工档案，请向管理员索取一次性口令完成绑定。
        </view>
        <view class="list-row" @click="rebind">
          <text>{{ profile.wechatBound ? '重新绑定微信' : '立即绑定微信' }}</text>
          <text class="arrow">›</text>
        </view>
        <view class="muted small hint">
          换手机或换微信时需要重新绑定，请让管理员生成一次性口令（默认 30 分钟有效）。
        </view>
      </view>

      <view class="card">
        <view class="card-title">我的功能</view>
        <view class="list-row" @click="go('/pages/employee/reports')">
          <text>我的报工</text>
          <text class="arrow">›</text>
        </view>
        <view class="list-row" @click="go('/pages/employee/wages')">
          <text>我的工资</text>
          <text class="arrow">›</text>
        </view>
        <view class="list-row" @click="go('/pages/employee/disputes')">
          <text>我的争议</text>
          <text class="arrow">›</text>
        </view>
        <view class="list-row" @click="about">
          <text>帮助与关于</text>
          <text class="arrow">›</text>
        </view>
      </view>

      <view class="card logout" @click="logout">
        <text class="logout-text">退出登录 / 切换身份</text>
      </view>

      <view class="muted small footnote">
        结算表示工资已由管理员在线下发放并登记，系统不执行实际支付。
      </view>
    </template>

    <BottomNav active="profile" />
  </view>
</template>

<style scoped lang="scss">
@use '../../styles/tokens' as *;

.profile-head {
  display: flex;
  align-items: center;
  gap: 20rpx;
  padding: 16rpx 8rpx 28rpx;
}

.avatar {
  width: 108rpx;
  height: 108rpx;
  border-radius: $radius-card;
  background: $c-primary;
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 44rpx;
  font-weight: 700;
}

.head-main {
  flex: 1;
}

.name {
  font-size: 36rpx;
  font-weight: 700;
}

.chip-row {
  display: flex;
  flex-wrap: wrap;
  margin-bottom: 4rpx;
}

.hint {
  margin-top: 8rpx;
}

.unbind-tip {
  margin: 12rpx 0 0;
}

.arrow {
  color: $c-text-sub;
  font-size: 32rpx;
}

.logout {
  display: flex;
  justify-content: center;
  padding: 28rpx;
}

.logout-text {
  color: $c-danger;
  font-size: $font-body;
}

.footnote {
  text-align: center;
  margin-top: 20rpx;
  line-height: 1.6;
}
</style>

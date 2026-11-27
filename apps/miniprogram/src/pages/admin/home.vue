<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import { api } from '../../api';
import AdminNav from '../../components/AdminNav.vue';
import type { StyleSummary } from '../../types';
import { clearAuth, getProfile, guard } from '../../utils/auth';
import { formatMoney, formatQuantity } from '../../utils/money';
import { confirm, prompt, toast, toastError } from '../../utils/request';

/** 管理工作台：4 指标 + 待办 + 常用操作 + 生产中款式（无「最近操作」） */
const data = ref<Awaited<ReturnType<typeof api.adminDashboard>> | null>(null);
const productionStyles = ref<StyleSummary[]>([]);
const loading = ref(true);
const errorText = ref('');
const profile = getProfile();

const unpricedStyleCount = computed(
  () => productionStyles.value.filter((item) => item.hasUnpriced).length,
);

const productionPreview = computed(() => productionStyles.value.slice(0, 6));

async function load(): Promise<void> {
  loading.value = true;
  errorText.value = '';
  try {
    const [dashboard, styles] = await Promise.all([
      api.adminDashboard(),
      api.adminStyles({ status: 'production', pageSize: 100 }),
    ]);
    data.value = dashboard;
    productionStyles.value = styles.items;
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

function go(url: string): void {
  uni.navigateTo({ url });
}

function goStyle(id: string): void {
  uni.navigateTo({ url: `/pages/admin/styles/detail?id=${id}` });
}

async function logout(): Promise<void> {
  const ok = await confirm('退出登录后需要重新扫码/微信登录，是否继续？', '退出');
  if (!ok) return;
  clearAuth();
  uni.reLaunch({ url: '/pages/login/index' });
}

async function setWebPassword(): Promise<void> {
  const input = await prompt('设置 Web 管理密码（至少 8 位）', '用于电脑浏览器登录管理后台');
  if (input === null) return;
  if (input.trim().length < 8) {
    toast('密码至少 8 位');
    return;
  }
  try {
    const result = await api.setWebPassword(input.trim());
    toast(result.message, 'success');
  } catch (error) {
    toastError(error);
  }
}

function deliveryText(value: string | null | undefined): string {
  return value || '—';
}

function quantityText(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${formatQuantity(value)} 件`;
}
</script>

<template>
  <view class="page with-nav">
    <view class="hero">
      <view class="row between">
        <view>
          <view class="hello">{{ data?.company.name || profile?.companyName || '公司' }}</view>
          <view class="sub">管理员 {{ data?.company.adminName || profile?.name || '' }}</view>
        </view>
        <view class="switch" @click="logout">切换身份</view>
      </view>
    </view>

    <!-- 加载骨架 -->
    <view v-if="loading && !data">
      <view class="grid-2">
        <view v-for="index in 4" :key="index" class="skeleton-card">
          <view class="skeleton skeleton-line w40"></view>
          <view class="skeleton skeleton-line w60"></view>
        </view>
      </view>
      <view class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
    </view>

    <!-- 失败重试 -->
    <view v-else-if="errorText && !data" class="error-state">
      <view class="error-text">{{ errorText }}</view>
      <button class="btn primary" @click="load">重新加载</button>
    </view>

    <template v-else>
      <!-- 生产概况 -->
      <view class="grid-2 metrics">
        <view class="stat-box" @click="go('/pages/admin/styles/index')">
          <view class="stat-label">生产中款式</view>
          <view class="stat-value">{{ data?.styles.production ?? 0 }}</view>
          <view class="muted small">已完成 {{ data?.styles.completed ?? 0 }}</view>
        </view>
        <view class="stat-box" @click="go('/pages/admin/review')">
          <view class="stat-label">待审核报工</view>
          <view class="stat-value">{{ data?.reports.pending ?? 0 }}</view>
          <view class="muted small">今日通过 {{ data?.reports.todayApproved ?? 0 }} 条</view>
        </view>
        <view class="stat-box" @click="go('/pages/admin/disputes')">
          <view class="stat-label">待处理争议</view>
          <view class="stat-value">{{ data?.disputes.pending ?? 0 }}</view>
          <view class="muted small">未处理会阻止款式完成</view>
        </view>
        <view class="stat-box" @click="go('/pages/admin/styles/index?status=production')">
          <view class="stat-label">未定价工序款数</view>
          <view class="stat-value" :class="{ danger: unpricedStyleCount > 0 }">
            {{ unpricedStyleCount }}
          </view>
          <view class="muted small">完成前必须补价</view>
        </view>
      </view>

      <!-- 待办 -->
      <view class="card">
        <view class="card-title">待办</view>
        <view class="list-row" @click="go('/pages/admin/review')">
          <view class="row todo-left">
            <text>报工审核</text>
            <text v-if="(data?.reports.pending ?? 0) > 0" class="tag tag-warning">
              {{ data?.reports.pending }} 条待审
            </text>
          </view>
          <text class="arrow">›</text>
        </view>
        <view class="list-row" @click="go('/pages/admin/disputes')">
          <view class="row todo-left">
            <text>争议处理</text>
            <text v-if="(data?.disputes.pending ?? 0) > 0" class="tag tag-danger">
              {{ data?.disputes.pending }} 条待处理
            </text>
          </view>
          <text class="arrow">›</text>
        </view>
        <view class="list-row" @click="go('/pages/admin/settlement')">
          <view class="row todo-left">
            <text>工资结算</text>
            <text class="tag tag-primary">
              ¥{{ formatMoney(data?.settlements.pendingAmount) }}
            </text>
          </view>
          <text class="arrow">›</text>
        </view>
      </view>

      <!-- 常用操作 -->
      <view class="card">
        <view class="card-title">常用操作</view>
        <view class="quick-grid">
          <view class="quick primary" @click="go('/pages/admin/styles/create')">
            <view class="quick-title">创建款式</view>
            <view class="quick-sub">录工序、设范围</view>
          </view>
          <view class="quick" @click="go('/pages/admin/bundles/index')">
            <view class="quick-title">录入捆号</view>
            <view class="quick-sub">单条 / 文本批量</view>
          </view>
          <view class="quick" @click="go('/pages/admin/proxy')">
            <view class="quick-title">管理员代报</view>
            <view class="quick-sub">代员工报工</view>
          </view>
          <view class="quick" @click="go('/pages/admin/settlement')">
            <view class="quick-title">工资结算</view>
            <view class="quick-sub">单人 / 批量</view>
          </view>
          <view class="quick" @click="go('/pages/admin/employees/index')">
            <view class="quick-title">员工管理</view>
            <view class="quick-sub">档案 / 车间 / 停用</view>
          </view>
          <view class="quick" @click="go('/pages/admin/workshops/index')">
            <view class="quick-title">车间管理</view>
            <view class="quick-sub">新建 / 编辑</view>
          </view>
        </view>
      </view>

      <!-- 生产中款式 -->
      <view class="card">
        <view class="row between">
          <view class="card-title">生产中款式</view>
          <text class="link" @click="go('/pages/admin/styles/index')">全部 ›</text>
        </view>

        <view v-if="productionPreview.length === 0" class="empty-state">
          还没有生产中的款式，先创建款式并录入捆号
        </view>

        <view
          v-for="style in productionPreview"
          :key="style.id"
          class="style-row"
          @click="goStyle(style.id)"
        >
          <view class="row between">
            <view class="style-name">{{ style.name }}</view>
            <text v-if="style.hasUnpriced" class="tag tag-warning">
              {{ style.unpricedCount }} 道未定价
            </text>
          </view>
          <view class="style-meta">
            {{ style.styleNo }} · 客户 {{ style.customerName || '未填写' }}
          </view>
          <view class="style-meta">
            {{ quantityText(style.orderQuantity) }} · 交期 {{ deliveryText(style.expectedDeliveryDate) }}
          </view>
        </view>

        <view class="muted small hint">工价修改只影响未结算工资；已结算金额保持不变。</view>
      </view>

      <!-- 更多管理 -->
      <view class="card">
        <view class="card-title">更多管理</view>
        <view class="list-row" @click="go('/pages/admin/payroll')">
          <text>工资统计</text>
          <text class="arrow">›</text>
        </view>
        <view class="list-row" @click="go('/pages/admin/company/index')">
          <text>公司管理</text>
          <text class="arrow">›</text>
        </view>
        <view class="list-row" @click="setWebPassword">
          <text>设置 Web 管理密码</text>
          <text class="arrow">›</text>
        </view>
      </view>
    </template>

    <AdminNav active="home" />
  </view>
</template>

<style scoped lang="scss">
@use '../../styles/tokens' as *;

.page {
  padding-bottom: 180rpx;
}

.hero {
  background: $c-primary;
  color: #ffffff;
  border-radius: $radius-card;
  padding: 32rpx;
  margin-bottom: 20rpx;
}

.hello {
  font-size: 34rpx;
  font-weight: 700;
}

.sub {
  font-size: $font-tag;
  opacity: 0.85;
  margin-top: 6rpx;
}

.switch {
  font-size: $font-tag;
  background: rgba(255, 255, 255, 0.18);
  padding: 10rpx 20rpx;
  border-radius: $radius-tag;
}

.metrics {
  margin-bottom: 20rpx;
}

.danger {
  color: $c-danger;
}

.todo-left {
  gap: 16rpx;
}

.quick-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16rpx;
}

.quick {
  background: #f4f7f5;
  border-radius: $radius-control;
  padding: 22rpx;
}

.quick.primary {
  background: $c-primary-soft;
}

.quick-title {
  font-size: $font-body;
  font-weight: 600;
  color: $c-text;
}

.quick-sub {
  font-size: $font-tag;
  color: $c-text-sub;
  margin-top: 6rpx;
}

.style-row {
  padding: 22rpx 0;
  border-bottom: 1rpx solid $c-border;
}

.style-row:last-of-type {
  border-bottom: none;
}

.style-name {
  font-size: $font-body;
  font-weight: 600;
}

.style-meta {
  font-size: $font-tag;
  color: $c-text-sub;
  margin-top: 8rpx;
}

.hint {
  margin-top: 12rpx;
}

.link {
  color: $c-primary;
  font-size: $font-sub;
}

.arrow {
  color: $c-text-sub;
  font-size: 32rpx;
}
</style>

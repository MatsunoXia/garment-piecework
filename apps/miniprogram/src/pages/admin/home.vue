
<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import { api } from '../../api';
import AdminNav from '../../components/AdminNav.vue';
import AppIcon from '../../components/AppIcon.vue';
import type { StyleSummary } from '../../types';
import { clearAuth, getProfile, guard } from '../../utils/auth';
import { formatMoney, formatQuantity } from '../../utils/money';
import { confirm, prompt, toast, toastError } from '../../utils/request';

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
  uni.navigateTo({
    url: `/pages/admin/styles/detail?id=${id}`,
  });
}

async function logout(): Promise<void> {
  const ok = await confirm(
    '退出登录后需要重新扫码/微信登录，是否继续？',
    '退出',
  );

  if (!ok) return;

  clearAuth();
  uni.reLaunch({ url: '/pages/login/index' });
}

async function setWebPassword(): Promise<void> {
  const input = await prompt(
    '设置 Web 管理密码（至少 8 位）',
    '用于电脑浏览器登录管理后台',
  );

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
  return value === null || value === undefined
    ? '—'
    : `${formatQuantity(value)} 件`;
}
</script>

<template>
  <view class="page with-nav">

    <!-- 顶部公司信息 -->
    <view class="hero">
      <view class="row between">
        <view>
          <view class="hello">
            {{ data?.company.name || profile?.companyName || '公司' }}
          </view>
          <view class="sub">
            {{ data?.company.adminName || profile?.name || '' }}
          </view>
        </view>

        <!-- <view class="switch" @click="logout">
          切换身份
        </view> -->
      </view>
    </view>

    <!-- 加载状态 -->
    <view v-if="loading && !data">
      <view class="grid-2">
        <view
          v-for="index in 4"
          :key="index"
          class="skeleton-card"
        >
          <view class="skeleton skeleton-line w40"></view>
          <view class="skeleton skeleton-line w60"></view>
        </view>
      </view>

      <view class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
    </view>

    <!-- 加载失败 -->
    <view v-else-if="errorText && !data" class="error-state">
      <view class="error-text">{{ errorText }}</view>
      <button class="btn primary" @click="load">
        重新加载
      </button>
    </view>

    <template v-else>

      <!-- 一、待处理事项：管理员每天必须清掉的三件事 -->
      <view class="card todo-card">
        <view class="card-title">待处理事项</view>

        <view
          class="list-row"
          @click="go('/pages/admin/review')"
        >
          <view class="row todo-left">
            <AppIcon name="review" :size="17" />
            <text>报工审核</text>
          </view>
          <view class="row todo-right">
            <text
              class="tag"
              :class="(data?.reports.pending ?? 0) > 0 ? 'tag-warning' : 'tag-muted'"
            >
              {{ data?.reports.pending ?? 0 }} 条
            </text>
            <text class="arrow">›</text>
          </view>
        </view>

        <view
          class="list-row"
          @click="go('/pages/admin/disputes')"
        >
          <view class="row todo-left">
            <AppIcon name="dispute" :size="17" />
            <text>争议处理</text>
          </view>
          <view class="row todo-right">
            <text
              class="tag"
              :class="(data?.disputes.pending ?? 0) > 0 ? 'tag-danger' : 'tag-muted'"
            >
              {{ data?.disputes.pending ?? 0 }} 条
            </text>
            <text class="arrow">›</text>
          </view>
        </view>

        <view
          class="list-row"
          @click="go('/pages/admin/settlement')"
        >
          <view class="row todo-left">
            <AppIcon name="settlement" :size="17" />
            <text>待结算工资</text>
          </view>
          <view class="row todo-right">
            <text class="amount-text">
              ¥{{ formatMoney(data?.settlements.pendingAmount) }}
            </text>
            <text class="arrow">›</text>
          </view>
        </view>
      </view>

      <!-- 二、常用操作：两行三列，图标在上文字在下 -->
      <view class="card quick-card">
        <view class="card-title">常用操作</view>

        <view class="quick-grid">

          <view
            class="quick-item"
            @click="go('/pages/admin/styles/create')"
          >
            <AppIcon name="add" :size="24" color="#167D75" />
            <view class="quick-title">创建款式</view>
          </view>

          <view
            class="quick-item"
            @click="go('/pages/admin/bundles/index')"
          >
            <AppIcon name="upload" :size="24" color="#167D75" />
            <view class="quick-title">录入捆号</view>
          </view>

          <view
            class="quick-item"
            @click="go('/pages/admin/proxy')"
          >
            <AppIcon name="report" :size="24" color="#167D75" />
            <view class="quick-title">管理员代报</view>
          </view>

          <view
            class="quick-item"
            @click="go('/pages/admin/settlement')"
          >
            <AppIcon name="wage" :size="24" color="#167D75" />
            <view class="quick-title">工资结算</view>
          </view>

          <view
            class="quick-item"
            @click="go('/pages/admin/employees/index')"
          >
            <AppIcon name="employee" :size="24" color="#167D75" />
            <view class="quick-title">员工管理</view>
          </view>

          <view
            class="quick-item"
            @click="go('/pages/admin/workshops/index')"
          >
            <AppIcon name="workshop" :size="24" color="#167D75" />
            <view class="quick-title">车间管理</view>
          </view>

        </view>
      </view>

      <!-- 三、生产中款式：只做预览，明细进款式详情 -->
      <view class="card">
        <view class="row between section-head">
          <view class="card-title">生产中款式</view>
          <text
            class="link"
            @click="go('/pages/admin/styles/index')"
          >
            全部 {{ data?.styles.production ?? 0 }} 款 ›
          </text>
        </view>

        <view
          v-if="unpricedStyleCount > 0"
          class="notice-row"
          @click="go('/pages/admin/styles/index?status=production')"
        >
          <AppIcon name="dispute" :size="15" color="#C97A15" />
          <text>{{ unpricedStyleCount }} 个款式还有未定价工序，完成后无法补价</text>
        </view>

        <view
          v-if="productionPreview.length === 0"
          class="empty-state"
        >
          还没有生产中的款式，先创建款式并录入捆号
        </view>

        <view
          v-for="style in productionPreview"
          :key="style.id"
          class="style-row"
          @click="goStyle(style.id)"
        >
          <view class="row between">
            <view class="style-name">
              {{ style.name }}
            </view>

            <text
              v-if="style.hasUnpriced"
              class="tag tag-warning"
            >
              {{ style.unpricedCount }} 道未定价
            </text>
          </view>

          <view class="style-meta">
            {{ style.styleNo }} · 客户 {{ style.customerName || '未填写' }}
          </view>

          <view class="style-meta">
            {{ quantityText(style.orderQuantity) }}
            · 交期 {{ deliveryText(style.expectedDeliveryDate) }}
          </view>
        </view>
      </view>

      <!-- 四、更多管理 -->
      <!-- <view class="card">
        <view class="card-title">更多管理</view>

        <view
          class="list-row"
          @click="go('/pages/admin/payroll')"
        >
          <text>工资统计</text>
          <text class="arrow">›</text>
        </view>

        <view
          class="list-row"
          @click="go('/pages/admin/company/index')"
        >
          <text>公司管理</text>
          <text class="arrow">›</text>
        </view>

        <view
          class="list-row"
          @click="setWebPassword"
        >
          <text>设置 Web 管理密码</text>
          <text class="arrow">›</text>
        </view>
      </view> -->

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

.todo-card .list-row:last-child {
  border-bottom: none;
}

.todo-left {
  gap: 14rpx;
}

.todo-right {
  gap: 10rpx;
}

.amount-text {
  font-size: $font-body;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.section-head {
  margin-bottom: 8rpx;
}

/* 未定价提醒：弱化底色，不抢主操作 */
.notice-row {
  display: flex;
  align-items: center;
  gap: 10rpx;
  padding: 16rpx 18rpx;
  margin-bottom: 8rpx;
  background: $c-warning-soft;
  border-radius: $radius-control;
  font-size: $font-tag;
  color: $c-warning;
  line-height: 1.4;
}

/* 常用操作 */
.quick-card {
  padding-bottom: 24rpx;
}

.quick-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12rpx 8rpx;
}

.quick-item {
  min-height: 132rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12rpx;
  padding: 16rpx 6rpx;
  border-radius: $radius-control;
  background: #f4f7f5;
  box-sizing: border-box;
}

.quick-item:active {
  background: $c-primary-soft;
  opacity: 0.8;
}

.quick-title {
  font-size: 25rpx;
  font-weight: 500;
  color: $c-text;
  text-align: center;
  line-height: 1.4;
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

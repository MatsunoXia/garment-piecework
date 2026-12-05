<script setup lang="ts">
/**
 * 管理员端底部导航：首页 / 款式 / 捆号 / 审核 / 我的。
 * 图标统一走 AppIcon，与 Web 左侧导航语义一致，不再使用 Unicode 字符。
 */
import AppIcon from './AppIcon.vue';

const props = defineProps<{ active: 'home' | 'styles' | 'bundles' | 'review' | 'company' }>();

const items = [
  { key: 'home', label: '首页', icon: 'house', url: '/pages/admin/home' },
  { key: 'styles', label: '款式', icon: 'style', url: '/pages/admin/styles/index' },
  { key: 'bundles', label: '捆号', icon: 'bundle', url: '/pages/admin/bundles/index' },
  { key: 'review', label: '审核', icon: 'review', url: '/pages/admin/review' },
  { key: 'company', label: '我的', icon: 'profile', url: '/pages/admin/company/index' },
] as const;

function go(url: string): void {
  uni.reLaunch({ url });
}
</script>

<template>
  <view class="bottom-nav">
    <view
      v-for="item in items"
      :key="item.key"
      class="nav-item"
      :class="{ active: props.active === item.key }"
      @click="go(item.url)"
    >
      <view class="nav-icon">
        <AppIcon :name="item.icon" :size="22" :active="props.active === item.key" />
      </view>
      <text>{{ item.label }}</text>
    </view>
  </view>
</template>

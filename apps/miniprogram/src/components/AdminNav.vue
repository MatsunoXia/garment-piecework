<script setup lang="ts">
const props = defineProps<{ active: 'home' | 'styles' | 'bundles' | 'review' | 'company' }>();

const items = [
  { key: 'home', label: '首页', icon: '⌂', url: '/pages/admin/home' },
  { key: 'styles', label: '款式', icon: '◈', url: '/pages/admin/styles/index' },
  { key: 'bundles', label: '捆号', icon: '#', url: '/pages/admin/bundles/index' },
  { key: 'review', label: '审核', icon: '✓', url: '/pages/admin/review' },
  { key: 'company', label: '我的', icon: '☺', url: '/pages/admin/company/index' },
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
      <text class="nav-dot">{{ item.icon }}</text>
      <text>{{ item.label }}</text>
    </view>
  </view>
</template>

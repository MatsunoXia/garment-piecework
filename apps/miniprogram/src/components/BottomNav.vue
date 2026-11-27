<script setup lang="ts">
/**
 * 员工端底部导航：报工 / 记录 / 工资 / 我的（5 → 4 项，首页移出导航）。
 * `active` 保留 `home` 联合类型，兼容尚未改造的旧页面。
 */
const props = defineProps<{
  active: 'home' | 'report' | 'reports' | 'wages' | 'profile';
}>();

const items = [
  { key: 'report', label: '报工', icon: '＋', url: '/pages/employee/report' },
  { key: 'reports', label: '记录', icon: '☰', url: '/pages/employee/reports' },
  { key: 'wages', label: '工资', icon: '¥', url: '/pages/employee/wages' },
  { key: 'profile', label: '我的', icon: '☺', url: '/pages/employee/profile' },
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

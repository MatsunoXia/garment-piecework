<script setup lang="ts">
/**
 * 员工端底部导航：报工 / 记录 / 工资 / 我的（5 → 4 项，首页移出导航）。
 * 图标统一走 AppIcon（语义名 → uni-icons），选中态切换实心图标 + 主色。
 * `active` 保留 `home` 联合类型，兼容尚未改造的旧页面。
 */
import AppIcon from './AppIcon.vue';

const props = defineProps<{
  active: 'home' | 'report' | 'reports' | 'wages' | 'profile';
}>();

const items = [
  { key: 'report', label: '报工', icon: 'report', url: '/pages/employee/report' },
  { key: 'reports', label: '记录', icon: 'log', url: '/pages/employee/reports' },
  { key: 'wages', label: '工资', icon: 'wage', url: '/pages/employee/wages' },
  { key: 'profile', label: '我的', icon: 'profile', url: '/pages/employee/profile' },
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

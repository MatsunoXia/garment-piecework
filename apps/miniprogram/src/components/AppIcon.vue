/**
 * 统一图标组件（小程序）
 *
 * 基于 uni-ui 的 uni-icons（图标字体，微信小程序可正常渲染），
 * 业务代码只使用语义名称，不直接依赖图标字体类名。
 *
 * 与 Web 端 AppIcon 的语义保持一致：
 *   house=首页 style=款式 bundle=捆号 employee=员工 workshop=车间
 *   report=报工 review=审核 dispute=争议 wage=工资 settlement=结算
 *   setting=设置 log=日志 template=模板 group=分组 admin=管理员
 *
 * 选中态自动切换为实心图标（-filled），避免用颜色单独表达状态。
 */
<script setup lang="ts">
import { computed } from 'vue';

interface IconSpec {
  /** 线性图标（未选中） */
  base: string;
  /** 实心图标（选中） */
  filled?: string;
}

/** 语义名 → uni-icons font_class */
const registry: Record<string, IconSpec> = {
  // 导航
  house: { base: 'home', filled: 'home-filled' },
  style: { base: 'shop', filled: 'shop-filled' },
  bundle: { base: 'list', filled: 'list' },
  employee: { base: 'staff', filled: 'staff-filled' },
  workshop: { base: 'gear', filled: 'gear-filled' },
  report: { base: 'compose', filled: 'compose' },
  review: { base: 'checkmarkempty', filled: 'checkbox-filled' },
  dispute: { base: 'flag', filled: 'flag-filled' },
  wage: { base: 'wallet', filled: 'wallet-filled' },
  settlement: { base: 'medal', filled: 'medal-filled' },
  setting: { base: 'settings', filled: 'settings-filled' },
  log: { base: 'paperplane', filled: 'paperplane-filled' },
  template: { base: 'list', filled: 'list' },
  group: { base: 'tune', filled: 'tune-filled' },
  admin: { base: 'person', filled: 'person-filled' },
  company: { base: 'shop', filled: 'shop-filled' },
  profile: { base: 'person', filled: 'person-filled' },

  // 通用动作
  add: { base: 'plusempty' },
  plus: { base: 'plusempty' },
  delete: { base: 'trash' },
  edit: { base: 'compose' },
  upload: { base: 'upload' },
  search: { base: 'search' },
  close: { base: 'closeempty' },
  check: { base: 'checkmarkempty' },
  refresh: { base: 'refresh' },
  download: { base: 'download' },
  calendar: { base: 'calendar' },
  info: { base: 'info' },
  help: { base: 'help' },
  more: { base: 'more-filled' },
  arrow: { base: 'arrow-right' },
  back: { base: 'arrow-left' },
  cart: { base: 'cart' },
  contact: { base: 'contact' },
};

const props = withDefaults(
  defineProps<{
    /** 语义名称，未命中时回退为 info */
    name: string;
    /** 图标大小（px） */
    size?: number;
    /** 颜色；不传则按 active 取值 */
    color?: string;
    /** 选中态（切换实心图标 + 主色） */
    active?: boolean;
  }>(),
  { size: 18, color: '', active: false },
);

const PRIMARY = '#167D75';
const MUTED = '#89938F';

const type = computed(() => {
  const spec = registry[props.name] ?? registry.info;
  return props.active && spec.filled ? spec.filled : spec.base;
});

const resolvedColor = computed(() => props.color || (props.active ? PRIMARY : MUTED));
</script>

<template>
  <uni-icons :type="type" :size="size" :color="resolvedColor" />
</template>

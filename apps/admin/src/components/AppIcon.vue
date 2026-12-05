/**
 * 统一图标包装组件（Web）
 *
 * 设计目的：
 *   1. 业务代码只关心语义名称（house / review / settlement…），不直接依赖图标库的具体组件名；
 *   2. 图标尺寸、颜色、垂直对齐统一由本组件控制，避免各页面各写一套；
 *   3. 图标来源固定为 `@element-plus/icons-vue`，与小程序端语义一一对应（见下表的 mp 列）。
 *
 * 与小程序端的语义映射（apps/miniprogram/src/components/AppIcon.vue）保持一致：
 *   house=首页  style=款式  bundle=捆号  employee=员工  workshop=车间
 *   report=报工  review=审核  dispute=争议  wage=工资  settlement=结算
 *   setting=设置  log=日志  template=模板  group=分组  admin=管理员
 */
<script setup lang="ts">
import { computed, type Component } from 'vue';
import {
  Aim,
  Box,
  Calendar,
  Check,
  CircleCheck,
  CircleClose,
  Close,
  Coin,
  Collection,
  CreditCard,
  Delete,
  Document,
  DocumentCopy,
  Download,
  Edit,
  EditPen,
  Files,
  Filter,
  Flag,
  Grid,
  Histogram,
  House,
  InfoFilled,
  Key,
  List,
  Lock,
  Management,
  Memo,
  Menu,
  Money,
  MoreFilled,
  Notebook,
  OfficeBuilding,
  Odometer,
  Operation,
  Plus,
  PriceTag,
  Refresh,
  Search,
  Setting,
  Shop,
  Suitcase,
  SwitchButton,
  Tickets,
  TrendCharts,
  Upload,
  User,
  View,
  Wallet,
  Warning,
} from '@element-plus/icons-vue';

/** 语义名 → 图标组件 */
const registry: Record<string, Component> = {
  // 导航与主数据
  house: House,
  style: Collection,
  bundle: Files,
  employee: User,
  workshop: OfficeBuilding,
  report: EditPen,
  review: CircleCheck,
  dispute: Warning,
  wage: Wallet,
  settlement: Money,
  setting: Setting,
  log: Memo,
  template: Tickets,
  group: Grid,
  admin: Management,
  company: Shop,

  // 通用动作
  search: Search,
  plus: Plus,
  delete: Delete,
  edit: Edit,
  refresh: Refresh,
  download: Download,
  upload: Upload,
  check: Check,
  close: Close,
  'circle-close': CircleClose,
  more: MoreFilled,
  filter: Filter,
  menu: Menu,
  logout: SwitchButton,
  key: Key,
  lock: Lock,
  view: View,
  link: Flag,

  // 数据与状态
  chart: TrendCharts,
  stat: Histogram,
  money: Coin,
  pay: CreditCard,
  price: PriceTag,
  calendar: Calendar,
  info: InfoFilled,
  document: Document,
  copy: DocumentCopy,
  list: List,
  notebook: Notebook,
  box: Box,
  order: Operation,
  odometer: Odometer,
  target: Aim,
  level: Suitcase,
};

const props = withDefaults(
  defineProps<{
    /** 语义名称，未命中时回退为 document 图标 */
    name: string;
    /** 尺寸（px），默认 16 */
    size?: number;
    /** 颜色，默认继承 currentColor（跟随文字色） */
    color?: string;
  }>(),
  { size: 16, color: '' },
);

const icon = computed<Component>(() => registry[props.name] ?? Document);
const style = computed(() => ({
  width: `${props.size}px`,
  height: `${props.size}px`,
  color: props.color || 'currentColor',
}));
</script>

<template>
  <span class="app-icon" :style="style" aria-hidden="true">
    <component :is="icon" />
  </span>
</template>

<style scoped>
.app-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  line-height: 1;
  vertical-align: -0.15em;
}
.app-icon :deep(svg) {
  width: 100%;
  height: 100%;
  fill: currentColor;
}
</style>

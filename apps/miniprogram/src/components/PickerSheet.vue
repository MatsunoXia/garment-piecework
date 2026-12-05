<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import BottomSheet from './BottomSheet.vue';
import { toast } from '../utils/request';

/**
 * 选择器弹窗（复用 BottomSheet）。
 *
 * - `v-model` 传 **id**，不是数组下标（避免 `list[Number($event.detail.value)]` 丢失选中）。
 * - 支持搜索（300ms 防抖）、分组 chips、常用/全部、禁用项灰显 + 点击提示。
 */
interface PickerItem {
  id: string;
  label: string;
  description?: string;
  group?: string | null;
  disabled?: boolean;
  disabledText?: string;
}

const props = withDefaults(
  defineProps<{
    modelValue?: string | null;
    items: PickerItem[];
    title?: string;
    placeholder?: string;
    searchable?: boolean;
    groups?: string[];
    commonIds?: string[];
    emptyText?: string;
    disabledText?: string;
    dirty?: boolean;
    /** 受控打开（父页面需要程序化唤起时传入） */
    visible?: boolean | null;
    /** 是否显示触发框（纯受控场景可隐藏） */
    showTrigger?: boolean;
  }>(),
  {
    modelValue: null,
    title: '请选择',
    placeholder: '请选择',
    searchable: true,
    groups: () => [],
    commonIds: () => [],
    emptyText: '暂无可选内容',
    disabledText: '暂不可选',
    dirty: false,
    visible: null,
    showTrigger: true,
  },
);

const emit = defineEmits<{
  (event: 'update:modelValue', value: string): void;
  (event: 'change', item: PickerItem): void;
  (event: 'update:visible', value: boolean): void;
}>();

const open = ref(false);
const rawKeyword = ref('');
const keyword = ref('');
const activeGroup = ref('');
const activeTab = ref<'common' | 'all'>('all');

let searchTimer: ReturnType<typeof setTimeout> | null = null;

watch(rawKeyword, (value) => {
  if (searchTimer !== null) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    keyword.value = value.trim();
    searchTimer = null;
  }, 300);
});

watch(
  () => props.modelValue,
  () => {
    activeTab.value = 'all';
    activeGroup.value = '';
    rawKeyword.value = '';
    keyword.value = '';
  },
);

watch(
  () => props.visible,
  (value) => {
    if (typeof value !== 'boolean') return;
    if (value) {
      openSheet();
      return;
    }
    open.value = false;
  },
);

const selectedItem = computed(
  () => props.items.find((item) => item.id === props.modelValue) ?? null,
);

const hasCommon = computed(() => props.commonIds.length > 0);

const baseItems = computed(() => {
  if (activeTab.value === 'common') {
    const ids = new Set(props.commonIds);
    return props.items.filter((item) => ids.has(item.id));
  }
  return props.items;
});

const filteredItems = computed(() => {
  const word = keyword.value.toLowerCase();
  return baseItems.value.filter((item) => {
    if (activeGroup.value && (item.group ?? '') !== activeGroup.value) return false;
    if (!word) return true;
    const haystack = `${item.label} ${item.description ?? ''} ${item.group ?? ''}`.toLowerCase();
    return haystack.includes(word);
  });
});

function openSheet(): void {
  open.value = true;
  activeTab.value = hasCommon.value ? 'common' : 'all';
}

function closeSheet(): void {
  open.value = false;
  emit('update:visible', false);
}

function choose(item: PickerItem): void {
  if (item.disabled) {
    toast(item.disabledText || props.disabledText);
    return;
  }
  emit('update:modelValue', item.id);
  emit('change', item);
  open.value = false;
  emit('update:visible', false);
}

function switchTab(tab: 'common' | 'all'): void {
  activeTab.value = tab;
}

function switchGroup(group: string): void {
  activeGroup.value = activeGroup.value === group ? '' : group;
}

function clearKeyword(): void {
  rawKeyword.value = '';
  keyword.value = '';
}
</script>

<template>
  <view class="picker">
    <view
      v-if="showTrigger"
      class="picker-box"
      :class="{ placeholder: !selectedItem }"
      @click="openSheet"
    >
      <text class="picker-value">{{ selectedItem?.label || placeholder }}</text>
      <text class="picker-arrow">›</text>
    </view>

    <BottomSheet
      v-model:show="open"
      :title="title"
      mask-closable
      :dirty="dirty"
      max-height="65vh"
      @close="closeSheet"
    >
      <view v-if="searchable" class="search-bar">
        <input
          v-model="rawKeyword"
          class="search-input"
          confirm-type="search"
          :placeholder="`搜索${title}`"
        />
        <text v-if="rawKeyword" class="search-clear" @click="clearKeyword">清除</text>
      </view>

      <view v-if="hasCommon" class="tabs">
        <view class="tab" :class="{ active: activeTab === 'common' }" @click="switchTab('common')">
          常用
        </view>
        <view class="tab" :class="{ active: activeTab === 'all' }" @click="switchTab('all')">
          全部
        </view>
      </view>

      <view v-if="groups.length > 0" class="group-row">
        <text
          v-for="group in groups"
          :key="group"
          class="chip"
          :class="{ active: activeGroup === group }"
          @click="switchGroup(group)"
        >
          {{ group }}
        </text>
      </view>

      <view v-if="filteredItems.length === 0" class="empty-state">{{ emptyText }}</view>

      <view
        v-for="item in filteredItems"
        :key="item.id"
        class="pick-row"
        :class="{ disabled: item.disabled, active: item.id === modelValue }"
        @click="choose(item)"
      >
        <view class="pick-main">
          <view class="pick-label">{{ item.label }}</view>
          <view v-if="item.description" class="pick-desc">{{ item.description }}</view>
        </view>
        <text v-if="item.disabled" class="tag tag-muted">
          {{ item.disabledText || disabledText }}
        </text>
        <text v-else-if="item.id === modelValue" class="pick-check">✓</text>
      </view>
    </BottomSheet>
  </view>
</template>

<style scoped lang="scss">
@use '../styles/tokens' as *;

/* 触发器在栅格/弹性布局里必须可收缩，否则长文本会把右侧控件挤出屏幕 */
.picker {
  min-width: 0;
  width: 100%;
}

.group-row {
  margin-bottom: 8rpx;
}

.pick-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 24rpx 20rpx;
  border-radius: $radius-control;
  border: 1rpx solid $c-border;
  margin-bottom: 12rpx;
  background: $c-card;
}

.pick-row.active {
  border-color: $c-primary;
  background: $c-primary-soft;
}

.pick-row.disabled {
  background: #f7f9f8;
}

.pick-main {
  flex: 1;
  min-width: 0;
}

.pick-label {
  font-size: $font-body;
  color: $c-text;
}

.pick-row.disabled .pick-label {
  color: $c-text-sub;
}

.pick-desc {
  font-size: $font-tag;
  color: $c-text-sub;
  margin-top: 6rpx;
}

.pick-check {
  color: $c-primary;
  font-size: $font-body;
  font-weight: 700;
  margin-left: 16rpx;
}
</style>

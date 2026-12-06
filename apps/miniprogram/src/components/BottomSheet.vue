<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';

/**
 * 统一底部弹窗。
 *
 * 设计要点（增量 PRD R1 / AC-01~AC-05）：
 * - mask 与 panel 是兄弟节点；mask 只做遮罩，不通过 @click.self 关闭；
 *   仅 `maskClosable && !dirty` 时点击遮罩才关闭。
 * - panel 底部固定，内部 scroll-view 承载内容，footer 吸底独立。
 * - mask 上 catchtouchmove 阻断穿透滚动；打开/关闭记录并恢复页面滚动位置。
 * - 键盘弹起时抬升 panel，关闭时取消监听。
 * - dirty 时关闭需二次确认，避免误触丢失已填内容。
 * - 单实例：打开时广播 `bottom-sheet:open`，其他实例自动关闭。
 * - 动画 180ms。
 */
const props = withDefaults(
  defineProps<{
    show: boolean;
    title?: string;
    maskClosable?: boolean;
    dirty?: boolean;
    maxHeight?: string;
    showClose?: boolean;
    /** 是否渲染吸底 footer（小程序端不用 $slots 判断，避免编译差异） */
    showFooter?: boolean;
  }>(),
  {
    title: '',
    maskClosable: false,
    dirty: false,
    maxHeight: '80vh',
    showClose: true,
    showFooter: false,
  },
);

const emit = defineEmits<{
  (event: 'update:show', value: boolean): void;
  (event: 'close'): void;
}>();

interface KeyboardRes {
  height: number;
}

interface UniKeyboardApi {
  onKeyboardHeightChange?: (handler: (res: KeyboardRes) => void) => void;
  offKeyboardHeightChange?: (handler: (res: KeyboardRes) => void) => void;
}

const ANIMATION_MS = 180;
const OPEN_EVENT = 'bottom-sheet:open';

let sequence = 0;
const instanceId = `bottom-sheet-${Date.now()}-${++sequence}`;

const visible = ref(false);
/** 关闭中：仅用于播放退场动画，不参与「是否可见」的判断 */
const closing = ref(false);
const keyboardHeight = ref(0);
const savedScrollTop = ref(0);

let closeTimer: ReturnType<typeof setTimeout> | null = null;
let dirtyConfirming = false;

const panelStyle = computed(() => {
  const kb = keyboardHeight.value;
  if (kb <= 0) return { maxHeight: props.maxHeight };
  // 键盘弹起时把面板整体抬到键盘上方，并压缩高度，避免顶部被挤出屏幕
  return {
    bottom: `${kb}px`,
    maxHeight: `calc(100vh - ${kb}px - 120rpx)`,
  };
});

const bodyHeight = computed(() => {
  // 头部约 90rpx；有吸底按钮区时再预留约 190rpx（含安全区）
  const reserved = props.showFooter ? '280rpx' : '180rpx';
  const kb = keyboardHeight.value;
  if (kb > 0) {
    return `calc(100vh - ${kb}px - 120rpx - ${reserved})`;
  }
  return `calc(${props.maxHeight} - ${reserved})`;
});

const bodyStyle = computed(() => ({
  // 小程序端 scroll-view 需要明确高度才能形成滚动容器，单靠 max-height 不生效
  height: bodyHeight.value,
  maxHeight: bodyHeight.value,
}));

function clearCloseTimer(): void {
  if (closeTimer !== null) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
}

function onKeyboardChange(res: KeyboardRes): void {
  keyboardHeight.value = res.height ?? 0;
}

function keyboardApi(): UniKeyboardApi {
  return uni as unknown as UniKeyboardApi;
}

function bindKeyboard(): void {
  keyboardApi().onKeyboardHeightChange?.(onKeyboardChange);
}

function unbindKeyboard(): void {
  keyboardApi().offKeyboardHeightChange?.(onKeyboardChange);
  keyboardHeight.value = 0;
}

function rememberScrollTop(): void {
  try {
    uni
      .createSelectorQuery()
      .selectViewport()
      .scrollOffset((res) => {
        const offset = res as unknown as { scrollTop?: number };
        savedScrollTop.value = offset?.scrollTop ?? 0;
      })
      .exec();
  } catch {
    savedScrollTop.value = 0;
  }
}

function restoreScrollTop(): void {
  uni.pageScrollTo({ scrollTop: savedScrollTop.value, duration: 0 });
}

function openSheet(): void {
  clearCloseTimer();
  rememberScrollTop();
  closing.value = false;
  // 面板默认就在可视位置，入场动画交给 CSS keyframes。
  // 不再用 nextTick 切类控制可见性：小程序端 nextTick 早于真实渲染，
  // 一旦类名没生效，面板会停在 translateY(100%) 上，表现为「点了没反应且无报错」。
  visible.value = true;
  bindKeyboard();
  uni.$emit(OPEN_EVENT, instanceId);
}

function hideSheet(): void {
  closing.value = true;
  unbindKeyboard();
  clearCloseTimer();
  closeTimer = setTimeout(() => {
    visible.value = false;
    closing.value = false;
    closeTimer = null;
    restoreScrollTop();
  }, ANIMATION_MS);
}

function close(): void {
  emit('update:show', false);
  emit('close');
}

/** 显式关闭入口（X / 取消按钮）：dirty 时二次确认 */
function requestClose(): void {
  if (dirtyConfirming) return;

  if (!props.dirty) {
    close();
    return;
  }

  dirtyConfirming = true;
  uni.showModal({
    title: '请确认',
    content: '放弃已填写的内容？',
    confirmText: '放弃',
    cancelText: '继续填写',
    success: (result) => {
      dirtyConfirming = false;
      if (result.confirm) close();
    },
    fail: () => {
      dirtyConfirming = false;
    },
  });
}

/** 点击遮罩：仅 maskClosable 且无未保存内容时关闭 */
function onMaskTap(): void {
  if (!props.maskClosable) return;
  if (props.dirty) return;
  close();
}

/** 阻断穿透滚动 */
function noop(): void {
  // 仅用于 @touchmove.stop.prevent
}

function onOtherOpen(openedId: string): void {
  if (openedId !== instanceId && props.show) close();
}

uni.$on(OPEN_EVENT, onOtherOpen);

onUnmounted(() => {
  uni.$off(OPEN_EVENT, onOtherOpen);
  unbindKeyboard();
  clearCloseTimer();
});

watch(
  () => props.show,
  (value) => {
    if (value) {
      openSheet();
      return;
    }
    // 未展示过就不做关闭动画，避免挂载时触发 pageScrollTo
    if (visible.value) hideSheet();
  },
  { immediate: true },
);
</script>

<template>
  <view v-if="visible" class="bs-root" :class="{ 'bs-closing': closing }">
    <!-- 遮罩：只做遮罩，不通过 @click.self 关闭 -->
    <view class="bs-mask" @click="onMaskTap" @touchmove.stop.prevent="noop"></view>

    <!-- 面板：与遮罩为兄弟节点 -->
    <view class="bs-panel" :class="{ 'has-footer': showFooter }" :style="panelStyle">
      <view class="bs-head">
        <text class="bs-title">{{ title }}</text>
        <text v-if="showClose" class="bs-close" @click="requestClose">✕</text>
      </view>

      <scroll-view class="bs-body" scroll-y :style="bodyStyle">
        <view class="bs-body-inner">
          <slot />
        </view>
      </scroll-view>

      <view v-if="showFooter" class="bs-footer">
        <slot name="footer" />
      </view>
    </view>
  </view>
</template>

<style scoped lang="scss">
@use '../styles/tokens' as *;

.bs-root {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: $z-panel;
}

.bs-mask {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  background: $c-mask;
  z-index: $z-mask;
  /* 默认可见：入场靠 keyframes，退场靠 .bs-closing，不依赖 JS 切类时机 */
  opacity: 1;
  animation: bs-mask-in 180ms ease;
}

@keyframes bs-mask-in {
  from {
    opacity: 0;
  }
}

.bs-panel {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: $z-panel;
  background: $c-card;
  border-radius: $radius-card $radius-card 0 0;
  box-shadow: 0 -2rpx 8rpx rgba(38, 51, 47, 0.08);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transform: translateY(0);
  transition: transform 180ms ease;
  animation: bs-panel-in 180ms ease;
  padding-bottom: env(safe-area-inset-bottom);
}

@keyframes bs-panel-in {
  from {
    transform: translateY(100%);
  }
}

/* footer 自带安全区内边距，panel 不再重复留白 */
.bs-panel.has-footer {
  padding-bottom: 0;
}

/* 退场：由 .bs-closing 触发，180ms 后组件卸载 */
.bs-closing .bs-mask {
  opacity: 0;
  transition: opacity 180ms ease;
}

.bs-closing .bs-panel {
  transform: translateY(100%);
  animation: none;
}

.bs-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 28rpx 28rpx 12rpx;
}

.bs-title {
  font-size: 32rpx;
  font-weight: 600;
  color: $c-text;
}

.bs-close {
  font-size: 32rpx;
  color: $c-text-sub;
  padding: 8rpx 8rpx 8rpx 24rpx;
}

.bs-body {
  flex: 0 0 auto;
  box-sizing: border-box;
}

.bs-body-inner {
  padding: 8rpx 28rpx 20rpx;
}

.bs-footer {
  border-top: 1rpx solid $c-border;
  padding: 20rpx 28rpx calc(20rpx + env(safe-area-inset-bottom));
  background: $c-card;
}
</style>

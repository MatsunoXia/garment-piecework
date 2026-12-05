<script setup lang="ts">
/**
 * 二维码展示（本地 canvas 绘制，不依赖后端/微信接口）。
 *
 * 用途：邀请链接的二维码。微信小程序当前账号主体未认证，无法调用
 * `getwxacodeunlimit` 生成小程序码，因此这里用纯前端方案：
 * 二维码内容是「小程序页面路径 + 参数」，管理员可直接复制链接文本发送，
 * 也可在已发布后把内容换成 wxaurl 链接（组件无需改动）。
 *
 * 实现要点：
 * - 用 qrcode-generator 计算模块矩阵，再逐格 fillRect，兼容 mp-weixin 与 H5；
 * - canvas-id 每个实例唯一，避免同页多个二维码互相覆盖；
 * - 容器尺寸按 rpx 换算成 px 传给 canvas（mp 中 canvas 宽度需 px）。
 */
import { computed, getCurrentInstance, nextTick, onMounted, ref, watch } from 'vue';
import qrcode from 'qrcode-generator';

const props = withDefaults(
  defineProps<{
    /** 二维码内容 */
    value: string;
    /** 展示尺寸（rpx） */
    size?: number;
    /** 纠错级别 */
    level?: 'L' | 'M' | 'Q' | 'H';
  }>(),
  { size: 360, level: 'M' },
);

const instance = getCurrentInstance();
const canvasId = `qr-${Math.random().toString(36).slice(2, 10)}`;
/** px 尺寸：rpx 与 px 的比例 = 屏宽 / 750 */
const pixelSize = ref(0);

const ready = computed(() => Boolean(props.value) && pixelSize.value > 0);

function rpxToPx(rpx: number): number {
  try {
    const info = uni.getSystemInfoSync();
    return Math.round((rpx * (info.windowWidth || 375)) / 750);
  } catch {
    return Math.round((rpx * 375) / 750);
  }
}

function draw(): void {
  if (!props.value) return;
  const size = pixelSize.value;
  if (!size) return;

  const qr = qrcode(0, props.level);
  qr.addData(props.value);
  qr.make();

  const count = qr.getModuleCount();
  // 留 2 个模块的静默区，扫码更稳
  const quiet = 2;
  const total = count + quiet * 2;
  const cell = size / total;

  const ctx = uni.createCanvasContext(canvasId, instance?.proxy);
  ctx.setFillStyle('#ffffff');
  ctx.fillRect(0, 0, size, size);
  ctx.setFillStyle('#26332f');

  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (!qr.isDark(row, col)) continue;
      const x = Math.floor((col + quiet) * cell);
      const y = Math.floor((row + quiet) * cell);
      // +1 避免相邻模块之间出现缝隙
      ctx.fillRect(x, y, Math.ceil(cell) + 1, Math.ceil(cell) + 1);
    }
  }

  ctx.draw();
}

function refresh(): void {
  pixelSize.value = rpxToPx(props.size);
  void nextTick(() => {
    setTimeout(draw, 30);
  });
}

onMounted(refresh);
watch(() => [props.value, props.size], refresh);
</script>

<template>
  <view class="qr-wrap" :style="{ width: `${size}rpx`, height: `${size}rpx` }">
    <canvas
      v-if="ready"
      class="qr-canvas"
      :canvas-id="canvasId"
      :id="canvasId"
      :style="{ width: `${pixelSize}px`, height: `${pixelSize}px` }"
    />
    <view v-else class="qr-empty">链接为空</view>
  </view>
</template>

<style scoped lang="scss">
@use '../styles/tokens' as *;

.qr-wrap {
  background: #ffffff;
  border: 1rpx solid $c-border;
  border-radius: $radius-control;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.qr-canvas {
  display: block;
}

.qr-empty {
  font-size: $font-tag;
  color: $c-text-sub;
}
</style>

<script setup lang="ts">
/**
 * 通用弹窗。
 *
 * `maskClosable` 默认 **false**：输入类弹窗点击遮罩不允许关闭（PRD R-08 / AC-02），
 * 只有纯确认/纯列表类弹窗才显式传 `mask-closable`。
 */
withDefaults(
  defineProps<{
    title: string;
    wide?: boolean;
    maskClosable?: boolean;
  }>(),
  { wide: false, maskClosable: false },
);

const emit = defineEmits<{ close: [] }>();

function onMaskClick(): void {
  // 遮罩点击由 maskClosable 显式放行，避免误触清空用户输入
}
</script>

<template>
  <teleport to="body">
    <div
      class="modal-mask"
      :class="{ 'mask-closable': maskClosable }"
      @click.self="maskClosable ? emit('close') : onMaskClick()"
    >
      <div class="modal" :class="{ 'modal-lg': wide }">
        <div class="modal-head">
          <h3>{{ title }}</h3>
          <button class="close" type="button" aria-label="关闭" @click="emit('close')">×</button>
        </div>
        <div class="modal-body">
          <slot />
        </div>
        <div v-if="$slots.footer" class="modal-foot">
          <slot name="footer" />
        </div>
      </div>
    </div>
  </teleport>
</template>

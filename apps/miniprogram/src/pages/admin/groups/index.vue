<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import { api } from '../../../api';
import BottomSheet from '../../../components/BottomSheet.vue';
import type { ProcessGroup } from '../../../types';
import { guard } from '../../../utils/auth';
import { confirm, toast, toastError } from '../../../utils/request';

const rows = ref<ProcessGroup[]>([]);
const loading = ref(false);
const loadError = ref('');
const modalOpen = ref(false);
const editing = ref<ProcessGroup | null>(null);
const form = reactive({ name: '' });
const saving = ref(false);

const formDirty = computed(() => form.name !== (editing.value?.name ?? ''));

onShow(async () => {
  if (!guard('admin')) return;
  await load();
});

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    rows.value = await api.processGroups();
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载工序分组失败';
    toastError(error);
  } finally {
    loading.value = false;
  }
}

function openCreate(): void {
  editing.value = null;
  form.name = '';
  modalOpen.value = true;
}

function openEdit(row: ProcessGroup): void {
  editing.value = row;
  form.name = row.name;
  modalOpen.value = true;
}

async function save(): Promise<void> {
  if (saving.value) return;
  if (!form.name.trim()) {
    toast('请填写分组名称');
    return;
  }
  saving.value = true;
  try {
    if (editing.value) {
      await api.updateProcessGroup(editing.value.id, { name: form.name.trim() });
      toast('分组已更新', 'success');
    } else {
      await api.createProcessGroup(form.name.trim());
      toast('分组已创建', 'success');
    }
    modalOpen.value = false;
    await load();
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function remove(row: ProcessGroup): Promise<void> {
  const notice = `删除分组「${row.name}」？会先解除 ${row.usageCount} 道工序的关联，工序本身保留。`;
  if (!(await confirm(notice, '确认删除'))) return;
  try {
    await api.deleteProcessGroup(row.id);
    toast('分组已删除，工序已保留', 'success');
    await load();
  } catch (error) {
    toastError(error);
  }
}
</script>

<template>
  <view class="page">
    <view class="page-head row between">
      <view>
        <view class="page-title">工序分组</view>
        <view class="page-sub">公司级辅助分类；工序可以不分组</view>
      </view>
      <button class="btn primary sm" @click="openCreate">+ 新增分组</button>
    </view>

    <view v-if="loading && rows.length === 0">
      <view v-for="index in 3" :key="index" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
    </view>
    <view v-else-if="loadError" class="error-state">
      <view class="error-text">{{ loadError }}</view>
      <button class="btn ghost sm" @click="load">重试</button>
    </view>
    <view v-else-if="rows.length === 0" class="empty-state">
      暂无分组
      <view class="small" style="margin-top: 12rpx">可先创建「缝纫 / 后整理 / 包装」</view>
    </view>

    <view v-for="row in rows" :key="row.id" class="card">
      <view class="row between">
        <view>
          <text class="name">{{ row.name }}</text>
          <text class="muted small"> · 引用 {{ row.usageCount }} 道工序</text>
        </view>
        <view class="actions">
          <button class="btn sm" @click="openEdit(row)">编辑</button>
          <button class="btn sm danger" @click="remove(row)">删除</button>
        </view>
      </view>
    </view>

    <BottomSheet
      v-model:show="modalOpen"
      :title="editing ? '编辑分组' : '新增分组'"
      :dirty="formDirty"
      show-footer
    >
      <view class="field">
        <view class="field-label">分组名称</view>
        <input v-model="form.name" class="input" maxlength="100" :adjust-position="true" cursor-spacing="20" />
      </view>
      <view class="muted small">分组只用于筛选与展示；报工与工资按工序本身计算。</view>

      <template #footer>
        <view class="form-actions" style="margin-top: 0">
          <button class="btn ghost" :disabled="saving" @click="modalOpen = false">取消</button>
          <button class="btn primary" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存' }}</button>
        </view>
      </template>
    </BottomSheet>
  </view>
</template>

<style scoped lang="scss">
@use '../../../styles/tokens' as *;

.name {
  font-size: 32rpx;
  font-weight: 600;
}

.actions {
  display: flex;
  gap: 8rpx;
}
</style>

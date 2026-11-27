<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import { api } from '../../../api';
import BottomSheet from '../../../components/BottomSheet.vue';
import type { WorkshopRow } from '../../../types';
import { guard } from '../../../utils/auth';
import { confirm, toast, toastError } from '../../../utils/request';

const rows = ref<WorkshopRow[]>([]);
const loading = ref(false);
const loadError = ref('');
const modalOpen = ref(false);
const editing = ref<WorkshopRow | null>(null);
const form = reactive({ name: '', status: 'active' as 'active' | 'disabled' });
const saving = ref(false);

const formDirty = computed(() => {
  if (!editing.value) return form.name.trim() !== '';
  return form.name !== editing.value.name || form.status !== editing.value.status;
});

onShow(async () => {
  if (!guard('admin')) return;
  await load();
});

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    rows.value = await api.workshops();
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载车间失败';
    toastError(error);
  } finally {
    loading.value = false;
  }
}

function openCreate(): void {
  editing.value = null;
  form.name = '';
  form.status = 'active';
  modalOpen.value = true;
}

function openEdit(row: WorkshopRow): void {
  editing.value = row;
  form.name = row.name;
  form.status = row.status;
  modalOpen.value = true;
}

async function save(): Promise<void> {
  if (saving.value) return;
  if (!form.name.trim()) {
    toast('请填写车间名称');
    return;
  }
  saving.value = true;
  try {
    if (editing.value) {
      await api.updateWorkshop(editing.value.id, { name: form.name.trim(), status: form.status });
      toast('车间已更新', 'success');
    } else {
      await api.createWorkshop(form.name.trim());
      toast('车间已创建', 'success');
    }
    modalOpen.value = false;
    await load();
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function remove(row: WorkshopRow): Promise<void> {
  const notice = `删除车间「${row.name}」？该车间有 ${row.employeeCount} 名员工、${row.styleCount} 个款式引用；被款式引用时后端会拒绝删除。`;
  if (!(await confirm(notice, '确认删除'))) return;
  try {
    await api.deleteWorkshop(row.id);
    toast('车间已删除', 'success');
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
        <view class="page-title">车间管理</view>
        <view class="page-sub">车间决定员工能参与哪些款式</view>
      </view>
      <button class="btn primary sm" @click="openCreate">+ 新增车间</button>
    </view>

    <view class="alert info">删除被款式引用的车间会被后端拒绝，请先调整款式生产范围。</view>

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
      还没有车间
      <view class="small" style="margin-top: 12rpx">可先创建「缝纫一车间 / 后整理 / 包装」</view>
    </view>

    <view v-for="row in rows" :key="row.id" class="card">
      <view class="row between">
        <view>
          <text class="name">{{ row.name }}</text>
          <text class="muted small"> · {{ row.employeeCount }} 人 · {{ row.styleCount }} 个款式</text>
        </view>
        <view class="tag" :class="row.status === 'active' ? 'green' : 'red'">
          {{ row.status === 'active' ? '正常' : '已停用' }}
        </view>
      </view>
      <view class="actions">
        <button class="btn sm" @click="openEdit(row)">编辑</button>
        <button class="btn sm danger" @click="remove(row)">删除</button>
      </view>
    </view>

    <BottomSheet
      v-model:show="modalOpen"
      :title="editing ? '编辑车间' : '新增车间'"
      :dirty="formDirty"
      show-footer
    >
      <view class="field">
        <view class="field-label">名称</view>
        <input v-model="form.name" class="input" maxlength="50" :adjust-position="true" cursor-spacing="20" />
      </view>
      <view v-if="editing" class="field">
        <view class="field-label">状态</view>
        <view class="row" style="gap: 14rpx">
          <view class="chip" :class="{ active: form.status === 'active' }" @click="form.status = 'active'">正常</view>
          <view class="chip" :class="{ active: form.status === 'disabled' }" @click="form.status = 'disabled'">停用</view>
        </view>
      </view>
      <view class="muted small">停用车间不会删除员工归属，但该车间将不再参与新款式分配。</view>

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
  gap: 10rpx;
  margin-top: 14rpx;
}
</style>

<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';

import { api } from '../api';
import Modal from '../components/Modal.vue';
import { confirmAction, toast, toastError } from '../ui';

const rows = ref<Array<{ id: string; name: string; sortOrder: number; usageCount: number }>>([]);
const loading = ref(false);
const modalOpen = ref(false);
const editing = ref<{ id: string; name: string } | null>(null);
const form = reactive({ name: '' });
const saving = ref(false);

async function load(): Promise<void> {
  loading.value = true;
  try {
    rows.value = await api.processGroups();
  } catch (error) {
    toastError(error);
  } finally {
    loading.value = false;
  }
}

onMounted(load);

function openCreate(): void {
  editing.value = null;
  form.name = '';
  modalOpen.value = true;
}

function openEdit(row: { id: string; name: string }): void {
  editing.value = row;
  form.name = row.name;
  modalOpen.value = true;
}

async function submit(): Promise<void> {
  if (!form.name.trim()) {
    toast('请填写分组名称', 'warn');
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

async function remove(row: { id: string; name: string; usageCount: number }): Promise<void> {
  if (!confirmAction(`删除分组「${row.name}」？会解除 ${row.usageCount} 道工序的关联，工序保留。`)) return;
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
  <div>
    <div class="page-head">
      <div>
        <div class="page-title">工序分组</div>
        <div class="page-sub">公司级辅助分类，工序可以不分组；不是创建工序的前置条件</div>
      </div>
      <button class="btn btn-primary" @click="openCreate">新增分组</button>
    </div>

    <div class="card">
      <div class="table-scroll">
        <table class="table">
          <thead><tr><th>分组名称</th><th class="num">引用工序</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id">
              <td><strong>{{ row.name }}</strong></td>
              <td class="num">{{ row.usageCount }}</td>
              <td>
                <div class="actions">
                  <button class="btn btn-sm" @click="openEdit(row)">编辑</button>
                  <button class="btn btn-sm btn-danger" @click="remove(row)">删除</button>
                </div>
              </td>
            </tr>
            <tr v-if="!loading && rows.length === 0"><td colspan="3" class="empty">暂无分组</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <Modal v-if="modalOpen" :title="editing ? '编辑分组' : '新增分组'" @close="modalOpen = false">
      <div class="field">
        <label>分组名称</label>
        <input v-model="form.name" class="input" maxlength="100" />
      </div>
      <template #footer>
        <button class="btn" @click="modalOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="submit">保存</button>
      </template>
    </Modal>
  </div>
</template>

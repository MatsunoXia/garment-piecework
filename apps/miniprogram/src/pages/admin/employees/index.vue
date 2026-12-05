<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import { api } from '../../../api';
import BottomSheet from '../../../components/BottomSheet.vue';
import type { AdminEmployee, WorkshopRow } from '../../../types';
import { guard } from '../../../utils/auth';
import { confirm, toast, toastError } from '../../../utils/request';

const rows = ref<AdminEmployee[]>([]);
const workshops = ref<WorkshopRow[]>([]);
/** rawKeyword 为输入值，keyword 为防抖后参与查询的值 */
const rawKeyword = ref('');
const keyword = ref('');
const status = ref<'' | 'active' | 'disabled'>('');
const loading = ref(false);
const loadError = ref('');
let searchTimer: ReturnType<typeof setTimeout> | null = null;

/** 实时查询：输入 300ms 后自动加载，与款式/审核页保持一致 */
watch(rawKeyword, (value) => {
  if (searchTimer !== null) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    keyword.value = value.trim();
    void load();
    searchTimer = null;
  }, 300);
});

const createOpen = ref(false);
const form = reactive({ name: '', remark: '', workshopIds: [] as string[] });
const saving = ref(false);

const statusLabels: Array<{ value: '' | 'active' | 'disabled'; label: string }> = [
  { value: '', label: '全部状态' },
  { value: 'active', label: '正常' },
  { value: 'disabled', label: '已停用' },
];
/** 绑定 :value 而不是依赖 $event.detail.value，避免数据刷新后选中错位 */
const statusIndex = computed(() => Math.max(0, statusLabels.findIndex((item) => item.value === status.value)));

const createDirty = computed(
  () => form.name.trim() !== '' || form.remark.trim() !== '' || form.workshopIds.length > 0,
);

onShow(async () => {
  if (!guard('admin')) return;
  await load();
});

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const [employeeResult, workshopList] = await Promise.all([
      api.adminEmployees({
        keyword: keyword.value.trim() || undefined,
        status: status.value || undefined,
        pageSize: 50,
      }),
      api.workshops(),
    ]);
    rows.value = employeeResult.items;
    workshops.value = workshopList;
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载员工失败';
    toastError(error);
  } finally {
    loading.value = false;
  }
}

function onStatusChange(event: { detail: { value: number | string } }): void {
  const picked = statusLabels[Number(event.detail.value)];
  status.value = picked ? picked.value : '';
  void load();
}

function openCreate(): void {
  form.name = '';
  form.remark = '';
  form.workshopIds = [];
  createOpen.value = true;
}

function toggleWorkshop(id: string): void {
  const index = form.workshopIds.indexOf(id);
  if (index >= 0) form.workshopIds.splice(index, 1);
  else form.workshopIds.push(id);
}

async function create(): Promise<void> {
  if (saving.value) return;
  if (!form.name.trim()) {
    toast('请填写姓名');
    return;
  }
  saving.value = true;
  try {
    const result = await api.createEmployee({
      name: form.name.trim(),
      remark: form.remark.trim() || undefined,
      workshopIds: form.workshopIds,
    });
    toast(`员工已创建，编号 ${result.employeeNo}`, 'success');
    createOpen.value = false;
    form.name = '';
    form.remark = '';
    form.workshopIds = [];
    await load();
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function toggleStatus(employee: AdminEmployee): Promise<void> {
  const disable = employee.status === 'active';
  const notice = disable
    ? `停用「${employee.name}」？停用后不能继续报工，历史工资与报工保留。`
    : `启用「${employee.name}」？启用后可继续报工。`;
  if (!(await confirm(notice, disable ? '确认停用' : '确认启用'))) return;
  try {
    await api.setEmployeeStatus(employee.id, disable ? 'disable' : 'enable');
    toast(disable ? '已停用' : '已启用', 'success');
    await load();
  } catch (error) {
    toastError(error);
  }
}

function detail(id: string): void {
  uni.navigateTo({ url: `/pages/admin/employees/detail?id=${id}` });
}
</script>

<template>
  <view class="page with-nav">
    <view class="page-head row between">
      <view>
        <view class="page-title">员工管理</view>
        <view class="page-sub">编号按公司递增；停用后不能报工</view>
      </view>
      <button class="btn primary sm" @click="openCreate">+ 新增员工</button>
    </view>

    <view class="card">
      <view class="row" style="gap: 12rpx">
        <input
          v-model="rawKeyword"
          class="input"
          style="flex: 1; min-width: 0"
          placeholder="搜索姓名 / 编号"
          confirm-type="search"
        />
        <picker :range="statusLabels" range-key="label" :value="statusIndex" @change="onStatusChange">
          <view class="picker-box" style="min-width: 180rpx">
            <text class="picker-value">{{ statusLabels[statusIndex].label }}</text>
            <text class="picker-arrow">›</text>
          </view>
        </picker>
      </view>
    </view>

    <!-- 骨架 -->
    <view v-if="loading && rows.length === 0">
      <view v-for="index in 3" :key="index" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
    </view>
    <!-- 失败 -->
    <view v-else-if="loadError" class="error-state">
      <view class="error-text">{{ loadError }}</view>
      <button class="btn ghost sm" @click="load">重试</button>
    </view>
    <!-- 空 -->
    <view v-else-if="rows.length === 0" class="empty-state">
      暂无员工
      <view class="small" style="margin-top: 12rpx">点击右上角「新增员工」开始录入</view>
    </view>

    <view v-for="employee in rows" :key="employee.id" class="card" @click="detail(employee.id)">
      <view class="row between">
        <view>
          <text class="name">{{ employee.name }}</text>
          <text class="muted small"> · {{ employee.employeeNo }}</text>
        </view>
        <view class="tag" :class="employee.status === 'active' ? 'green' : 'red'">
          {{ employee.status === 'active' ? '正常' : '已停用' }}
        </view>
      </view>
      <view class="muted small" style="margin-top: 8rpx">
        车间：{{ employee.workshops.map((w) => w.name).join('、') || '未分配' }} ·
        {{ employee.isBound ? '已绑定微信' : '未绑定' }} · 报工 {{ employee.reportCount }}
      </view>
      <view class="actions">
        <button class="btn sm" @click.stop="detail(employee.id)">详情</button>
        <button class="btn sm" :class="{ danger: employee.status === 'active' }" @click.stop="toggleStatus(employee)">
          {{ employee.status === 'active' ? '停用' : '启用' }}
        </button>
      </view>
    </view>

    <BottomSheet v-model:show="createOpen" title="新增员工" :dirty="createDirty" show-footer>
      <view class="field">
        <view class="field-label">姓名</view>
        <input v-model="form.name" class="input" maxlength="50" :adjust-position="true" cursor-spacing="20" />
      </view>
      <view class="field">
        <view class="field-label">备注</view>
        <input v-model="form.remark" class="input" maxlength="200" :adjust-position="true" cursor-spacing="20" />
      </view>
      <view class="field">
        <view class="field-label">所属车间（可多选）</view>
        <view class="row" style="gap: 12rpx; flex-wrap: wrap">
          <view
            v-for="workshop in workshops"
            :key="workshop.id"
            class="chip"
            :class="{ active: form.workshopIds.includes(workshop.id) }"
            @click="toggleWorkshop(workshop.id)"
          >
            {{ workshop.name }}
          </view>
          <view v-if="workshops.length === 0" class="muted small">还没有车间，可稍后到「车间管理」创建</view>
        </view>
      </view>
      <view class="muted small">员工编号由系统自动分配；员工用微信加入公司后才会绑定到本记录。</view>

      <template #footer>
        <view class="form-actions" style="margin-top: 0">
          <button class="btn ghost" :disabled="saving" @click="createOpen = false">取消</button>
          <button class="btn primary" :disabled="saving" @click="create">
            {{ saving ? '提交中…' : '创建员工' }}
          </button>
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

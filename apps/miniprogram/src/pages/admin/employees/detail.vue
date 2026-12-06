<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';

import { api } from '../../../api';
import BottomSheet from '../../../components/BottomSheet.vue';
import type { AdminEmployeeDetail, WorkshopRow } from '../../../types';
import { guard } from '../../../utils/auth';
import { confirm, formatDateTime, statusText, toast, toastError } from '../../../utils/request';
import { formatMoney } from '../../../utils/money';

const employeeId = ref('');
const detail = ref<AdminEmployeeDetail | null>(null);
const workshops = ref<WorkshopRow[]>([]);
const reports = ref<Array<{
  id: string;
  status: string;
  reportedAt: string;
  style: { name: string; styleNo: string };
  process: { name: string };
  bundle: { bundleNo: number; quantity: number };
}>>([]);
const wages = ref<Array<{
  styleId: string;
  styleNo: string;
  styleName: string;
  quantity: number;
  amount: string;
  settled: boolean;
  settledAmount: string | null;
}>>([]);
const loading = ref(false);
const loadError = ref('');
const workshopOpen = ref(false);
const selectedWorkshops = ref<string[]>([]);
const rebindToken = ref('');
const saving = ref(false);

/** 车间选择与原值不同才算有未保存内容 */
const workshopDirty = computed(() => {
  const original = detail.value?.workshops.map((item) => item.id).slice().sort().join(',') ?? '';
  return selectedWorkshops.value.slice().sort().join(',') !== original;
});

onLoad((options) => {
  employeeId.value = String(options?.id ?? '');
});

onShow(async () => {
  if (!guard('admin')) return;
  await load();
});

async function load(): Promise<void> {
  if (!employeeId.value) {
    loadError.value = '缺少员工参数';
    return;
  }
  loading.value = true;
  loadError.value = '';
  try {
    const [info, workshopList, reportResult, wageResult] = await Promise.all([
      api.adminEmployeeDetail(employeeId.value),
      api.workshops(),
      api.adminReports({ employeeId: employeeId.value, pageSize: 20 }),
      api.employeePayrollStyles(employeeId.value, 1, 20),
    ]);
    detail.value = info;
    workshops.value = workshopList;
    reports.value = reportResult.items;
    wages.value = wageResult.items;
    selectedWorkshops.value = info.workshops.map((item) => item.id);
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载员工详情失败';
    toastError(error);
  } finally {
    loading.value = false;
  }
}

function toggleWorkshop(id: string): void {
  const index = selectedWorkshops.value.indexOf(id);
  if (index >= 0) selectedWorkshops.value.splice(index, 1);
  else selectedWorkshops.value.push(id);
}

async function saveWorkshops(): Promise<void> {
  if (saving.value) return;
  saving.value = true;
  try {
    await api.setEmployeeWorkshops(employeeId.value, selectedWorkshops.value);
    toast('车间已更新', 'success');
    workshopOpen.value = false;
    await load();
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function toggleStatus(): Promise<void> {
  if (!detail.value) return;
  const disable = detail.value.status === 'active';
  if (!(await confirm(disable ? '确认停用该员工？停用后不能继续报工。' : '确认启用该员工？'))) return;
  try {
    await api.setEmployeeStatus(employeeId.value, disable ? 'disable' : 'enable');
    toast(disable ? '已停用' : '已启用', 'success');
    await load();
  } catch (error) {
    toastError(error);
  }
}

async function createRebind(): Promise<void> {
  if (!(await confirm('生成一次性微信重新绑定口令？30 分钟内有效，绑定成功后原微信失效。'))) return;
  try {
    const result = await api.createRebindToken(employeeId.value);
    rebindToken.value = result.token;
    toast('口令已生成', 'success');
  } catch (error) {
    toastError(error);
  }
}

function copy(value: string): void {
  uni.setClipboardData({ data: value });
}
</script>

<template>
  <view v-if="detail" class="page">
    <view class="card">
      <view class="row between">
        <view>
          <view class="name">{{ detail.name }}</view>
          <view class="muted small">{{ detail.employeeNo }} · {{ detail.status === 'active' ? '正常' : '已停用' }}</view>
        </view>
        <button class="btn sm" :class="{ danger: detail && detail.status === 'active' }" @click="toggleStatus">
          {{ detail.status === 'active' ? '停用' : '启用' }}
        </button>
      </view>
      <view class="divider"></view>
      <view class="kv-row"><text>车间</text><text>{{ detail.workshops.map((w) => w.name).join('、') || '未分配' }}</text></view>
      <view class="kv-row"><text>微信</text><text>{{ detail.isBound ? detail.wechat : '未绑定' }}</text></view>
      <view class="kv-row">
        <text>报工</text>
        <text>待审 {{ detail.reportCounts.pending ?? 0 }} / 通过 {{ detail.reportCounts.approved ?? 0 }} / 驳回 {{ detail.reportCounts.rejected ?? 0 }}</text>
      </view>
      <view class="actions">
        <button class="btn ghost sm" @click="workshopOpen = true">调整车间</button>
        <button class="btn ghost sm" @click="createRebind">生成绑定口令</button>
      </view>
      <view v-if="rebindToken" class="token">
        <text class="mono">{{ rebindToken }}</text>
        <button class="btn sm" @click="copy(rebindToken)">复制</button>
      </view>
    </view>

    <view class="card">
      <view class="card-title">最近报工</view>
      <view v-for="report in reports" :key="report.id" class="line">
        <view>{{ report.style.name }} · {{ report.process.name }} · #{{ report.bundle.bundleNo }}</view>
        <view class="muted small">{{ formatDateTime(report.reportedAt) }} · {{ statusText(report.status) }}</view>
      </view>
      <view v-if="reports.length === 0" class="empty-state">暂无报工</view>
    </view>

    <view class="card">
      <view class="card-title">工资（按款式）</view>
      <view v-for="wage in wages" :key="wage.styleId" class="line row between">
        <view>
          <view>{{ wage.styleName }}</view>
          <view class="muted small">{{ wage.quantity }} 件 · {{ wage.settled ? '已结算' : '未结算' }}</view>
        </view>
        <view class="price mono">¥{{ formatMoney(wage.amount) }}</view>
      </view>
      <view v-if="wages.length === 0" class="empty-state">暂无工资</view>
    </view>

    <BottomSheet
      v-model:show="workshopOpen"
      title="调整员工车间"
      :dirty="workshopDirty"
      show-footer
      @close="selectedWorkshops = detail?.workshops.map((item) => item.id) ?? []"
    >
      <view class="muted small" style="margin-bottom: 16rpx">
        车间决定员工能参与哪些款式；不选车间时员工只能用全公司款式。
      </view>
      <view class="row" style="gap: 12rpx; flex-wrap: wrap">
        <view
          v-for="workshop in workshops"
          :key="workshop.id"
          class="chip"
          :class="{ active: selectedWorkshops.includes(workshop.id) }"
          @click="toggleWorkshop(workshop.id)"
        >
          {{ workshop.name }}
        </view>
        <view v-if="workshops.length === 0" class="muted small">还没有车间</view>
      </view>

      <template #footer>
        <view class="form-actions" style="margin-top: 0">
          <button class="btn ghost" :disabled="saving" @click="workshopOpen = false">取消</button>
          <button class="btn primary" :disabled="saving" @click="saveWorkshops">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </view>
      </template>
    </BottomSheet>
  </view>
  <view v-else-if="loadError" class="error-state">
    <view class="error-text">{{ loadError }}</view>
    <button class="btn ghost sm" @click="load">重试</button>
  </view>
  <view v-else class="empty-state">{{ loading ? '加载中…' : '员工不存在' }}</view>
</template>

<style scoped lang="scss">
@use '../../../styles/tokens' as *;

.name {
  font-size: 36rpx;
  font-weight: 700;
}

.actions {
  display: flex;
  gap: 10rpx;
  margin-top: 14rpx;
  flex-wrap: wrap;
}

.token {
  display: flex;
  gap: 10rpx;
  align-items: center;
  margin-top: 12rpx;
  background: $c-bg;
  padding: 14rpx;
  border-radius: $radius-tag;

  .mono {
    flex: 1;
    word-break: break-all;
    font-size: 22rpx;
  }
}

.line {
  padding: 14rpx 0;
  border-bottom: 1rpx solid $c-border;

  &:last-child {
    border-bottom: none;
  }
}

.price {
  font-size: 32rpx;
  font-weight: 700;
  color: $c-text;
}

.mono {
  font-variant-numeric: tabular-nums;
}
</style>

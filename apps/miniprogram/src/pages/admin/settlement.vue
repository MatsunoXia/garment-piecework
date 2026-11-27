<script setup lang="ts">
import { computed, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';

import { api } from '../../api';
import BottomSheet from '../../components/BottomSheet.vue';
import PickerSheet from '../../components/PickerSheet.vue';
import type { SettlementHistoryRow, StyleSummary } from '../../types';
import { guard } from '../../utils/auth';
import { formatDateTime, statusText, toast, toastError } from '../../utils/request';
import { formatMoney, sumAmounts } from '../../utils/money';

interface PendingRow {
  employeeId: string;
  employeeNo: string;
  name: string;
  quantity: number;
  amount: string;
}

const styles = ref<StyleSummary[]>([]);
const styleId = ref('');
const rows = ref<PendingRow[]>([]);
const selected = ref<string[]>([]);
const styleStatus = ref('');
const paymentMethod = ref('cash');
const remark = ref('');
const loading = ref(false);
const loadError = ref('');
const submitting = ref(false);
const confirmOpen = ref(false);
/** 结算前必须勾选「已知结算后不可撤销」 */
const accepted = ref(false);
const history = ref<SettlementHistoryRow[]>([]);
const historyTotal = ref(0);

const methods = [
  { value: 'cash', label: '现金' },
  { value: 'wechat_transfer', label: '微信转账' },
  { value: 'other', label: '其他' },
];

const selectedStyle = computed(() => styles.value.find((item) => item.id === styleId.value) ?? null);
const styleItems = computed(() =>
  styles.value.map((item) => ({
    id: item.id,
    label: item.name,
    description: `${item.styleNo} · ${item.status === 'settled' ? '已结算' : '已完成'}`,
  })),
);
const selectedRows = computed(() => rows.value.filter((row) => selected.value.includes(row.employeeId)));
/** 合计金额用 BigInt 精确求和（禁止 Number 累加） */
const selectedAmount = computed(() => formatMoney(sumAmounts(selectedRows.value.map((row) => row.amount))));
const allSelected = computed(() => rows.value.length > 0 && selected.value.length === rows.value.length);

onLoad((options) => {
  if (options?.styleId) styleId.value = String(options.styleId);
});

onShow(async () => {
  if (!guard('admin')) return;
  await loadStyles();
});

async function loadStyles(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await api.adminStyles({ pageSize: 100 });
    styles.value = result.items.filter((item) => item.status === 'completed' || item.status === 'settled');
    if (styleId.value) {
      await Promise.all([loadPending(), loadHistory()]);
    }
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载款式失败';
    toastError(error);
  } finally {
    loading.value = false;
  }
}

async function onStylePick(id: string): Promise<void> {
  styleId.value = id;
  selected.value = [];
  rows.value = [];
  history.value = [];
  if (!id) return;
  await Promise.all([loadPending(), loadHistory()]);
}

async function loadPending(): Promise<void> {
  if (!styleId.value) return;
  loading.value = true;
  loadError.value = '';
  try {
    const result = await api.pendingSettlements(styleId.value);
    rows.value = result.items;
    styleStatus.value = result.style.status;
    selected.value = [];
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载待结算员工失败';
    toastError(error);
  } finally {
    loading.value = false;
  }
}

async function loadHistory(): Promise<void> {
  if (!styleId.value) return;
  try {
    const result = await api.settlementHistory({ styleId: styleId.value, pageSize: 30 });
    history.value = result.items;
    historyTotal.value = result.total;
  } catch (error) {
    toastError(error);
  }
}

function toggle(id: string): void {
  const index = selected.value.indexOf(id);
  if (index >= 0) selected.value.splice(index, 1);
  else selected.value.push(id);
}

function toggleAll(): void {
  selected.value = allSelected.value ? [] : rows.value.map((row) => row.employeeId);
}

function pickMethod(value: string): void {
  paymentMethod.value = value;
}

function openConfirm(): void {
  if (selected.value.length === 0) {
    toast('请选择要结算的员工');
    return;
  }
  accepted.value = false;
  confirmOpen.value = true;
}

async function submitBatch(): Promise<void> {
  if (submitting.value) return;
  if (!styleId.value || selected.value.length === 0) {
    toast('请选择要结算的员工');
    return;
  }
  if (!accepted.value) {
    toast('请先勾选「已确认线下发放，结算后不可撤销」');
    return;
  }
  submitting.value = true;
  try {
    const result = await api.batchCreateSettlements({
      styleId: styleId.value,
      employeeIds: selected.value,
      paymentMethod: paymentMethod.value,
      remark: remark.value.trim() || undefined,
    });
    toast(result.message, 'success');
    if (result.styleSettled) toast('该款全部员工已结算，款式进入已结算', 'success');
    confirmOpen.value = false;
    remark.value = '';
    selected.value = [];
    accepted.value = false;
    await Promise.all([loadPending(), loadHistory(), loadStyles()]);
  } catch (error) {
    toastError(error);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <view class="page settlement-page">
    <view class="alert warn">
      结算表示工资已在线下发放并登记。已结算金额不会因后续工价修改而变化；本期不提供结算修正和差额补发。
    </view>

    <view class="card">
      <view class="field" style="margin-bottom: 0">
        <view class="field-label">选择已完成 / 已结算款式</view>
        <PickerSheet
          :model-value="styleId"
          :items="styleItems"
          title="选择款式"
          placeholder="请选择款式"
          empty-text="没有已完成或已结算的款式"
          @update:model-value="onStylePick"
        />
      </view>
    </view>

    <view v-if="selectedStyle && styleStatus === 'production'" class="alert danger">
      该款式仍在生产中，请先在款式详情补齐未定价工序、处理待审核报工和争议，并标记完成。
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
      <button class="btn ghost sm" @click="loadStyles">重试</button>
    </view>

    <template v-else-if="styleId && styleStatus !== 'production'">
      <view class="card">
        <view class="row between" style="margin-bottom: 12rpx">
          <view class="row" @click="toggleAll">
            <view class="checkbox" :class="{ checked: allSelected }">{{ allSelected ? '✓' : '' }}</view>
            <text class="small">全选未结算（{{ rows.length }} 人）</text>
          </view>
          <text class="muted small">已选 {{ selected.length }} 人</text>
        </view>

        <view v-for="row in rows" :key="row.employeeId" class="line" @click="toggle(row.employeeId)">
          <view class="row">
            <view class="checkbox" :class="{ checked: selected.includes(row.employeeId) }">
              {{ selected.includes(row.employeeId) ? '✓' : '' }}
            </view>
            <view>
              <view class="name">{{ row.name }}</view>
              <view class="muted small">{{ row.employeeNo }} · {{ row.quantity }} 件</view>
            </view>
          </view>
          <view class="price mono">¥{{ formatMoney(row.amount) }}</view>
        </view>

        <view v-if="rows.length === 0" class="empty-state">该款已无待结算员工</view>

        <template v-if="rows.length > 0">
          <view class="divider"></view>
          <view class="field-label">发放方式</view>
          <view class="row" style="gap: 12rpx; flex-wrap: wrap">
            <view
              v-for="method in methods"
              :key="method.value"
              class="chip"
              :class="{ active: paymentMethod === method.value }"
              @click="pickMethod(method.value)"
            >
              {{ method.label }}
            </view>
          </view>
          <view class="field" style="margin-top: 14rpx; margin-bottom: 0">
            <view class="field-label">备注（选填）</view>
            <input
              v-model="remark"
              class="input"
              maxlength="200"
              placeholder="例如：现金已当面点清"
              :adjust-position="true"
              cursor-spacing="20"
            />
          </view>
        </template>
      </view>

      <view v-if="history.length > 0" class="card">
        <view class="card-title">历史结算（{{ historyTotal }} 条）</view>
        <view v-for="item in history" :key="item.id" class="line">
          <view>
            <view>{{ item.employee.name }} · {{ item.style.name }}</view>
            <view class="muted small">
              {{ formatDateTime(item.settledAt) }} · {{ statusText(item.paymentMethod) }} · {{ item.operator || '-' }}
            </view>
            <view v-if="item.remark" class="muted small">{{ item.remark }}</view>
          </view>
          <view class="price mono">¥{{ formatMoney(item.totalAmount) }}</view>
        </view>
      </view>
    </template>

    <!-- 吸底：选中人数 + 合计金额 -->
    <view v-if="selected.length > 0" class="sticky-bar settle-bar">
      <view>
        <view class="muted small">已选 {{ selected.length }} 人</view>
        <view class="bar-sum mono">合计 ¥{{ selectedAmount }}</view>
      </view>
      <button class="btn primary" style="width: 260rpx" :disabled="submitting" @click="openConfirm">去结算</button>
    </view>

    <!-- 结算确认：列选中员工 + 勾选不可撤销 -->
    <BottomSheet
      v-model:show="confirmOpen"
      title="确认结算"
      :dirty="false"
      show-footer
      @close="accepted = false"
    >
      <view class="alert warn">
        结算后不可撤销：登记即视为工资已线下发放，后续改价不会重算已结算金额。
      </view>
      <view class="kv-row"><text>款式</text><text>{{ selectedStyle?.name }}（{{ selectedStyle?.styleNo }}）</text></view>
      <view class="kv-row"><text>发放方式</text><text>{{ statusText(paymentMethod) }}</text></view>
      <view class="kv-row"><text>选中员工</text><text>{{ selected.length }} 人</text></view>

      <view class="section-title">结算名单</view>
      <view v-for="row in selectedRows" :key="row.employeeId" class="line">
        <view>
          <view>{{ row.name }}</view>
          <view class="muted small">{{ row.employeeNo }} · {{ row.quantity }} 件</view>
        </view>
        <view class="price mono">¥{{ formatMoney(row.amount) }}</view>
      </view>

      <view class="divider"></view>
      <view class="row between">
        <text class="muted">合计金额</text>
        <text class="amount-text mono">¥{{ selectedAmount }}</text>
      </view>

      <view class="row agree" @click="accepted = !accepted">
        <view class="checkbox" :class="{ checked: accepted }">{{ accepted ? '✓' : '' }}</view>
        <text class="small">已确认线下发放，结算后不可撤销</text>
      </view>

      <template #footer>
        <view class="form-actions" style="margin-top: 0">
          <button class="btn ghost" :disabled="submitting" @click="confirmOpen = false">取消</button>
          <button class="btn primary" :disabled="submitting || !accepted" @click="submitBatch">
            {{ submitting ? '提交中…' : `确认结算 ${selected.length} 人` }}
          </button>
        </view>
      </template>
    </BottomSheet>
  </view>
</template>

<style scoped lang="scss">
@use '../../styles/tokens' as *;

.settlement-page {
  padding-bottom: 200rpx;
}

.line {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16rpx;
  padding: 18rpx 0;
  border-bottom: 1rpx solid $c-border;

  &:last-child {
    border-bottom: none;
  }
}

.checkbox {
  width: 40rpx;
  height: 40rpx;
  border-radius: 8rpx;
  border: 2rpx solid $c-border;
  margin-right: 14rpx;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: $font-tag;
  color: #ffffff;
  flex-shrink: 0;
  box-sizing: border-box;
}

.checkbox.checked {
  background: $c-primary;
  border-color: $c-primary;
}

.name {
  font-size: $font-body;
  font-weight: 600;
}

.price {
  font-size: 32rpx;
  font-weight: 700;
  color: $c-text;
}

.settle-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.bar-sum {
  font-size: 32rpx;
  font-weight: 700;
}

.agree {
  margin-top: 24rpx;
  align-items: flex-start;
}

.agree .small {
  flex: 1;
  line-height: 1.5;
}
</style>

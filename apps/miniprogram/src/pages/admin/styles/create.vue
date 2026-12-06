<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import { api } from '../../../api';
import BottomSheet from '../../../components/BottomSheet.vue';
import type { StyleFeatures, WorkshopRow } from '../../../types';
import { guard } from '../../../utils/auth';
import { formatMoney, fromMilli, sumAmounts, toMilli } from '../../../utils/money';
import { toast, toastError } from '../../../utils/request';

/** 创建款式：必填只有名称；经营信息可折叠、可稍后补充；工序可先录并实时算总价 */
const workshops = ref<WorkshopRow[]>([]);
const templates = ref<Array<{ id: string; name: string }>>([]);
const features = ref<StyleFeatures>({
  basicInfoEnabled: false,
  otherCostsEnabled: false,
});
const loading = ref(false);
const saving = ref(false);
const errorText = ref('');
const basicOpen = ref(false);

const form = reactive({
  name: '',
  remark: '',
  productionScope: 'all' as 'all' | 'workshops',
  workshopIds: [] as string[],
  templateId: '',
  customerName: '',
  orderQuantity: '',
  wholeGarmentPrice: '',
  expectedDeliveryDate: '',
});

const processes = ref<Array<{ name: string; unitPrice: string }>>([]);

const pricedTotal = computed(() =>
  sumAmounts(
    processes.value
      .map((item) => item.unitPrice.trim())
      .filter((price) => price.length > 0),
  ),
);

const unpricedCount = computed(
  () => processes.value.filter((item) => !item.unitPrice.trim()).length,
);

const quote = computed(() => {
  const value = form.wholeGarmentPrice.trim();
  return value.length > 0 ? value : null;
});

const quoteDiff = computed(() => {
  if (quote.value === null) return null;
  return fromMilli(toMilli(quote.value) - toMilli(pricedTotal.value));
});

const quoteTooLow = computed(
  () => quote.value !== null && toMilli(quote.value) < toMilli(pricedTotal.value),
);

async function load(): Promise<void> {
  loading.value = true;
  errorText.value = '';
  try {
    const [workshopList, templateList, capability] = await Promise.all([
      api.workshops(),
      api.templates(),
      api.styleFeatures(),
    ]);
    workshops.value = workshopList.filter((item) => item.status === 'active');
    templates.value = templateList;
    features.value = capability;
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : '加载失败';
  } finally {
    loading.value = false;
  }
}

onShow(() => {
  if (!guard('admin')) return;
  void load();
});

function toggleWorkshop(id: string): void {
  const index = form.workshopIds.indexOf(id);
  if (index >= 0) form.workshopIds.splice(index, 1);
  else form.workshopIds.push(id);
}

function addProcess(): void {
  processes.value.push({ name: '', unitPrice: '' });
}

/* ---------------- 批量粘贴工序 ---------------- */
const batchSample = ['平车 0.150', '上领 0.250', '上袖', '锁边 0.080'];
const batchOpen = ref(false);
const batchText = ref('');

/**
 * 与后端 parseProcessText 保持同一规则：
 * - 一行一道工序；
 * - 行尾最后一个空白分隔的 token 若为合法单价，则作为单价；
 * - 其余部分整体作为名称（允许名称含空格）；
 * - 没有行尾单价的按「未定价」处理，不是 0。
 * 创建款式时还没有 styleId，无法调用后端预览接口，因此在前端做同样规则的解析。
 */
const batchParsed = computed(() => {
  const items: Array<{ name: string; unitPrice: string; lineNo: number }> = [];
  const errors: Array<{ lineNo: number; message: string }> = [];
  const seen = new Set(
    processes.value.map((item) => item.name.trim()).filter(Boolean),
  );

  String(batchText.value)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .forEach((rawLine, index) => {
      const lineNo = index + 1;
      const line = rawLine.trim();
      if (!line) return;

      const match = line.match(/\s+(-?\d+(?:\.\d+)?)$/);
      let name = line;
      let unitPrice = '';

      if (match) {
        unitPrice = match[1];
        name = line.slice(0, match.index).trim();
        if (!name) {
          errors.push({ lineNo, message: '工序名称不能为空' });
          return;
        }
        if (!/^\d{1,9}(\.\d{1,3})?$/.test(unitPrice)) {
          errors.push({ lineNo, message: '单价必须是非负数，最多三位小数' });
          return;
        }
      }

      if (!name) {
        errors.push({ lineNo, message: '工序名称不能为空' });
        return;
      }
      if (name.length > 100) {
        errors.push({ lineNo, message: '工序名称不能超过 100 个字符' });
        return;
      }
      if (seen.has(name)) {
        errors.push({ lineNo, message: `工序名称重复：${name}` });
        return;
      }

      seen.add(name);
      items.push({ name, unitPrice, lineNo });
    });

  return { items, errors };
});

function openBatch(): void {
  batchText.value = '';
  batchOpen.value = true;
}

function applyBatch(): void {
  const { items } = batchParsed.value;
  if (items.length === 0) {
    toast('没有可添加的工序');
    return;
  }
  processes.value.push(
    ...items.map((item) => ({ name: item.name, unitPrice: item.unitPrice })),
  );
  toast(`已添加 ${items.length} 道工序`, 'success');
  batchOpen.value = false;
  batchText.value = '';
}

function removeProcess(index: number): void {
  processes.value.splice(index, 1);
}

function validate(): string | null {
  if (!form.name.trim()) return '请填写款式名称';
  if (form.productionScope === 'workshops' && form.workshopIds.length === 0) {
    return '请选择至少一个生产车间';
  }

  const names = new Set<string>();
  for (const item of processes.value) {
    const name = item.name.trim();
    if (!name) return '工序名称不能为空（可先删除空行）';
    if (names.has(name)) return `工序名称重复：${name}`;
    names.add(name);
    const price = item.unitPrice.trim();
    if (price && !/^\d{1,9}(\.\d{1,3})?$/.test(price)) {
      return `工序「${name}」单价最多三位小数且不能为负数`;
    }
  }

  if (features.value.basicInfoEnabled) {
    if (form.customerName.trim().length > 50) return '客户公司最多 50 个字';
    if (form.orderQuantity.trim()) {
      const quantity = Number(form.orderQuantity.trim());
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999999) {
        return '订单件数需为 1-999999 的整数';
      }
    }
    if (form.wholeGarmentPrice.trim() && !/^\d{1,6}(\.\d{1,3})?$/.test(form.wholeGarmentPrice.trim())) {
      return '整件报价需在 0 ~ 999999.999 之间且最多三位小数';
    }
    if (
      form.expectedDeliveryDate.trim() &&
      !/^\d{4}-\d{2}-\d{2}$/.test(form.expectedDeliveryDate.trim())
    ) {
      return '预计交付日期格式需为 YYYY-MM-DD';
    }
  }

  return null;
}

async function submit(): Promise<void> {
  const message = validate();
  if (message) {
    toast(message);
    return;
  }

  saving.value = true;
  try {
    const result = await api.createStyle({
      name: form.name.trim(),
      remark: form.remark.trim() || undefined,
      productionScope: form.productionScope,
      workshopIds:
        form.productionScope === 'workshops' ? form.workshopIds : undefined,
      templateId: form.templateId || undefined,
      processes: processes.value.map((item) => ({
        name: item.name.trim(),
        unitPrice: item.unitPrice.trim() || undefined,
      })),
      ...(features.value.basicInfoEnabled
        ? {
            customerName: form.customerName.trim() || null,
            orderQuantity: form.orderQuantity.trim()
              ? Number(form.orderQuantity.trim())
              : null,
            wholeGarmentPrice: form.wholeGarmentPrice.trim() || null,
            expectedDeliveryDate: form.expectedDeliveryDate.trim() || null,
          }
        : {}),
    });
    toast(result.message || '款式创建成功', 'success');
    uni.redirectTo({ url: `/pages/admin/styles/detail?id=${result.id}` });
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <view class="page">
    <view class="page-head">
      <view class="page-title">创建款式</view>
      <view class="page-sub">必填只有款式名称，其余可稍后补充</view>
    </view>

    <view v-if="loading" class="skeleton-card">
      <view class="skeleton skeleton-line w60"></view>
      <view class="skeleton skeleton-line w40"></view>
    </view>

    <view v-else-if="errorText" class="error-state">
      <view class="error-text">{{ errorText }}</view>
      <button class="btn primary" @click="load">重新加载</button>
    </view>

    <template v-else>
      <view class="card">
        <view class="field">
          <view class="field-label">款式名称</view>
          <input
            v-model="form.name"
            class="input"
            maxlength="100"
            placeholder="例如 2026 春季工装衬衫"
          />
        </view>
        <view class="field">
          <view class="field-label">备注（可选）</view>
          <input v-model="form.remark" class="input" maxlength="200" />
        </view>
        <!-- <view class="field">
          <view class="field-label">生产范围</view>
          <view class="row" style="gap: 16rpx">
            <view
              class="chip"
              :class="{ active: form.productionScope === 'all' }"
              @click="form.productionScope = 'all'"
            >
              全公司
            </view>
            <view
              class="chip"
              :class="{ active: form.productionScope === 'workshops' }"
              @click="form.productionScope = 'workshops'"
            >
              指定车间
            </view>
          </view>
        </view>
        <view v-if="form.productionScope === 'workshops'" class="field">
          <view class="field-label">允许生产的车间</view>
          <view class="chip-row">
            <view
              v-for="workshop in workshops"
              :key="workshop.id"
              class="chip"
              :class="{ active: form.workshopIds.includes(workshop.id) }"
              @click="toggleWorkshop(workshop.id)"
            >
              {{ workshop.name }}
            </view>
            <text v-if="workshops.length === 0" class="muted small">
              请先在「我的 → 车间管理」创建车间
            </text>
          </view>
        </view>
        <view class="field" style="margin-bottom: 0">
          <view class="field-label">工序模板（可选）</view>
          <picker
            :range="templates"
            range-key="name"
            @change="form.templateId = templates[Number($event.detail.value)]?.id ?? ''"
          >
            <view class="picker-box" :class="{ placeholder: !form.templateId }">
              <text class="picker-value">
                {{ templates.find((item) => item.id === form.templateId)?.name || '不使用模板' }}
              </text>
              <text class="picker-arrow">›</text>
            </view>
          </picker>
          <view class="muted small hint">模板工序默认未定价，创建后请在详情中补录工价。</view>
        </view> -->
      </view>

      <!-- 经营信息（可选，可折叠） -->
      <view class="card">
        <view class="row between" @click="basicOpen = !basicOpen">
          <view class="section-title" style="margin: 0">经营信息（可选）</view>
          <text class="arrow">{{ basicOpen ? '收起' : '展开' }}</text>
        </view>
        <view class="muted small hint">可稍后补充，仅供参考，不影响工资计算。</view>

        <view v-if="!features.basicInfoEnabled" class="alert warn" style="margin-top: 16rpx">
          当前数据库尚未执行迁移 0004，暂不能保存客户公司/件数/报价/交期。请联系技术负责人执行迁移后重试。
        </view>

        <view v-if="basicOpen" class="basic-fields">
          <view class="field">
            <view class="field-label">客户公司</view>
            <input
              v-model="form.customerName"
              class="input"
              maxlength="50"
              :disabled="!features.basicInfoEnabled"
              placeholder="下单公司名称，例如 星海服饰"
            />
          </view>
          <view class="field">
            <view class="field-label">订单件数</view>
            <input
              v-model="form.orderQuantity"
              class="input"
              type="number"
              :disabled="!features.basicInfoEnabled"
              placeholder="例如 1200"
            />
          </view>
          <view class="field">
            <view class="field-label">整件报价（元）</view>
            <input
              v-model="form.wholeGarmentPrice"
              class="input"
              type="digit"
              :disabled="!features.basicInfoEnabled"
              placeholder="最多三位小数，例如 68.500"
            />
          </view>
          <view class="field" style="margin-bottom: 0">
            <view class="field-label">预计交付日期</view>
            <picker
              mode="date"
              :value="form.expectedDeliveryDate || '2026-01-01'"
              :disabled="!features.basicInfoEnabled"
              @change="form.expectedDeliveryDate = String($event.detail.value)"
            >
              <view
                class="picker-box"
                :class="{ placeholder: !form.expectedDeliveryDate }"
              >
                <text class="picker-value">
                  {{ form.expectedDeliveryDate || '选择日期（YYYY-MM-DD）' }}
                </text>
                <text class="picker-arrow">›</text>
              </view>
            </picker>
            <text
              v-if="form.expectedDeliveryDate"
              class="muted small hint clear-link"
              @click="form.expectedDeliveryDate = ''"
            >
              清除日期
            </text>
          </view>
        </view>
      </view>

      <!-- 工序（可选） -->
      <view class="card">
        <view class="row between">
          <view class="section-title" style="margin: 0">工序（可选）</view>
          <view class="head-links">
            <text class="link" @click="openBatch">批量粘贴</text>
            <text class="link" @click="addProcess">+ 添加一行</text>
          </view>
        </view>

        <view v-if="processes.length === 0" class="muted small hint">
          可先不录工序，创建后到详情页添加，或点右上「批量粘贴」一次录入多道。
        </view>

        <view v-for="(item, index) in processes" :key="index" class="process-row">
          <input
            v-model="item.name"
            class="input process-name"
            maxlength="100"
            placeholder="工序名称，例如 平车"
          />
          <input
            v-model="item.unitPrice"
            class="input process-price"
            type="digit"
            placeholder="单价（留空=未定价）"
          />
          <text class="remove" @click="removeProcess(index)">删除</text>
        </view>

        <view class="totals">
          <view class="total-item">
            <view class="stat-label">已定价工序总价</view>
            <view class="total-value">¥{{ formatMoney(pricedTotal) }}</view>
          </view>
          <view class="total-item">
            <view class="stat-label">未定价</view>
            <view class="total-value" :class="{ danger: unpricedCount > 0 }">
              {{ unpricedCount }} 道
            </view>
          </view>
          <view class="total-item">
            <view class="stat-label">整件报价</view>
            <view class="total-value">{{ quote === null ? '—' : `¥${formatMoney(quote)}` }}</view>
          </view>
          <view class="total-item">
            <view class="stat-label">差额</view>
            <view
              class="total-value"
              :class="{ danger: quoteDiff !== null && toMilli(quoteDiff) < 0 }"
            >
              {{ quoteDiff === null ? '—' : `¥${formatMoney(quoteDiff)}` }}
            </view>
          </view>
        </view>

        <view v-if="quoteTooLow" class="alert warn" style="margin: 16rpx 0 0">
          报价低于工序总价，请确认是否为让利单（不影响保存）。
        </view>
      </view>

      <view class="alert info">
        创建后进入详情页设置工价、录入捆号。工序可以批量粘贴录入，也可以单条添加。
      </view>

      <!-- 批量粘贴工序：创建前就能一次录入多道 -->
      <BottomSheet
        v-model:show="batchOpen"
        title="批量粘贴工序"
        :dirty="!!batchText"
        max-height="80vh"
        show-footer
      >
        <view class="muted small">
          一行一道工序，行尾可写单价（留空=未定价）。例如：
        </view>
        <view class="batch-sample">
          <view v-for="line in batchSample" :key="line">{{ line }}</view>
        </view>
        <textarea
          :adjust-position="false"
          v-model="batchText"
          class="textarea"
          style="margin-top: 16rpx"
          maxlength="5000"
          placeholder="平车 0.150&#10;上领 0.250&#10;上袖"
        />

        <view v-if="batchText.trim()" class="batch-summary">
          <text>可添加 {{ batchParsed.items.length }} 道</text>
          <text v-if="batchParsed.errors.length" class="danger-text">
            跳过 {{ batchParsed.errors.length }} 行
          </text>
        </view>

        <view v-if="batchParsed.errors.length" class="batch-errors">
          <view
            v-for="err in batchParsed.errors"
            :key="`${err.lineNo}-${err.message}`"
            class="danger-text small"
          >
            第 {{ err.lineNo }} 行：{{ err.message }}
          </view>
        </view>

        <template #footer>
          <view class="form-actions end">
            <button class="btn ghost" @click="batchOpen = false">取消</button>
            <button
              class="btn primary"
              :disabled="batchParsed.items.length === 0"
              @click="applyBatch"
            >
              添加 {{ batchParsed.items.length }} 道
            </button>
          </view>
        </template>
      </BottomSheet>

      <button class="btn primary" :disabled="saving" @click="submit">
        {{ saving ? '创建中…' : '创建并进入详情' }}
      </button>
    </template>
  </view>
</template>

<style scoped lang="scss">
@use '../../../styles/tokens' as *;

.arrow {
  color: $c-primary;
  font-size: $font-sub;
}

.link {
  color: $c-primary;
  font-size: $font-sub;
}

.hint {
  margin-top: 8rpx;
}

.clear-link {
  color: $c-primary;
  display: inline-block;
  margin-top: 10rpx;
}

.basic-fields {
  margin-top: 20rpx;
}

.chip-row {
  display: flex;
  flex-wrap: wrap;
}

.head-links {
  display: flex;
  align-items: center;
  gap: 20rpx;
}

.batch-sample {
  margin-top: 12rpx;
  padding: 16rpx 18rpx;
  border-radius: $radius-control;
  background: $c-bg;
  color: $c-text-sub;
  font-size: $font-tag;
  line-height: 1.6;
  white-space: pre-line;
}

.batch-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 16rpx;
  font-size: $font-tag;
  color: $c-text-sub;
}

.batch-errors {
  margin-top: 10rpx;
}

.process-row {
  display: flex;
  align-items: center;
  gap: 12rpx;
  margin-top: 14rpx;
}

.process-name {
  flex: 1.4;
}

.process-price {
  flex: 1;
}

.remove {
  color: $c-danger;
  font-size: $font-tag;
  padding-left: 8rpx;
}

.totals {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12rpx;
  margin-top: 20rpx;
  padding: 18rpx 20rpx;
  background: #f7f9f8;
  border-radius: $radius-tag;
}

.total-value {
  font-size: $font-body;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  margin-top: 6rpx;
}

.danger {
  color: $c-danger;
}
</style>

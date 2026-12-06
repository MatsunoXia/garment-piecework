<script setup lang="ts">
import { computed, nextTick, reactive, ref } from 'vue';
import { onLoad, onShow } from '@dcloudio/uni-app';

import { api } from '../../../api';
import AdminNav from '../../../components/AdminNav.vue';
import BottomSheet from '../../../components/BottomSheet.vue';
import PickerSheet from '../../../components/PickerSheet.vue';
import type { BundleStatusData, StyleSummary } from '../../../types';
import { guard } from '../../../utils/auth';
import { confirm, toast, toastError } from '../../../utils/request';

const DEFAULT_QUANTITY = '100';

const styles = ref<StyleSummary[]>([]);
const styleId = ref('');
const data = ref<BundleStatusData | null>(null);
const keyword = ref('');
const loading = ref(false);
const loadError = ref('');
const saving = ref(false);

/* ---------------- 单条录入：保存后不关闭，支持连续录入 ---------------- */
const singleOpen = ref(false);
const singleForm = reactive({ size: '', quantity: DEFAULT_QUANTITY, remark: '' });
const quantityFocus = ref(false);
const sessionSavedCount = ref(0);
const sessionSavedPieces = ref(0);

/* ---------------- 文本批量录入 ---------------- */
interface TextPreview {
  items: Array<{ lineNo: number; size: string | null; quantity: number; proposedBundleNo: number }>;
  errors: Array<{ lineNo: number; message: string }>;
  totalBundles: number;
  totalPieces: number;
  canSave: boolean;
  notice: string;
}

const textOpen = ref(false);
const text = ref('');
const preview = ref<TextPreview | null>(null);
const parsing = ref(false);

/* ---------------- 编辑捆号 ---------------- */
const editOpen = ref(false);
const editTarget = ref<BundleStatusData['bundles'][number] | null>(null);
const editForm = reactive({ size: '', quantity: DEFAULT_QUANTITY, remark: '' });

const selectedStyle = computed(() => styles.value.find((item) => item.id === styleId.value) ?? null);

const styleItems = computed(() =>
  styles.value.map((item) => ({
    id: item.id,
    label: item.name,
    description: `${item.styleNo} · ${item.status === 'production' ? '生产中' : item.status === 'completed' ? '已完成' : item.status === 'settled' ? '已结算' : '已归档'} · ${item.bundleCount} 捆`,
  })),
);

const filteredBundles = computed(() => {
  const list = data.value?.bundles ?? [];
  const key = keyword.value.trim().toLowerCase();
  if (!key) return list;
  return list.filter(
    (item) =>
      String(item.bundleNo).includes(key) || (item.size ?? '').toLowerCase().includes(key),
  );
});

const bundleCount = computed(() => data.value?.bundles.length ?? 0);
const totalPieces = computed(() =>
  (data.value?.bundles ?? []).reduce((sum, item) => sum + item.quantity, 0),
);

/* 表单脏值判断：用于 BottomSheet 关闭前二次确认 */
const singleDirty = computed(
  () =>
    singleForm.size.trim() !== '' ||
    singleForm.remark.trim() !== '' ||
    singleForm.quantity !== DEFAULT_QUANTITY,
);
const textDirty = computed(() => text.value.trim() !== '' || preview.value !== null);
const editDirty = computed(() => {
  const target = editTarget.value;
  if (!target) return false;
  return (
    editForm.size !== (target.size ?? '') ||
    String(editForm.quantity) !== String(target.quantity) ||
    editForm.remark !== (target.remark ?? '')
  );
});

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
    styles.value = result.items;
    if (!styleId.value && styles.value[0]) styleId.value = styles.value[0].id;
    if (styleId.value) await loadStatus(true);
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载失败，请重试';
    toastError(error);
  } finally {
    loading.value = false;
  }
}

async function loadStatus(silent = false): Promise<void> {
  if (!styleId.value) return;
  if (!silent) loading.value = true;
  loadError.value = '';
  try {
    data.value = await api.bundleStatus(styleId.value);
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载捆号失败';
    toastError(error);
  } finally {
    if (!silent) loading.value = false;
  }
}

async function onStylePick(id: string): Promise<void> {
  if (!id || id === styleId.value) return;
  styleId.value = id;
  keyword.value = '';
  data.value = null;
  await loadStatus();
}

function focusQuantity(delay = 0): void {
  quantityFocus.value = false;
  if (delay > 0) {
    setTimeout(() => {
      quantityFocus.value = true;
    }, delay);
    return;
  }
  void nextTick(() => {
    quantityFocus.value = true;
  });
}

function openSingle(): void {
  singleForm.size = '';
  singleForm.quantity = DEFAULT_QUANTITY;
  singleForm.remark = '';
  sessionSavedCount.value = 0;
  sessionSavedPieces.value = 0;
  singleOpen.value = true;
  // 等弹窗位移动画（180ms）结束后再聚焦，避免真机上聚焦失败
  focusQuantity(260);
}

async function saveSingle(): Promise<void> {
  if (saving.value) return;
  if (!styleId.value) {
    toast('请先选择款式');
    return;
  }
  const quantity = Number(singleForm.quantity);
  if (!Number.isInteger(quantity) || quantity <= 0) {
    toast('件数必须为大于 0 的整数');
    return;
  }

  saving.value = true;
  try {
    const result = await api.createBundle(styleId.value, {
      size: singleForm.size.trim() || undefined,
      quantity,
      remark: singleForm.remark.trim() || undefined,
    });
    sessionSavedCount.value += 1;
    sessionSavedPieces.value += quantity;

    // 连续录入：弹窗不关闭、款式保留、输入清空、聚焦件数
    singleForm.size = '';
    singleForm.remark = '';
    singleForm.quantity = DEFAULT_QUANTITY;
    await loadStatus(true);
    focusQuantity();
    toast(`已保存第 ${result.bundleNo} 捆（共 ${sessionSavedPieces.value} 件）`, 'success');
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

function openText(): void {
  text.value = '';
  preview.value = null;
  textOpen.value = true;
}

async function parseText(): Promise<void> {
  if (parsing.value) return;
  if (!styleId.value || !text.value.trim()) {
    toast('请粘贴捆号文本');
    return;
  }
  parsing.value = true;
  try {
    preview.value = await api.previewBundlesText(styleId.value, text.value);
  } catch (error) {
    preview.value = null;
    toastError(error);
  } finally {
    parsing.value = false;
  }
}

async function saveText(): Promise<void> {
  if (saving.value) return;
  if (!preview.value?.canSave) {
    toast('请先解析并修正错误');
    return;
  }
  saving.value = true;
  try {
    const result = await api.batchCreateBundles(
      styleId.value,
      preview.value.items.map((item) => ({
        size: item.size ?? undefined,
        quantity: item.quantity,
      })),
    );
    toast(`已创建 ${result.count} 捆`, 'success');
    textOpen.value = false;
    text.value = '';
    preview.value = null;
    await loadStatus(true);
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

function openEdit(bundle: BundleStatusData['bundles'][number]): void {
  editTarget.value = bundle;
  editForm.size = bundle.size ?? '';
  editForm.quantity = String(bundle.quantity);
  editForm.remark = bundle.remark ?? '';
  editOpen.value = true;
}

async function saveEdit(): Promise<void> {
  const target = editTarget.value;
  if (!target || saving.value) return;
  const quantity = Number(editForm.quantity);
  if (!target.hasReported && (!Number.isInteger(quantity) || quantity <= 0)) {
    toast('件数必须为大于 0 的整数');
    return;
  }
  saving.value = true;
  try {
    await api.updateBundle(target.id, {
      size: target.hasReported ? undefined : editForm.size.trim(),
      quantity: target.hasReported ? undefined : quantity,
      remark: editForm.remark.trim(),
    });
    toast('捆号已更新', 'success');
    editOpen.value = false;
    await loadStatus(true);
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}

async function removeBundle(bundle: BundleStatusData['bundles'][number]): Promise<void> {
  const notice = `删除捆号 #${bundle.bundleNo}（${bundle.size || '均码'} · ${bundle.quantity} 件）？有报工历史的捆号永久禁止删除，删除后编号不会复用。`;
  if (!(await confirm(notice, '确认删除'))) return;
  try {
    await api.deleteBundle(bundle.id);
    toast('捆号已删除，编号不会复用', 'success');
    await loadStatus(true);
  } catch (error) {
    toastError(error);
  }
}
</script>

<template>
  <view class="page with-nav">
    <view class="page-head">
      <view class="page-title">捆号</view>
      <view class="page-sub">按款式录入捆号，编号只增不减，删除后不再复用</view>
    </view>

    <view class="card">
      <view class="field" style="margin-bottom: 0">
        <view class="field-label">选择款式</view>
        <PickerSheet
          :model-value="styleId"
          :items="styleItems"
          title="选择款式"
          placeholder="请选择款式"
          empty-text="还没有款式，请先到「款式」创建"
          @update:model-value="onStylePick"
        />
      </view>
      <view v-if="selectedStyle" class="row between" style="margin-top: 16rpx">
        <view class="muted small">
          {{ selectedStyle.styleNo }} · 共 {{ bundleCount }} 捆 · {{ totalPieces }} 件
          <text v-if="selectedStyle.status !== 'production'"> · 该款不可再新增捆号</text>
        </view>
        <text class="tag" :class="selectedStyle.status === 'production' ? 'green' : 'tag-muted'">
          {{ selectedStyle.status === 'production' ? '生产中' : selectedStyle.status === 'completed' ? '已完成' : selectedStyle.status === 'settled' ? '已结算' : '已归档' }}
        </text>
      </view>
    </view>

    <view v-if="selectedStyle && selectedStyle.status === 'production'" class="toolbar-row">
      <button class="btn primary sm" @click="openSingle">+ 单条录入</button>
      <button class="btn sm" @click="openText">文本批量</button>
      <input v-model="keyword" class="input search-input" placeholder="搜捆号 / 码数" confirm-type="search" />
    </view>

    <!-- 骨架：3 条占位 -->
    <view v-if="loading && !data">
      <view v-for="index in 3" :key="index" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
    </view>

    <!-- 失败 -->
    <view v-else-if="loadError" class="error-state">
      <view class="error-text">{{ loadError }}</view>
      <button class="btn ghost sm" @click="loadStatus()">重试</button>
    </view>

    <!-- 空 -->
    <view v-else-if="!data" class="empty-state">请选择款式后查看捆号</view>
    <view v-else-if="data && data.bundles.length === 0" class="empty-state">
      还没有捆号
      <view v-if="selectedStyle?.status === 'production'" class="small" style="margin-top: 12rpx">
        点击「单条录入」或「文本批量」开始录入
      </view>
    </view>
    <view v-else-if="filteredBundles.length === 0" class="empty-state">没有匹配的捆号，换个关键字试试</view>

    <view v-for="bundle in filteredBundles" :key="bundle.id" class="card">
      <view class="row between">
        <view>
          <text class="bundle-no">#{{ bundle.bundleNo }}</text>
          <text class="muted small"> {{ bundle.size || '均码' }} · {{ bundle.quantity }} 件</text>
        </view>
        <view class="tag" :class="bundle.hasReported ? 'green' : 'tag-muted'">
          {{ bundle.hasReported ? '有报工' : '未报工' }}
        </view>
      </view>
      <!-- 备注：现场提示信息，弱化展示，不抢主信息 -->
      <view v-if="bundle.remark" class="bundle-remark">{{ bundle.remark }}</view>
      <view class="actions">
        <button class="btn sm" @click="openEdit(bundle)">编辑</button>
        <button class="btn sm danger" :disabled="bundle.hasReported" @click="removeBundle(bundle)">删除</button>
      </view>
    </view>

    <!-- 单条录入：保存后不关闭 -->
    <BottomSheet
      v-model:show="singleOpen"
      title="单条录入捆号"
      :dirty="singleDirty"
      show-footer
      @close="quantityFocus = false"
    >
      <view v-if="selectedStyle" class="alert info">
        {{ selectedStyle.name }}（{{ selectedStyle.styleNo }}）
        <text v-if="sessionSavedCount > 0"> · 本次已录入 {{ sessionSavedCount }} 捆 / {{ sessionSavedPieces }} 件</text>
      </view>
      <view class="field">
        <view class="field-label">码数（可选）</view>
        <input v-model="singleForm.size" class="input" maxlength="30" placeholder="例如 180# / XL" :adjust-position="true" cursor-spacing="20" />
      </view>
      <view class="field">
        <view class="field-label">件数</view>
        <input
          v-model="singleForm.quantity"
          class="input"
          type="number"
          :focus="quantityFocus"
          :adjust-position="true"
          cursor-spacing="20"
          placeholder="大于 0 的整数"
        />
      </view>
      <view class="field">
        <view class="field-label">备注（可选）</view>
        <input v-model="singleForm.remark" class="input" maxlength="200" :adjust-position="true" cursor-spacing="20" />
      </view>
      <view class="muted small">保存后弹窗不关闭，可继续录入下一捆；编号自动分配且不会复用。</view>

      <template #footer>
        <view class="form-actions" style="margin-top: 0">
          <button class="btn ghost" @click="singleOpen = false">完成</button>
          <button class="btn primary" :disabled="saving" @click="saveSingle">
            {{ saving ? '保存中…' : '保存并继续' }}
          </button>
        </view>
      </template>
    </BottomSheet>

    <!-- 文本批量 -->
    <BottomSheet v-model:show="textOpen" title="文本批量录入" :dirty="textDirty" show-footer @close="preview = null">
      <view class="muted small" style="margin-bottom: 12rpx">
        一行一个码数，后续每个数字是一捆的数量。例如：180# 10 20 30 30
      </view>
      <textarea
        v-model="text"
        class="textarea"
        rows="6"
        placeholder="180# 10 20 30 30&#10;165# 15 15 20&#10;S 20 30"
        :adjust-position="true"
        cursor-spacing="20"
        @input="preview = null"
      />
      <button class="btn sm" style="margin: 16rpx 0" :disabled="parsing" @click="parseText">
        {{ parsing ? '解析中…' : '解析预览' }}
      </button>
      <view v-if="preview">
        <view class="row between small">
          <text>共 {{ preview.totalBundles }} 捆 / {{ preview.totalPieces }} 件</text>
          <text :class="preview.errors.length ? 'danger-text' : 'muted'">{{ preview.errors.length }} 个错误</text>
        </view>
        <view v-for="item in preview ? preview.items : []" :key="`${item.lineNo}-${item.proposedBundleNo}`" class="preview-row">
          <text>#{{ item.proposedBundleNo }} · {{ item.size || '均码' }}</text>
          <text>{{ item.quantity }} 件</text>
        </view>
        <view v-for="err in preview ? preview.errors : []" :key="`${err.lineNo}-${err.message}`" class="danger-text small">
          第 {{ err.lineNo }} 行：{{ err.message }}
        </view>
        <view class="muted small" style="margin-top: 10rpx">{{ preview.notice }}</view>
      </view>

      <template #footer>
        <view class="form-actions" style="margin-top: 0">
          <button class="btn ghost" @click="textOpen = false">取消</button>
          <button class="btn primary" :disabled="saving || !preview?.canSave" @click="saveText">
            {{ saving ? '保存中…' : '确认保存' }}
          </button>
        </view>
      </template>
    </BottomSheet>

    <!-- 编辑捆号 -->
    <BottomSheet
      v-model:show="editOpen"
      :title="editTarget ? `编辑捆号 #${editTarget.bundleNo}` : '编辑捆号'"
      :dirty="editDirty"
      show-footer
    >
      <view v-if="editTarget?.hasReported" class="alert warn">
        已有报工历史，件数和码数锁定，只能改备注。
      </view>
      <view class="field">
        <view class="field-label">码数</view>
        <input
          v-model="editForm.size"
          class="input"
          :disabled="editTarget?.hasReported"
          maxlength="30"
          :adjust-position="true"
          cursor-spacing="20"
        />
      </view>
      <view class="field">
        <view class="field-label">件数</view>
        <input
          v-model="editForm.quantity"
          class="input"
          type="number"
          :disabled="editTarget?.hasReported"
          :adjust-position="true"
          cursor-spacing="20"
        />
      </view>
      <view class="field">
        <view class="field-label">备注</view>
        <input v-model="editForm.remark" class="input" maxlength="200" :adjust-position="true" cursor-spacing="20" />
      </view>

      <template #footer>
        <view class="form-actions" style="margin-top: 0">
          <button class="btn ghost" @click="editOpen = false">取消</button>
          <button class="btn primary" :disabled="saving" @click="saveEdit">
            {{ saving ? '保存中…' : '保存' }}
          </button>
        </view>
      </template>
    </BottomSheet>

    <AdminNav active="bundles" />
  </view>
</template>

<style scoped lang="scss">
@use '../../../styles/tokens' as *;

.page {
  padding-bottom: 160rpx;
}

.toolbar-row {
  display: flex;
  gap: 12rpx;
  align-items: center;
  margin-bottom: 16rpx;
  flex-wrap: wrap;
}

.search-input {
  flex: 1;
  min-width: 200rpx;
}

.bundle-no {
  font-size: 32rpx;
  font-weight: 700;
}

/* 备注：次要信息，小字浅色，最多两行，不参与主信息层级 */
.bundle-remark {
  margin-top: 10rpx;
  font-size: 24rpx;
  line-height: 1.5;
  color: $c-text-sub;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  word-break: break-all;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8rpx;
  margin-top: 12rpx;
}

.chip.reported {
  background: $c-warning-soft;
  color: $c-warning;
}

.actions {
  display: flex;
  gap: 10rpx;
  margin-top: 14rpx;
}

.preview-row {
  display: flex;
  justify-content: space-between;
  padding: 10rpx 0;
  border-bottom: 1rpx solid $c-border;
  font-size: $font-sub;
}

.danger-text {
  color: $c-danger;
}
</style>

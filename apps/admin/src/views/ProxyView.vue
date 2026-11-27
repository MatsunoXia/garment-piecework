<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';

import { api, type EmployeeRow, type StyleRow } from '../api';
import { confirmAction, toast, toastError } from '../ui';

const employees = ref<EmployeeRow[]>([]);
const styles = ref<StyleRow[]>([]);
const processes = ref<Array<{ id: string; name: string; unitPrice: string | null; priceStatus?: string }>>([]);
const bundles = ref<Array<{
  id: string;
  bundleNo: number;
  size: string | null;
  quantity: number;
  reported: boolean;
  reportedByName: string | null;
}>>([]);

const employeeId = ref('');
const styleId = ref('');
const processId = ref('');
const bundleIds = ref<string[]>([]);
const remark = ref('');
const loading = ref(false);
const submitting = ref(false);

const selectedBundles = computed(() => bundles.value.filter((item) => bundleIds.value.includes(item.id)));
const totalQuantity = computed(() => selectedBundles.value.reduce((sum, item) => sum + item.quantity, 0));

onMounted(async () => {
  try {
    const [employeeResult, styleResult] = await Promise.all([
      api.employees({ page: 1, pageSize: 200, status: 'active' }),
      api.styles({ page: 1, pageSize: 100, status: 'production' }),
    ]);
    employees.value = employeeResult.items;
    styles.value = styleResult.items;
  } catch (error) {
    toastError(error);
  }
});

async function onStyleChange(): Promise<void> {
  processId.value = '';
  bundleIds.value = [];
  processes.value = [];
  bundles.value = [];
  if (!styleId.value) return;
  try {
    const result = await api.processes(styleId.value);
    processes.value = result.items;
  } catch (error) {
    toastError(error);
  }
}

async function onProcessChange(): Promise<void> {
  bundleIds.value = [];
  bundles.value = [];
  if (!styleId.value || !processId.value) return;
  loading.value = true;
  try {
    const result = await api.bundleAvailability(styleId.value, processId.value);
    bundles.value = result.items;
  } catch (error) {
    toastError(error);
  } finally {
    loading.value = false;
  }
}

function toggleBundle(bundle: { id: string; reported: boolean; reportedByName: string | null }): void {
  if (bundle.reported) {
    toast(`该捆已由 ${bundle.reportedByName ?? '他人'} 报工`, 'warn');
    return;
  }
  const index = bundleIds.value.indexOf(bundle.id);
  if (index >= 0) bundleIds.value.splice(index, 1);
  else bundleIds.value.push(bundle.id);
}

function toggleAll(): void {
  const available = bundles.value.filter((item) => !item.reported).map((item) => item.id);
  bundleIds.value = bundleIds.value.length === available.length ? [] : available;
}

async function submit(): Promise<void> {
  if (!employeeId.value || !styleId.value || !processId.value || bundleIds.value.length === 0) {
    toast('请选择员工、款式、工序和至少一捆', 'warn');
    return;
  }
  const employee = employees.value.find((item) => item.id === employeeId.value);
  if (!confirmAction(`确认为「${employee?.name ?? ''}」代报 ${bundleIds.value.length} 捆、共 ${totalQuantity.value} 件？提交后立即通过。`)) return;

  submitting.value = true;
  try {
    const result = await api.proxyBatch({
      employeeId: employeeId.value,
      remark: remark.value.trim() || undefined,
      items: bundleIds.value.map((bundleId) => ({
        styleId: styleId.value,
        styleProcessId: processId.value,
        bundleId,
      })),
    });
    toast(`成功 ${result.successCount} 捆${result.failedCount ? `，失败 ${result.failedCount} 捆：${result.failures[0]?.message ?? ''}` : ''}`, result.failedCount ? 'warn' : 'success');
    bundleIds.value = [];
    remark.value = '';
    await onProcessChange();
  } catch (error) {
    toastError(error);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div>
    <div class="page-head">
      <div>
        <div class="page-title">管理员代报</div>
        <div class="page-sub">一次可选择多捆，提交后直接生成已通过报工</div>
      </div>
    </div>

    <div class="card">
      <div class="card-body">
        <div class="grid-3">
          <div class="field">
            <label>员工</label>
            <select v-model="employeeId" class="select">
              <option value="">请选择员工</option>
              <option v-for="employee in employees" :key="employee.id" :value="employee.id">
                {{ employee.name }}（{{ employee.employeeNo }}）
              </option>
            </select>
          </div>
          <div class="field">
            <label>款式（生产中）</label>
            <select v-model="styleId" class="select" @change="onStyleChange">
              <option value="">请选择款式</option>
              <option v-for="style in styles" :key="style.id" :value="style.id">
                {{ style.styleNo }} · {{ style.name }}
              </option>
            </select>
          </div>
          <div class="field">
            <label>工序</label>
            <select v-model="processId" class="select" @change="onProcessChange">
              <option value="">请选择工序</option>
              <option v-for="process in processes" :key="process.id" :value="process.id">
                {{ process.name }} · {{ process.unitPrice ? `¥${process.unitPrice}/件` : '未定价' }}
              </option>
            </select>
          </div>
        </div>
        <div class="field" style="margin-bottom: 0">
          <label>备注（选填）</label>
          <input v-model="remark" class="input" maxlength="200" placeholder="例如：员工手机没电，管理员代报" />
        </div>
      </div>
    </div>

    <div v-if="bundles.length > 0" class="card mt-16">
      <div class="card-head">
        <h3>选择捆号</h3>
        <div class="toolbar">
          <span class="hint">已选 {{ bundleIds.length }} 捆 / {{ totalQuantity }} 件</span>
          <button class="btn btn-sm" @click="toggleAll">全选未报工</button>
        </div>
      </div>
      <div class="card-body">
        <div class="bundle-grid">
          <button
            v-for="bundle in bundles"
            :key="bundle.id"
            type="button"
            class="bundle"
            :class="{ selected: bundleIds.includes(bundle.id), reported: bundle.reported }"
            @click="toggleBundle(bundle)"
          >
            <strong>#{{ bundle.bundleNo }}</strong>
            <span>{{ bundle.size || '均码' }} · {{ bundle.quantity }} 件</span>
            <span v-if="bundle.reported" class="tag tag-orange">{{ bundle.reportedByName || '已报' }}</span>
          </button>
        </div>
      </div>
    </div>

    <div v-if="bundleIds.length > 0" class="card mt-16">
      <div class="card-body flex items-center" style="justify-content: space-between">
        <div>已选 <strong>{{ bundleIds.length }}</strong> 捆，共 <strong>{{ totalQuantity }}</strong> 件</div>
        <button class="btn btn-primary" :disabled="submitting" @click="submit">
          {{ submitting ? '提交中…' : '确认代报（立即通过）' }}
        </button>
      </div>
    </div>

    <div v-if="loading" class="empty">加载中…</div>
  </div>
</template>

<style scoped>
.bundle-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 10px; }
.bundle {
  display: flex; flex-direction: column; gap: 3px; padding: 12px; border-radius: 9px;
  border: 1px solid var(--border); background: var(--panel-2); cursor: pointer; text-align: left;
}
.bundle.selected { border-color: var(--primary); background: var(--primary-weak); }
.bundle.reported { opacity: 0.55; cursor: not-allowed; }
</style>

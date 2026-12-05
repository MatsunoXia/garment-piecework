<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';

import { api, type StyleBasicInfoPayload, type StyleRow, type Workshop } from '../api';
import Modal from '../components/Modal.vue';
import Pager from '../components/Pager.vue';
import { formatDate, statusText, statusTone, toast, toastError } from '../ui';
import {
  compareDecimal3,
  formatAmount3,
  formatDecimal3,
  formatQuantity,
  isNegativeDecimal,
  parseMoneyInput,
  parseQuantityInput,
  subDecimal3,
  sumDecimal3,
} from '../utils/decimal';
import { formatIsoDate, isValidIsoDate } from '../utils/date';

const router = useRouter();
const rows = ref<StyleRow[]>([]);
const total = ref(0);
const workshops = ref<Workshop[]>([]);
const templates = ref<Array<{ id: string; name: string; items: Array<{ name: string; groupName: string | null }> }>>([]);
const loading = ref(false);

/** 迁移 0004 是否已执行：false 时经营信息禁用并给出提示 */
const basicInfoEnabled = ref(true);

const query = reactive({
  page: 1,
  pageSize: 20,
  keyword: '',
  status: '' as '' | 'production' | 'completed' | 'settled' | 'archived',
});

const createOpen = ref(false);
const saving = ref(false);
/** 经营信息折叠区展开状态（默认收起，避免干扰现场录单） */
const basicOpen = ref(false);
const form = reactive({
  name: '',
  remark: '',
  productionScope: 'all' as 'all' | 'workshops',
  workshopIds: [] as string[],
  templateId: '',
  processes: [] as Array<{ name: string; unitPrice: string }>,
  customerName: '',
  orderQuantity: '',
  wholeGarmentPrice: '',
  expectedDeliveryDate: '',
});

/** 工序总价（Σ 有效单价，3 位小数；未定价/非法输入不计入） */
const processTotalText = computed(() =>
  sumDecimal3(form.processes.map((item) => item.unitPrice)),
);
/** 未定价道数（单价留空） */
const unpricedCount = computed(
  () => form.processes.filter((item) => item.name.trim() && !item.unitPrice.trim()).length,
);
/** 整件报价（工序汇总区固定 3 位小数）：空 → null */
const quoteFixedText = computed(() =>
  form.wholeGarmentPrice.trim() === '' ? null : formatDecimal3(form.wholeGarmentPrice),
);
/** 差额 = 报价 − 工序总价；报价空 → null（展示为 "—"） */
const quoteDiff = computed(() => subDecimal3(form.wholeGarmentPrice, processTotalText.value));

async function load(): Promise<void> {
  loading.value = true;
  try {
    const result = await api.styles({
      page: query.page,
      pageSize: query.pageSize,
      keyword: query.keyword || undefined,
      status: query.status || undefined,
    });
    rows.value = result.items;
    total.value = result.total;
  } catch (error) {
    toastError(error);
  } finally {
    loading.value = false;
  }
}

function search(): void {
  query.page = 1;
  void load();
}

onMounted(async () => {
  // 能力开关失败不影响列表（未迁移时降级展示「—」）
  api
    .styleFeatures()
    .then((flags) => {
      basicInfoEnabled.value = flags.basicInfoEnabled;
    })
    .catch(() => {
      basicInfoEnabled.value = false;
    });

  try {
    const [workshopList, templateList] = await Promise.all([api.workshops(), api.templates()]);
    workshops.value = workshopList;
    templates.value = templateList;
  } catch (error) {
    toastError(error);
  }
  await load();
});

function openCreate(): void {
  form.name = '';
  form.remark = '';
  form.productionScope = 'all';
  form.workshopIds = [];
  form.templateId = '';
  form.processes = [];
  form.customerName = '';
  form.orderQuantity = '';
  form.wholeGarmentPrice = '';
  form.expectedDeliveryDate = '';
  basicOpen.value = false;
  createOpen.value = true;
}

function applyTemplate(): void {
  const template = templates.value.find((item) => item.id === form.templateId);
  if (!template) return;
  form.processes = template.items.map((item) => ({
    name: item.name,
    unitPrice: '',
  }));
}

function addProcess(): void {
  form.processes.push({ name: '', unitPrice: '' });
}

function removeProcess(index: number): void {
  form.processes.splice(index, 1);
}

/** 经营信息四字段校验 + 空值不提交（PRD D2） */
function buildBasicInfoPayload():
  | { ok: true; payload: StyleBasicInfoPayload }
  | { ok: false; message: string } {
  const payload: StyleBasicInfoPayload = {};

  const customerName = form.customerName.trim();
  if (customerName) {
    if (customerName.length > 50) return { ok: false, message: '客户公司名称最多 50 个字符' };
    payload.customerName = customerName;
  }

  const quantity = parseQuantityInput(form.orderQuantity);
  if (quantity.error) return { ok: false, message: quantity.error };
  if (quantity.value !== null) payload.orderQuantity = quantity.value;

  const price = parseMoneyInput(form.wholeGarmentPrice);
  if (price.error) return { ok: false, message: price.error };
  if (price.value !== null) payload.wholeGarmentPrice = price.value;

  const delivery = form.expectedDeliveryDate.trim();
  if (delivery) {
    if (!isValidIsoDate(delivery)) return { ok: false, message: '预计交期需为有效日期（YYYY-MM-DD）' };
    payload.expectedDeliveryDate = delivery;
  }

  return { ok: true, payload };
}

async function submitCreate(): Promise<void> {
  if (saving.value) return;

  if (!form.name.trim()) {
    toast('请填写款式名称', 'warn');
    return;
  }
  if (form.productionScope === 'workshops' && form.workshopIds.length === 0) {
    toast('请选择至少一个生产车间', 'warn');
    return;
  }
  for (const [index, item] of form.processes.entries()) {
    if (!item.name.trim()) continue;
    const price = parseMoneyInput(item.unitPrice);
    if (price.error) {
      toast(`第 ${index + 1} 道工序单价格式不正确：${price.error}`, 'warn');
      return;
    }
  }

  // 迁移 0004 未执行时不提交经营信息（后端会返回 STYLE_BASIC_MIGRATION_REQUIRED）
  const basic = basicInfoEnabled.value
    ? buildBasicInfoPayload()
    : ({ ok: true, payload: {} } as const);
  if (!basic.ok) {
    toast(basic.message, 'warn');
    basicOpen.value = true;
    return;
  }

  const processes = form.processes
    .filter((item) => item.name.trim())
    .map((item, index) => ({
      name: item.name.trim(),
      unitPrice: item.unitPrice.trim() || undefined,
      sortOrder: index,
    }));

  // R-01：报价低于工序总价 → 非阻断警告，仍允许保存
  const price = parseMoneyInput(form.wholeGarmentPrice);
  if (price.value !== null && compareDecimal3(price.value, processTotalText.value) < 0) {
    toast(
      `报价 ¥${formatAmount3(price.value)} 低于工序总价 ¥${formatDecimal3(processTotalText.value)}，请确认是否为让利单`,
      'warn',
    );
  }

  saving.value = true;
  try {
    const created = await api.createStyle({
      name: form.name.trim(),
      remark: form.remark.trim() || undefined,
      productionScope: form.productionScope,
      workshopIds: form.productionScope === 'workshops' ? form.workshopIds : undefined,
      processes,
      ...basic.payload,
    });
    toast(`款式创建成功：${created.styleNo}`, 'success');
    createOpen.value = false;
    await router.push(`/styles/${created.id}`);
  } catch (error) {
    toastError(error);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div>
    <div class="page-head">
      <div>
        <div class="page-title">款式管理</div>
        <div class="page-sub">款式编号自动生成 KYYYYMMNNN；同一款式工序只有一套当前工价</div>
      </div>
      <button class="btn btn-primary" @click="openCreate">新建款式</button>
    </div>

    <div v-if="!basicInfoEnabled" class="alert alert-warn">
      经营信息（客户公司 / 订单件数 / 整件报价 / 交期 / 其他成本）暂不可用：需先执行迁移 0004。现有款式与工价功能不受影响。
    </div>

    <div class="card">
      <div class="card-head">
        <div class="toolbar">
          <input v-model="query.keyword" class="input" placeholder="款式名称 / 编号" @keyup.enter="search" />
          <select v-model="query.status" class="select" @change="search">
            <option value="">全部状态</option>
            <option value="production">生产中</option>
            <option value="completed">已完成</option>
            <option value="settled">已结算</option>
            <option value="archived">已归档</option>
          </select>
          <button class="btn" @click="search">查询</button>
        </div>
      </div>

      <div class="table-scroll">
        <table class="table">
          <thead>
            <tr>
              <th>款式</th>
              <th>状态</th>
              <th>生产范围</th>
              <th>客户公司</th>
              <th class="num">订单件数</th>
              <th class="num">整件报价</th>
              <th>预计交期</th>
              <th class="num">工序</th>
              <th class="num">捆号</th>
              <th class="num">待审核</th>
              <th class="num">已结算</th>
              <th>创建时间</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.id">
              <td>
                <div class="mono hint">{{ row.styleNo }}</div>
                <strong>{{ row.name }}</strong>
                <span v-if="row.hasZeroPrice" class="tag tag-orange" style="margin-left: 6px">有 0 元工价</span>
                <span v-if="row.hasUnpriced" class="tag tag-orange" style="margin-left: 6px">未定价 {{ row.unpricedCount }}</span>
              </td>
              <td><span class="tag" :class="statusTone(row.status)">{{ statusText(row.status) }}</span></td>
              <td>
                <span v-if="row.productionScope === 'all'" class="tag tag-gray">全公司</span>
                <span v-else class="tag tag-blue">指定车间（{{ row.workshopCount }}）</span>
              </td>
              <td>
                <span v-if="row.customerName">{{ row.customerName }}</span>
                <span v-else class="muted">未填写</span>
              </td>
              <td class="num mono">
                <span v-if="row.orderQuantity !== null">{{ formatQuantity(row.orderQuantity) }}</span>
                <span v-else class="muted">—</span>
              </td>
              <td class="num mono">
                <span v-if="row.wholeGarmentPrice !== null">¥{{ formatAmount3(row.wholeGarmentPrice) }}</span>
                <span v-else class="muted">未填写</span>
              </td>
              <td class="mono">
                <span v-if="row.expectedDeliveryDate">{{ formatIsoDate(row.expectedDeliveryDate) }}</span>
                <span v-else class="muted">—</span>
              </td>
              <td class="num">{{ row.processCount }}</td>
              <td class="num">{{ row.bundleCount }}</td>
              <td class="num">
                <span :class="{ 'tag tag-orange': row.pendingReportCount > 0, muted: row.pendingReportCount === 0 }">
                  {{ row.pendingReportCount }}
                </span>
              </td>
              <td class="num">{{ row.settlementCount }}</td>
              <td class="hint">{{ formatDate(row.createdAt) }}</td>
              <td><button class="btn btn-sm" @click="router.push(`/styles/${row.id}`)">详情</button></td>
            </tr>
            <tr v-if="!loading && rows.length === 0">
              <td colspan="13" class="empty">还没有款式。点击「新建款式」开始录入生产任务。</td>
            </tr>
            <tr v-if="loading && rows.length === 0">
              <td colspan="13" class="empty">加载中…</td>
            </tr>
          </tbody>
        </table>
      </div>
      <Pager v-model:page="query.page" :page-size="query.pageSize" :total="total" @update:page="load" />
    </div>

    <Modal v-if="createOpen" title="新建款式" wide @close="createOpen = false">
      <div class="grid-2">
        <div class="field">
          <label>款式名称</label>
          <input v-model="form.name" class="input" maxlength="100" />
        </div>
        <div class="field">
          <label>备注</label>
          <input v-model="form.remark" class="input" maxlength="200" />
        </div>
      </div>

      <div class="field">
        <label>生产范围</label>
        <div class="flex gap-12">
          <label class="check"><input v-model="form.productionScope" type="radio" value="all" /> 全公司员工</label>
          <label class="check"><input v-model="form.productionScope" type="radio" value="workshops" /> 指定车间</label>
        </div>
      </div>

      <div v-if="form.productionScope === 'workshops'" class="field">
        <label>允许生产的车间</label>
        <div class="flex gap-12" style="flex-wrap: wrap">
          <label v-for="workshop in workshops" :key="workshop.id" class="check">
            <input v-model="form.workshopIds" type="checkbox" :value="workshop.id" /> {{ workshop.name }}
          </label>
          <span v-if="workshops.length === 0" class="muted">请先在「车间管理」创建车间</span>
        </div>
      </div>

      <!-- 经营信息（可选）：可稍后补充，空值不提交 -->
      <div class="collapse">
        <div class="collapse-head" @click="basicOpen = !basicOpen">
          <span>
            经营信息（可选）
            <span class="collapse-hint">客户公司 / 件数 / 报价 / 交期，可稍后补充</span>
          </span>
          <span class="muted">{{ basicOpen ? '收起' : '展开' }}</span>
        </div>
        <div v-if="basicOpen" class="collapse-body">
          <div v-if="!basicInfoEnabled" class="alert alert-warn">
            需先执行迁移 0004 才能保存经营信息；本次创建仍可正常保存名称、范围与工序。
          </div>
          <div class="grid-2">
            <div class="field">
              <label>客户公司</label>
              <input
                v-model="form.customerName"
                class="input"
                maxlength="50"
                placeholder="下单公司名称，留空=未填写"
                :disabled="!basicInfoEnabled"
              />
            </div>
            <div class="field">
              <label>订单件数</label>
              <input
                v-model="form.orderQuantity"
                class="input mono"
                inputmode="numeric"
                placeholder="留空=未填写"
                :disabled="!basicInfoEnabled"
              />
            </div>
            <div class="field">
              <label>整件报价（元 / 件）</label>
              <input
                v-model="form.wholeGarmentPrice"
                class="input mono"
                inputmode="decimal"
                placeholder="最多三位小数，留空=未填写"
                :disabled="!basicInfoEnabled"
              />
            </div>
            <div class="field">
              <label>预计交付日期</label>
              <input
                v-model="form.expectedDeliveryDate"
                class="input mono"
                type="date"
                :disabled="!basicInfoEnabled"
              />
            </div>
          </div>
          <div class="hint">经营信息只用于经营参考，不参与工资计算，员工端不可见。</div>
        </div>
      </div>

      <div class="field">
        <label>工序模板（可选）</label>
        <div class="flex gap-8">
          <select v-model="form.templateId" class="select">
            <option value="">不使用模板</option>
            <option v-for="template in templates" :key="template.id" :value="template.id">{{ template.name }}</option>
          </select>
          <button class="btn" type="button" :disabled="!form.templateId" @click="applyTemplate">填充工序</button>
        </div>
        <span class="hint">模板只填充工序名称，工价需要按本款单独填写。单价支持三位小数，如 0.005；留空表示未定价。</span>
      </div>

      <div class="field">
        <label>工序与工价</label>
        <div class="table-scroll">
          <table class="table">
            <thead>
              <tr>
                <th>工序名称</th>
                <th style="width: 130px">单价（元）</th>
                <th style="width: 60px"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(process, index) in form.processes" :key="index">
                <td><input v-model="process.name" class="input" maxlength="100" /></td>
                <td><input v-model="process.unitPrice" class="input mono" inputmode="decimal" /></td>
                <td><button class="btn btn-sm btn-danger" type="button" @click="removeProcess(index)">删</button></td>
              </tr>
              <tr v-if="form.processes.length === 0">
                <td colspan="3" class="empty">还没有工序，可以先创建款式再补录工价</td>
              </tr>
            </tbody>
            <tfoot>
              <tr>
                <td colspan="3">
                  <div class="summary-row">
                    <span class="summary-item">
                      <span>工序总价</span>
                      <b class="mono">¥{{ processTotalText }}</b>
                    </span>
                    <span class="summary-item">
                      <span>整件报价</span>
                      <b class="mono">{{ quoteFixedText === null ? '—' : `¥${quoteFixedText}` }}</b>
                    </span>
                    <span class="summary-item">
                      <span>差额</span>
                      <b class="mono" :class="{ neg: quoteDiff !== null && isNegativeDecimal(quoteDiff) }">
                        {{ quoteDiff === null ? '—' : `¥${quoteDiff}` }}
                      </b>
                    </span>
                    <span class="summary-item">
                      <span>未定价</span>
                      <b class="mono">{{ unpricedCount }} 道</b>
                    </span>
                  </div>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <button class="btn btn-sm mt-12" type="button" @click="addProcess">+ 添加工序</button>
      </div>

      <template #footer>
        <button class="btn" :disabled="saving" @click="createOpen = false">取消</button>
        <button class="btn btn-primary" :disabled="saving" @click="submitCreate">
          {{ saving ? '提交中…' : '创建款式' }}
        </button>
      </template>
    </Modal>
  </div>
</template>

<style scoped>
.check { display: inline-flex; gap: 6px; align-items: center; font-size: 14px; }
</style>

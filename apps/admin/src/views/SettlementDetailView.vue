<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';

import { api, type SettlementDetail } from '../api';
import { formatDateTime, money, statusText, statusTone, toastError } from '../ui';

const route = useRoute();
const detail = ref<SettlementDetail | null>(null);
const loading = ref(true);

const hasDifference = computed(
  () => !!detail.value && Number(detail.value.difference) !== 0,
);

async function load(): Promise<void> {
  loading.value = true;
  try {
    detail.value = await api.settlement(String(route.params.id));
  } catch (error) {
    toastError(error);
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-if="detail">
    <div class="page-head">
      <div>
        <div class="page-title">结算详情</div>
        <div class="page-sub">
          {{ detail.employee.name }}（{{ detail.employee.employeeNo }}） ·
          {{ detail.style.name }} <span class="mono">（{{ detail.style.styleNo }}）</span>
        </div>
      </div>
      <div class="toolbar">
        <router-link class="btn" to="/settlements">返回列表</router-link>
      </div>
    </div>

    <div v-if="hasDifference" class="alert alert-warn">
      当前工价计算的金额为 {{ money(detail.currentAmount) }}，结算记录金额为 {{ money(detail.totalAmount) }}，差额
      {{ money(detail.difference) }}。已结算金额保持不变，差额不自动补发；如已线下发放，请自行核对处理。
    </div>

    <div class="stats mb-12">
      <div class="stat">
        <div class="stat-label">结算金额</div>
        <div class="stat-value" style="font-size: 20px">{{ money(detail.totalAmount) }}</div>
      </div>
      <div class="stat">
        <div class="stat-label">当前工价计算金额</div>
        <div class="stat-value" style="font-size: 20px">{{ money(detail.currentAmount) }}</div>
      </div>
      <div class="stat">
        <div class="stat-label">发放方式</div>
        <div class="stat-value" style="font-size: 18px">{{ statusText(detail.paymentMethod) }}</div>
      </div>
      <div class="stat">
        <div class="stat-label">结算时间</div>
        <div class="stat-value" style="font-size: 15px">{{ formatDateTime(detail.settledAt) }}</div>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-head"><h3>基本信息</h3></div>
        <div class="card-body">
          <dl class="detail-list">
            <dt>员工</dt><dd>{{ detail.employee.name }}（{{ detail.employee.employeeNo }}）</dd>
            <dt>员工状态</dt><dd>{{ statusText(detail.employee.status) }}</dd>
            <dt>款式</dt><dd>{{ detail.style.name }}（{{ detail.style.styleNo }}）</dd>
            <dt>款式状态</dt><dd><span class="tag" :class="statusTone(detail.style.status)">{{ statusText(detail.style.status) }}</span></dd>
            <dt>经办人</dt><dd>{{ detail.operator || '-' }}</dd>
            <dt>备注</dt><dd>{{ detail.remark || '-' }}</dd>
          </dl>
        </div>
      </div>

      <div class="card">
        <div class="card-head"><h3>结算说明</h3></div>
        <div class="card-body" style="padding-top: 8px">
          <p class="muted">本期不提供结算修正、重新开启和差额补发，已结算金额保持不变。</p>
          <div v-if="detail.adjustments.length === 0" class="muted">暂无历史调整记录</div>
          <ul v-else class="audit-list">
            <li v-for="item in detail.adjustments" :key="item.id">
              <div>{{ item.summary }}</div>
              <div class="hint">{{ formatDateTime(item.createdAt) }}</div>
            </li>
          </ul>
        </div>
      </div>
    </div>

    <div class="card mt-16">
      <div class="card-head"><h3>工序明细</h3></div>
      <div class="table-scroll">
        <table class="table">
          <thead><tr><th>工序</th><th>分组</th><th class="num">数量</th><th class="num">单价</th><th class="num">金额</th></tr></thead>
          <tbody>
            <tr v-for="item in detail.processItems" :key="item.id">
              <td>{{ item.processName }}</td>
              <td class="muted">{{ item.groupName || '-' }}</td>
              <td class="num">{{ item.quantity }}</td>
              <td class="num mono">{{ item.unitPrice }}</td>
              <td class="num mono">{{ item.amount }}</td>
            </tr>
            <tr v-if="detail.processItems.length === 0"><td colspan="5" class="empty">无工序明细</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card mt-16">
      <div class="card-head"><h3>报工依据（{{ detail.reportItems.length }} 条）</h3></div>
      <div class="table-scroll">
        <table class="table">
          <thead><tr><th>工序</th><th>捆号</th><th>码数</th><th class="num">数量</th><th class="num">单价</th><th class="num">金额</th></tr></thead>
          <tbody>
            <tr v-for="item in detail.reportItems" :key="item.id">
              <td>{{ item.processName }}</td>
              <td class="mono">{{ item.bundleNo }}</td>
              <td>{{ item.size || '-' }}</td>
              <td class="num">{{ item.quantity }}</td>
              <td class="num mono">{{ item.unitPrice }}</td>
              <td class="num mono">{{ item.amount }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
  <div v-else-if="loading" class="empty">加载中…</div>
  <div v-else class="empty">结算记录不存在</div>
</template>

<style scoped>
.audit-list { list-style: none; margin: 0; padding: 0; }
.audit-list li { padding: 8px 0; border-bottom: 1px solid var(--border); font-size: 13px; }
.audit-list li:last-child { border-bottom: none; }
</style>

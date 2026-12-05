<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { api, type ReportRow } from '../api';
import { formatDateTime, money, statusText, statusTone, toastError } from '../ui';

interface EmployeeDetail {
  id: string;
  employeeNo: string;
  name: string;
  status: string;
  remark: string | null;
  createdAt: string;
  isBound: boolean;
  wechat: string | null;
  boundAt: string | null;
  workshops: Array<{ id: string; name: string; status: string }>;
  reportCounts: Record<string, number>;
  recentSettlements: Array<{ id: string; totalAmount: string; settledAt: string; styleName: string; styleNo: string }>;
}

const route = useRoute();
const router = useRouter();
const employee = ref<EmployeeDetail | null>(null);
const reports = ref<ReportRow[]>([]);
const wages = ref<Array<{
  styleId: string;
  styleNo: string;
  styleName: string;
  styleStatus: string;
  quantity: number;
  amount: string;
  settled: boolean;
  settledAmount: string | null;
}>>([]);
const loading = ref(true);

onMounted(async () => {
  const id = String(route.params.id);
  try {
    const [detail, reportResult, wageResult] = await Promise.all([
      api.employee(id) as Promise<unknown>,
      api.reports({ page: 1, pageSize: 50, employeeId: id }),
      api.payrollEmployee(id, { page: 1, pageSize: 50 }),
    ]);
    employee.value = detail as EmployeeDetail;
    reports.value = reportResult.items;
    wages.value = wageResult.items;
  } catch (error) {
    toastError(error);
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div v-if="employee">
    <div class="page-head">
      <div>
        <div class="page-title">{{ employee.name }} <span class="muted mono">{{ employee.employeeNo }}</span></div>
        <div class="page-sub">
          车间：{{ employee.workshops.map((item) => item.name).join('、') || '未分配' }} ·
          微信：{{ employee.isBound ? employee.wechat : '未绑定' }} ·
          状态：{{ employee.status === 'active' ? '正常' : '已停用' }}
        </div>
      </div>
      <div class="toolbar">
        <button class="btn" @click="router.push('/employees')">返回员工列表</button>
        <router-link class="btn btn-primary" to="/reports">去审核报工</router-link>
      </div>
    </div>

    <div class="stats mb-12">
      <div class="stat"><div class="stat-label">待审核报工</div><div class="stat-value">{{ employee.reportCounts.pending ?? 0 }}</div></div>
      <div class="stat"><div class="stat-label">已通过报工</div><div class="stat-value">{{ employee.reportCounts.approved ?? 0 }}</div></div>
      <div class="stat"><div class="stat-label">已驳回报工</div><div class="stat-value">{{ employee.reportCounts.rejected ?? 0 }}</div></div>
      <div class="stat"><div class="stat-label">最近结算</div><div class="stat-value" style="font-size: 18px">{{ employee.recentSettlements.length }} 笔</div></div>
    </div>

    <div class="card">
      <div class="card-head"><h3>报工记录</h3></div>
      <div class="table-scroll">
        <table class="table">
          <thead><tr><th>时间</th><th>款式</th><th>工序</th><th>捆号</th><th class="num">件数</th><th>状态</th></tr></thead>
          <tbody>
            <tr v-for="report in reports" :key="report.id">
              <td class="hint">{{ formatDateTime(report.reportedAt) }}</td>
              <td>{{ report.style.name }}</td>
              <td>{{ report.process.name }}</td>
              <td class="mono">#{{ report.bundle.bundleNo }}</td>
              <td class="num">{{ report.bundle.quantity }}</td>
              <td><span class="tag" :class="statusTone(report.status)">{{ statusText(report.status) }}</span></td>
            </tr>
            <tr v-if="reports.length === 0"><td colspan="6" class="empty">暂无报工</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card mt-16">
      <div class="card-head"><h3>工资（按款式）</h3></div>
      <div class="table-scroll">
        <table class="table">
          <thead><tr><th>款式</th><th class="num">件数</th><th class="num">金额</th><th>结算状态</th><th class="num">已结算金额</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="wage in wages" :key="wage.styleId">
              <td>{{ wage.styleName }}<div class="hint mono">{{ wage.styleNo }}</div></td>
              <td class="num">{{ wage.quantity }}</td>
              <td class="num mono"><strong>{{ money(wage.amount) }}</strong></td>
              <td><span class="tag" :class="wage.settled ? 'tag-green' : 'tag-orange'">{{ wage.settled ? '已结算' : '未结算' }}</span></td>
              <td class="num mono">{{ wage.settledAmount ? money(wage.settledAmount) : '-' }}</td>
              <td>
                <router-link v-if="wage.settled" class="btn btn-sm" to="/settlements">查看结算</router-link>
                <span v-else class="muted">待结算</span>
              </td>
            </tr>
            <tr v-if="wages.length === 0"><td colspan="6" class="empty">暂无工资</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="card mt-16">
      <div class="card-head"><h3>最近结算</h3></div>
      <div class="table-scroll">
        <table class="table">
          <thead><tr><th>时间</th><th>款式</th><th class="num">金额</th></tr></thead>
          <tbody>
            <tr v-for="item in employee.recentSettlements" :key="item.id">
              <td class="hint">{{ formatDateTime(item.settledAt) }}</td>
              <td>{{ item.styleName }} <span class="hint mono">{{ item.styleNo }}</span></td>
              <td class="num mono">{{ money(item.totalAmount) }}</td>
            </tr>
            <tr v-if="employee.recentSettlements.length === 0"><td colspan="3" class="empty">暂无结算</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
  <div v-else-if="loading" class="empty">加载中…</div>
  <div v-else class="empty">员工不存在</div>
</template>

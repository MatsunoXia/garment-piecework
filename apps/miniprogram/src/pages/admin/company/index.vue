<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShow } from '@dcloudio/uni-app';

import { api } from '../../../api';
import AdminNav from '../../../components/AdminNav.vue';
import BottomSheet from '../../../components/BottomSheet.vue';
import { clearAuth, getProfile, guard } from '../../../utils/auth';
import { confirm, formatDateTime, prompt, statusText, toast, toastError } from '../../../utils/request';

/** 小程序版本（关于页展示；与 package.json version 保持一致） */
const APP_VERSION = '1.1.0';

type SheetKey = '' | 'profile' | 'company' | 'invite' | 'admins' | 'web' | 'about';

const company = ref<Awaited<ReturnType<typeof api.company>> | null>(null);
const invitation = ref<Awaited<ReturnType<typeof api.invitations>>[number] | null>(null);
const admins = ref<Array<{ id: string; name: string; status: string; is_founder: boolean; joined_at: string }>>([]);
const invitations = ref<Array<{ id: string; status: string; expiresAt: string | null; createdAt: string; usedCount: number }>>([]);
const adminToken = ref('');
const loading = ref(false);
const loadError = ref('');
const profile = getProfile();

const sheetOpen = ref(false);
const activeSheet = ref<SheetKey>('');

const sheetTitle = computed(() => {
  switch (activeSheet.value) {
    case 'profile':
      return '我的资料';
    case 'company':
      return '公司资料';
    case 'invite':
      return '邀请码（公司NO）';
    case 'admins':
      return '管理员账号';
    case 'web':
      return 'Web 设置';
    case 'about':
      return '关于';
    default:
      return '';
  }
});

const inviteStatusText = computed(() => {
  if (!invitation.value) return '未生成';
  if (invitation.value.status !== 'active') return '已停用';
  return '可用';
});

onShow(async () => {
  if (!guard('admin')) return;
  await load();
});

async function load(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    // 小程序端不再请求操作日志（日志仅在 Web 后台查看）
    const [info, inviteList, adminList, adminInviteList] = await Promise.all([
      api.company(),
      api.invitations(),
      api.admins(),
      api.adminInvitations(),
    ]);
    company.value = info;
    invitation.value = inviteList.find((item) => item.status === 'active') ?? inviteList[0] ?? null;
    admins.value = adminList;
    invitations.value = adminInviteList;
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : '加载失败，请重试';
    toastError(error);
  } finally {
    loading.value = false;
  }
}

function openSheet(key: SheetKey): void {
  activeSheet.value = key;
  sheetOpen.value = true;
}

function copy(value: string): void {
  if (!value) {
    toast('暂无可复制内容');
    return;
  }
  uni.setClipboardData({ data: value });
}

function go(url: string): void {
  uni.navigateTo({ url });
}

async function renameCompany(): Promise<void> {
  const input = await prompt('修改公司名称', company.value?.name ?? '');
  if (input === null || !input.trim()) return;
  try {
    await api.renameCompany(input.trim());
    toast('公司名称已更新', 'success');
    await load();
  } catch (error) {
    toastError(error);
  }
}

async function createInvitation(): Promise<void> {
  try {
    const result = await api.createInvitation();
    toast(`公司NO：${result.code}`, 'success');
    await load();
  } catch (error) {
    toastError(error);
  }
}

async function disableInvitation(): Promise<void> {
  if (!invitation.value) return;
  if (!(await confirm('停用当前公司NO？员工将无法再用它加入。', '确认停用'))) return;
  try {
    await api.updateInvitation(invitation.value.id, 'disabled');
    toast('已停用', 'success');
    await load();
  } catch (error) {
    toastError(error);
  }
}

async function setWebPassword(): Promise<void> {
  const input = await prompt('设置 Web 管理密码（至少 8 位）', '');
  if (input === null) return;
  if (input.trim().length < 8) {
    toast('密码至少 8 位');
    return;
  }
  try {
    const result = await api.setWebPassword(input.trim());
    toast(result.message, 'success');
    await load();
  } catch (error) {
    toastError(error);
  }
}

async function createAdminInvitation(): Promise<void> {
  try {
    const result = await api.createAdminInvitation();
    adminToken.value = result.invitationToken;
    toast('管理员邀请口令已生成', 'success');
    await load();
  } catch (error) {
    toastError(error);
  }
}

async function toggleAdminInvitation(id: string, status: string): Promise<void> {
  const next = status === 'active' ? 'disabled' : 'active';
  if (!(await confirm(next === 'disabled' ? '停用该管理员邀请？' : '启用该管理员邀请？'))) return;
  try {
    await api.updateAdminInvitation(id, next);
    toast('已更新', 'success');
    await load();
  } catch (error) {
    toastError(error);
  }
}

async function logout(): Promise<void> {
  if (!(await confirm('退出登录后将回到身份选择，需要重新进入。', '退出登录'))) return;
  clearAuth();
  uni.reLaunch({ url: '/pages/login/index' });
}
</script>

<template>
  <view class="page with-nav">
    <view class="profile-head">
      <view class="avatar">{{ (profile?.name || '管').slice(0, 1) }}</view>
      <view class="profile-text">
        <view class="name">{{ profile?.name || '管理员' }}</view>
        <view class="muted small">{{ company?.name || '—' }} · 管理员</view>
      </view>
    </view>

    <view v-if="loading && !company">
      <view v-for="index in 3" :key="index" class="skeleton-card">
        <view class="skeleton skeleton-line w60"></view>
        <view class="skeleton skeleton-line w40"></view>
      </view>
    </view>

    <view v-else-if="loadError" class="error-state">
      <view class="error-text">{{ loadError }}</view>
      <button class="btn ghost sm" @click="load">重试</button>
    </view>

    <template v-else>
      <!-- 功能列表 -->
      <view class="card menu-card">
        <view class="menu" @click="openSheet('profile')">
          <view class="menu-main">
            <text class="menu-label">我的资料</text>
            <text class="muted small">{{ profile?.name || '管理员' }} · 管理员</text>
          </view>
          <text class="arrow">›</text>
        </view>
        <view class="menu" @click="openSheet('company')">
          <view class="menu-main">
            <text class="menu-label">公司资料</text>
            <text class="muted small">{{ company?.companyNo || '-' }} · {{ company?.name || '—' }}</text>
          </view>
          <text class="arrow">›</text>
        </view>
        <view class="menu" @click="openSheet('invite')">
          <view class="menu-main">
            <text class="menu-label">邀请码（公司NO）</text>
            <text class="muted small">{{ invitation?.code || '未生成' }} · {{ inviteStatusText }}</text>
          </view>
          <text class="arrow">›</text>
        </view>
        <view class="menu" @click="go('/pages/admin/workshops/index')">
          <view class="menu-main">
            <text class="menu-label">车间管理</text>
            <text class="muted small">车间决定员工可参与的款式</text>
          </view>
          <text class="arrow">›</text>
        </view>
        <view class="menu" @click="go('/pages/admin/groups/index')">
          <view class="menu-main">
            <text class="menu-label">工序分组</text>
            <text class="muted small">缝纫 / 后整理 / 包装等辅助分类</text>
          </view>
          <text class="arrow">›</text>
        </view>
        <view class="menu" @click="go('/pages/admin/employees/index')">
          <view class="menu-main">
            <text class="menu-label">员工管理</text>
            <text class="muted small">新增员工、分配车间、绑定微信</text>
          </view>
          <text class="arrow">›</text>
        </view>
        <view class="menu" @click="openSheet('admins')">
          <view class="menu-main">
            <text class="menu-label">管理员账号</text>
            <text class="muted small">共 {{ admins.length }} 位管理员</text>
          </view>
          <text class="arrow">›</text>
        </view>
        <view class="menu" @click="openSheet('web')">
          <view class="menu-main">
            <text class="menu-label">Web 设置</text>
            <text class="muted small">{{ company?.webPasswordConfigured ? 'Web 密码已设置' : 'Web 密码未设置' }}</text>
          </view>
          <text class="arrow">›</text>
        </view>
        <view class="menu" @click="openSheet('about')">
          <view class="menu-main">
            <text class="menu-label">关于</text>
            <text class="muted small">版本 {{ APP_VERSION }}</text>
          </view>
          <text class="arrow">›</text>
        </view>
      </view>

      <button class="btn danger logout" @click="logout">退出登录 / 切换身份</button>
    </template>

    <!-- 我的资料 -->
    <BottomSheet v-model:show="sheetOpen" :title="sheetTitle">
      <view v-if="activeSheet === 'profile'">
        <view class="kv-row"><text>姓名</text><text>{{ profile?.name || '管理员' }}</text></view>
        <view class="kv-row"><text>身份</text><text>管理员</text></view>
        <view class="kv-row"><text>所属公司</text><text>{{ company?.name || '—' }}</text></view>
        <view class="kv-row"><text>公司编号</text><text class="mono">{{ company?.companyNo || '-' }}</text></view>
        <view class="muted small" style="margin-top: 16rpx">
          员工与管理员共用同一小程序；切换身份请退出登录后重新选择。
        </view>
      </view>

      <view v-else-if="activeSheet === 'company'">
        <view class="kv-row"><text>公司名称</text><text>{{ company?.name || '—' }}</text></view>
        <view class="kv-row">
          <text>公司编号（电脑登录）</text>
          <view class="row" style="gap: 12rpx">
            <text class="mono">{{ company?.companyNo || '-' }}</text>
            <text class="copy" @click="copy(company?.companyNo || '')">复制</text>
          </view>
        </view>
        <view class="kv-row"><text>公司状态</text><text>{{ statusText(company?.status || '') || '-' }}</text></view>
        <view class="form-actions">
          <button class="btn ghost" @click="renameCompany">修改公司名称</button>
        </view>
        <view class="muted small">公司编号用于电脑浏览器登录，不要发给员工；员工加入请用「邀请码（公司NO）」。</view>
      </view>

      <view v-else-if="activeSheet === 'invite'">
        <view v-if="invitation" class="invite">
          <text class="invite-code mono">{{ invitation.code }}</text>
          <view class="tag" :class="invitation.status === 'active' ? 'green' : 'tag-muted'">{{ inviteStatusText }}</view>
        </view>
        <view v-else class="empty-state">还没有公司NO，点击下方生成</view>
        <view class="form-actions">
          <button class="btn ghost" @click="copy(invitation?.code || '')">复制公司NO</button>
          <button class="btn primary" @click="createInvitation">生成新码</button>
        </view>
        <button v-if="invitation?.status === 'active'" class="btn danger" style="margin-top: 16rpx" @click="disableInvitation">
          停用当前公司NO
        </button>
        <view class="muted small" style="margin-top: 16rpx">
          员工首次进入小程序选择「我是员工」，填写姓名和这串公司NO即可加入；停用后旧码立即失效。
        </view>
      </view>

      <view v-else-if="activeSheet === 'admins'">
        <view class="section-title" style="margin-top: 0">管理员（{{ admins.length }}）</view>
        <view v-for="admin in admins" :key="admin.id" class="list-row">
          <view>
            <text>{{ admin.name }}</text>
            <text class="muted small"> {{ admin.is_founder ? '创始管理员' : '管理员' }}</text>
          </view>
          <text class="muted small">{{ statusText(admin.status) }}</text>
        </view>

        <view class="section-title">管理员邀请</view>
        <button class="btn ghost sm" @click="createAdminInvitation">创建管理员邀请口令</button>
        <view v-if="adminToken" class="token">
          <text class="mono">{{ adminToken }}</text>
          <button class="btn sm" @click="copy(adminToken)">复制</button>
        </view>
        <view v-for="inv in invitations" :key="inv.id" class="list-row">
          <view class="muted small">{{ formatDateTime(inv.createdAt) }} · 使用 {{ inv.usedCount }} 次</view>
          <button class="btn sm" @click="toggleAdminInvitation(inv.id, inv.status)">
            {{ inv.status === 'active' ? '停用' : '启用' }}
          </button>
        </view>
        <view v-if="invitations.length === 0" class="muted small">还没有管理员邀请记录</view>
      </view>

      <view v-else-if="activeSheet === 'web'">
        <view class="kv-row">
          <text>Web 管理密码</text>
          <text>{{ company?.webPasswordConfigured ? '已设置' : '未设置' }}</text>
        </view>
        <view class="kv-row">
          <text>登录地址</text>
          <text class="mono">电脑浏览器打开 Web 后台</text>
        </view>
        <button class="btn primary" :disabled="!company?.isFounder" @click="setWebPassword">
          {{ company?.webPasswordConfigured ? '重置 Web 管理密码' : '设置 Web 管理密码' }}
        </button>
        <view v-if="!company?.isFounder" class="muted small" style="margin-top: 12rpx">
          只有创始管理员可以设置 Web 管理密码。
        </view>
        <view class="muted small" style="margin-top: 12rpx">
          密码至少 8 位；设置后用「公司编号 + 密码」在电脑上登录管理后台。
        </view>
      </view>

      <view v-else-if="activeSheet === 'about'">
        <view class="kv-row"><text>版本</text><text>{{ APP_VERSION }}</text></view>
        <view class="kv-row"><text>产品</text><text>服装厂计件工资管理</text></view>
        <view class="muted small" style="margin-top: 16rpx">
          操作日志请在 Web 后台查看：小程序端不再展示日志，避免占用现场操作空间。
        </view>
      </view>
    </BottomSheet>

    <AdminNav active="company" />
  </view>
</template>

<style scoped lang="scss">
@use '../../../styles/tokens' as *;

.page {
  padding-bottom: 160rpx;
}

.profile-head {
  display: flex;
  gap: 20rpx;
  align-items: center;
  padding: 12rpx 4rpx 26rpx;
}

.avatar {
  width: 104rpx;
  height: 104rpx;
  border-radius: $radius-card;
  background: $c-primary;
  color: #ffffff;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 44rpx;
  font-weight: 700;
  flex-shrink: 0;
}

.profile-text {
  min-width: 0;
}

.name {
  font-size: 36rpx;
  font-weight: 700;
}

.mono {
  font-variant-numeric: tabular-nums;
}

.copy {
  color: $c-primary;
  font-size: $font-tag;
}

.menu-card {
  padding: 8rpx 24rpx;
}

.menu {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  padding: 26rpx 0;
  border-bottom: 1rpx solid $c-border;

  &:last-child {
    border-bottom: none;
  }
}

.menu-main {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  min-width: 0;
}

.menu-label {
  font-size: $font-body;
  font-weight: 600;
}

.arrow {
  color: $c-text-sub;
  font-size: 32rpx;
}

.logout {
  margin-top: 24rpx;
}

.invite {
  display: flex;
  gap: 12rpx;
  align-items: center;
  flex-wrap: wrap;
  margin-bottom: 8rpx;
}

.invite-code {
  font-size: 44rpx;
  font-weight: 700;
  letter-spacing: 0.06em;
}

.token {
  background: $c-bg;
  border-radius: $radius-tag;
  padding: 14rpx;
  margin-top: 12rpx;
  display: flex;
  gap: 12rpx;
  align-items: center;

  .mono {
    flex: 1;
    word-break: break-all;
    font-size: 22rpx;
  }
}
</style>

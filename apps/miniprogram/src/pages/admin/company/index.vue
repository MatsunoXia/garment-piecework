<script setup lang="ts">
import { computed, ref } from 'vue';
import { onShareAppMessage, onShow } from '@dcloudio/uni-app';

import { api } from '../../../api';
import AdminNav from '../../../components/AdminNav.vue';
import BottomSheet from '../../../components/BottomSheet.vue';
import QrCode from '../../../components/QrCode.vue';
import { ENABLE_DEV_UI, WEB_ADMIN_URL } from '../../../config';
import { clearAuth, getProfile, guard, setProfile } from '../../../utils/auth';
import { confirm, formatDateTime, prompt, statusText, toast, toastError } from '../../../utils/request';

/** 小程序版本（关于页展示；与 package.json version 保持一致） */
const APP_VERSION = '1.1.0';

type SheetKey = '' | 'profile' | 'company' | 'invite' | 'admins' | 'about';

const company = ref<Awaited<ReturnType<typeof api.company>> | null>(null);
const invitation = ref<Awaited<ReturnType<typeof api.invitations>>[number] | null>(null);
const admins = ref<Array<{ id: string; name: string; status: string; is_founder: boolean; joined_at: string }>>([]);
const invitations = ref<Array<{ id: string; status: string; expiresAt: string | null; createdAt: string; usedCount: number }>>([]);
const adminToken = ref('');
const loading = ref(false);
const loadError = ref('');
const profile = ref(getProfile());
/** 本地调试入口是否展示（正式发布前把 ENABLE_DEV_UI 关掉即可） */
const devUI = ENABLE_DEV_UI;
const webAdminUrl = WEB_ADMIN_URL;

const sheetOpen = ref(false);
const activeSheet = ref<SheetKey>('');

const sheetTitle = computed(() => {
  switch (activeSheet.value) {
    case 'profile':
      return '我的资料';
    case 'company':
      return '公司资料';
    case 'invite':
      return '邀请员工加入';
    case 'admins':
      return '管理员账号';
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

/** 员工邀请链接：打开即进入「加入公司」，口令自动带过去 */
const inviteLink = computed(() =>
  invitation.value ? `/pages/login/index?joinCode=${invitation.value.code}` : '',
);

/** 管理员邀请链接：指向加入页的管理员邀请表单 */
const adminInviteLink = computed(() =>
  adminToken.value ? `/pages/join/index?adminToken=${adminToken.value}` : '',
);

onShow(async () => {
  if (!guard('admin')) return;
  await load();
});

/**
 * 微信内转发邀请：管理员点「转发给员工」，员工收到的卡片点开就是加入页，
 * 口令已带在 path 里 —— 这是当前微信环境下真正可用的「邀请链接」形态。
 */
onShareAppMessage(() => ({
  title: `加入${company.value?.name || '我们公司'}，一起报工算工资`,
  path: `/pages/login/index?joinCode=${invitation.value?.code ?? ''}`,
}));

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

/** 修改自己的姓名：只改本人，不改他人；成功后同步本地 profile，导航处立即生效 */
async function renameSelf(): Promise<void> {
  const input = await prompt('修改我的姓名', profile.value?.name ?? '');
  if (input === null) return;
  const name = input.trim();
  if (!name) {
    toast('姓名不能为空');
    return;
  }
  if (name === profile.value?.name) return;
  try {
    const result = await api.updateMyName(name);
    if (profile.value) {
      profile.value = { ...profile.value, name: result.name };
      setProfile(profile.value);
    }
    toast(result.message, 'success');
    await load();
  } catch (error) {
    toastError(error);
  }
}

async function createInvitation(): Promise<void> {
  try {
    const result = await api.createInvitation();
    toast('新的邀请链接已生成', 'success');
    await load();
  } catch (error) {
    toastError(error);
  }
}

async function disableInvitation(): Promise<void> {
  if (!invitation.value) return;
  if (!(await confirm('停用当前邀请链接？员工将无法再用该链接加入。', '确认停用'))) return;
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

/** 本地调试：直接进入可切换身份的登录页（跳过自动恢复登录） */
async function switchDevIdentity(): Promise<void> {
  if (!(await confirm('将清掉当前登录态，进入本地调试登录页，可切换员工/管理员。', '切换身份'))) return;
  clearAuth();
  uni.reLaunch({ url: '/pages/login/index?dev=1' });
}
</script>

<template>
  <view class="page with-nav">
    <view class="profile-head">
      <view class="avatar">{{ (profile?.name || '管').slice(0, 1) }}</view>
      <view class="profile-text">
        <view class="name-row">
          <text class="name">{{ profile?.name || '管理员' }}</text>
          <text class="role-badge">管理员</text>
        </view>
        <view class="company-line">
          <text class="muted small">公司编号</text>
          <text class="mono company-no">{{ company?.companyNo || '—' }}</text>
          <view class="copy-icon" role="button" aria-label="复制公司编号" @click="copy(company?.companyNo || '')">
            <view class="copy-sheet"></view>
            <view class="copy-sheet back"></view>
          </view>
        </view>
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
            <text class="menu-label">邀请员工加入</text>
            <text class="muted small">发送邀请链接 / 二维码，员工点开即可加入</text>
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
        <view class="menu" @click="openSheet('about')">
          <view class="menu-main">
            <text class="menu-label">关于</text>
            <text class="muted small">版本 {{ APP_VERSION }}</text>
          </view>
          <text class="arrow">›</text>
        </view>
      </view>

      <button class="btn danger logout" @click="logout">退出登录 / 切换身份</button>
      <button v-if="devUI" class="btn ghost logout dev-switch" @click="switchDevIdentity">
        本地调试：切换员工 / 管理员身份
      </button>
    </template>

    <!-- 我的资料 -->
    <BottomSheet v-model:show="sheetOpen" :title="sheetTitle">
      <view v-if="activeSheet === 'profile'">
        <view class="kv-row"><text>姓名</text><text>{{ profile?.name || '管理员' }}</text></view>
        <view class="kv-row"><text>身份</text><text>管理员</text></view>
        <view class="kv-row"><text>所属公司</text><text>{{ company?.name || '—' }}</text></view>
        <view class="kv-row">
          <text>公司编号</text>
          <view class="row" style="gap: 12rpx">
            <text class="mono">{{ company?.companyNo || '-' }}</text>
            <text class="copy" @click="copy(company?.companyNo || '')">复制</text>
          </view>
        </view>
        <view class="form-actions">
          <button class="btn primary" @click="renameSelf">修改我的姓名</button>
        </view>
        <view class="muted small" style="margin-top: 16rpx">
          姓名会显示在审核、报工、结算等记录里；只改你自己的，不影响其他管理员。
        </view>
      </view>

      <view v-else-if="activeSheet === 'company'">
        <view class="kv-row"><text>公司名称</text><text>{{ company?.name || '—' }}</text></view>
        <view class="kv-row">
          <text>公司编号（电脑登录用）</text>
          <view class="row" style="gap: 12rpx">
            <text class="mono">{{ company?.companyNo || '-' }}</text>
            <text class="copy" @click="copy(company?.companyNo || '')">复制</text>
          </view>
        </view>
        <view class="kv-row"><text>公司状态</text><text>{{ statusText(company?.status || '') || '-' }}</text></view>

        <view class="section-title">Web 管理后台</view>
        <view class="kv-row">
          <text>登录地址</text>
          <view class="row" style="gap: 12rpx; max-width: 62%">
            <text class="mono link-text" @click="copy(webAdminUrl)">{{ webAdminUrl }}</text>
            <text class="copy" @click="copy(webAdminUrl)">复制</text>
          </view>
        </view>
        <view class="kv-row">
          <text>Web 管理密码</text>
          <text>{{ company?.webPasswordConfigured ? '已设置' : '未设置' }}</text>
        </view>
        <view class="form-actions">
          <button class="btn ghost" @click="renameCompany">修改公司名称</button>
          <button class="btn primary" :disabled="!company?.isFounder" @click="setWebPassword">
            {{ company?.webPasswordConfigured ? '重置 Web 密码' : '设置 Web 密码' }}
          </button>
        </view>
        <view v-if="!company?.isFounder" class="muted small" style="margin-top: 12rpx">
          只有创始管理员可以设置 Web 管理密码。
        </view>
        <view class="muted small" style="margin-top: 12rpx">
          电脑浏览器打开上面的登录地址，用「公司编号 + Web 密码」登录；密码至少 8 位。
        </view>
      </view>

      <view v-else-if="activeSheet === 'invite'">
        <view v-if="invitation" class="invite">
          <view class="invite-title">员工邀请链接</view>
          <view class="invite-link" @click="copy(inviteLink)">{{ inviteLink }}</view>
          <view class="tag" :class="invitation.status === 'active' ? 'green' : 'tag-muted'">{{ inviteStatusText }}</view>
        </view>
        <view v-else class="empty-state">还没有邀请口令，点击下方生成</view>

        <view v-if="invitation" class="qr-block">
          <QrCode :value="inviteLink" :size="320" />
          <view class="muted small qr-tip">员工用微信扫码或打开链接，姓名确认后即可加入</view>
        </view>

        <view class="form-actions">
          <button class="btn ghost" @click="copy(inviteLink)">复制邀请链接</button>
          <button class="btn primary" open-type="share">转发给员工</button>
        </view>
        <view class="muted small" style="margin-top: 12rpx">
          小程序未发布前，二维码内容是页面路径；发布后可直接发给员工或在微信里扫码进入。
        </view>
        <view class="form-actions">
          <button class="btn danger" @click="createInvitation">重新生成邀请</button>
          <button v-if="invitation?.status === 'active'" class="btn ghost" @click="disableInvitation">停用</button>
        </view>
        <view class="muted small" style="margin-top: 16rpx">
          链接里的口令等同入职凭证，停用后立即失效；员工仍需管理员分配车间后才能报工。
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
        <button class="btn ghost sm" @click="createAdminInvitation">
          {{ adminToken ? '重新生成邀请链接' : '生成管理员邀请链接' }}
        </button>

        <view v-if="adminToken" class="admin-invite">
          <view class="invite-title">邀请链接（一次性展示，请立即发送）</view>
          <view class="invite-link" @click="copy(adminInviteLink)">{{ adminInviteLink }}</view>
          <view class="qr-block">
            <QrCode :value="adminInviteLink" :size="300" />
          </view>
          <view class="form-actions">
            <button class="btn ghost" @click="copy(adminInviteLink)">复制链接</button>
            <button class="btn ghost" @click="copy(adminToken)">复制口令</button>
          </view>
          <view class="muted small">
            链接只在本次展示，关闭后无法再取；需要再发请重新生成（旧链接立即失效）。
          </view>
        </view>

        <view v-for="inv in invitations" :key="inv.id" class="list-row">
          <view class="muted small">{{ formatDateTime(inv.createdAt) }} · 使用 {{ inv.usedCount }} 次</view>
          <button class="btn sm" @click="toggleAdminInvitation(inv.id, inv.status)">
            {{ inv.status === 'active' ? '停用' : '启用' }}
          </button>
        </view>
        <view v-if="invitations.length === 0" class="muted small">还没有管理员邀请记录</view>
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
  flex: 1;
}

.name-row {
  display: flex;
  align-items: center;
  gap: 12rpx;
}

.name {
  font-size: 36rpx;
  font-weight: 700;
}

.role-badge {
  font-size: 22rpx;
  color: $c-primary;
  background: $c-primary-soft;
  border-radius: $radius-tag;
  padding: 4rpx 12rpx;
  line-height: 1.3;
}

.company-line {
  display: flex;
  align-items: center;
  gap: 10rpx;
  margin-top: 8rpx;
}

.company-no {
  font-weight: 600;
  color: $c-text;
  font-size: $font-sub;
}

/* CSS 绘制的「复制」图标：两个叠放的小方块，避免依赖不存在的字体图标 */
.copy-icon {
  width: 34rpx;
  height: 34rpx;
  position: relative;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.copy-sheet {
  position: absolute;
  width: 20rpx;
  height: 24rpx;
  border: 2rpx solid $c-primary;
  border-radius: 4rpx;
  background: $c-card;
  left: 6rpx;
  top: 8rpx;
  z-index: 1;
}

.copy-sheet.back {
  left: 13rpx;
  top: 2rpx;
  background: $c-card;
  z-index: 0;
}

.link-text {
  color: $c-primary;
  word-break: break-all;
  font-size: $font-sub;
}

.dev-switch {
  margin-top: 16rpx;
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

.invite-title {
  width: 100%;
  font-size: $font-tag;
  color: $c-text-sub;
}

.invite-link {
  width: 100%;
  font-size: $font-sub;
  color: $c-primary;
  background: $c-primary-soft;
  border-radius: $radius-tag;
  padding: 14rpx 16rpx;
  word-break: break-all;
  line-height: 1.5;
}

.qr-block {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12rpx;
  margin: 20rpx 0;
}

.qr-tip {
  text-align: center;
}

.admin-invite {
  margin-top: 16rpx;
  padding-top: 16rpx;
  border-top: 1rpx solid $c-border;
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

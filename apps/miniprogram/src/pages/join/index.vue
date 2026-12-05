<script setup lang="ts">
import { ref } from 'vue';
import { onLoad } from '@dcloudio/uni-app';

import { api } from '../../api';
import { clearAuth, getToken, goHome } from '../../utils/auth';
import { establishSession } from '../../utils/session';
import { toast, toastError } from '../../utils/request';

type Mode = 'invite' | 'rebind';

const mode = ref<Mode>('invite');
const loading = ref(false);

const invitationToken = ref('');
const invitationName = ref('');
const rebindToken = ref('');

onLoad((options) => {
  if (!getToken()) {
    // 邀请链接可能来自未登录的新微信：先回登录页完成微信身份，再回到本页
    uni.reLaunch({
      url: options?.adminToken
        ? `/pages/login/index?adminToken=${encodeURIComponent(String(options.adminToken))}`
        : '/pages/login/index',
    });
    return;
  }
  if (options?.mode === 'rebind') mode.value = 'rebind';
  // 管理员邀请链接：口令直接带过来，无需再粘贴
  if (options?.adminToken) {
    invitationToken.value = String(options.adminToken);
    mode.value = 'invite';
  }
});

async function finishLogin(): Promise<void> {
  const result = await api.refresh();
  const profile = establishSession(result);

  if (!profile) {
    toast('身份尚未生效，请重新登录');
    clearAuth();
    uni.reLaunch({ url: '/pages/login/index' });
    return;
  }

  goHome(profile.role);
}

async function acceptInvitation(): Promise<void> {
  if (!invitationToken.value.trim() || !invitationName.value.trim()) {
    toast('请填写邀请口令和姓名');
    return;
  }
  loading.value = true;
  try {
    await api.acceptAdminInvitation({
      token: invitationToken.value.trim(),
      name: invitationName.value.trim(),
    });
    toast('已加入公司，正在登录…', 'success');
    await finishLogin();
  } catch (error) {
    toastError(error);
  } finally {
    loading.value = false;
  }
}

async function rebind(): Promise<void> {
  if (!rebindToken.value.trim()) {
    toast('请输入重新绑定口令');
    return;
  }
  loading.value = true;
  try {
    const result = await api.rebindWechat(rebindToken.value.trim());
    toast(`已绑定员工 ${result.employee.name}，请重新登录`, 'success');
    clearAuth();
    setTimeout(() => {
      uni.reLaunch({ url: '/pages/login/index' });
    }, 1200);
  } catch (error) {
    toastError(error);
  } finally {
    loading.value = false;
  }
}

function back(): void {
  uni.reLaunch({ url: '/pages/login/index' });
}
</script>

<template>
  <view class="page">
    <view class="back" @click="back">← 返回身份选择</view>

    <view class="tabs">
      <view class="tab" :class="{ active: mode === 'invite' }" @click="mode = 'invite'">管理员邀请</view>
      <view class="tab" :class="{ active: mode === 'rebind' }" @click="mode = 'rebind'">员工换微信</view>
    </view>

    <view v-if="mode === 'invite'" class="card">
      <view class="card-title">通过邀请加入公司（管理员）</view>
      <view class="alert info">
        打开管理员发的邀请链接会自动带入口令，填写姓名即可加入；口令也可手动粘贴。
      </view>
      <view class="field">
        <view class="field-label">管理员邀请口令</view>
        <textarea v-model="invitationToken" class="textarea" placeholder="点邀请链接会自动填入" :adjust-position="true" cursor-spacing="20" />
      </view>
      <view class="field">
        <view class="field-label">你的姓名</view>
        <input v-model="invitationName" class="input" maxlength="50" placeholder="管理员姓名" confirm-type="done" :adjust-position="true" cursor-spacing="20" />
      </view>
      <button class="btn primary" :disabled="loading" @click="acceptInvitation">{{ loading ? '提交中…' : '加入公司' }}</button>
    </view>

    <view v-else class="card">
      <view class="card-title">员工微信重新绑定</view>
      <view class="alert warn">
        用于员工更换微信。请向管理员索取一次性口令（默认 30 分钟有效）。绑定成功后原微信将不能再以该员工身份登录。
      </view>
      <view class="field">
        <view class="field-label">重新绑定口令</view>
        <textarea v-model="rebindToken" class="textarea" placeholder="粘贴管理员生成的口令" :adjust-position="true" cursor-spacing="20" />
      </view>
      <button class="btn primary" :disabled="loading" @click="rebind">{{ loading ? '提交中…' : '绑定到当前微信' }}</button>
    </view>

    <view class="tip">
      员工加入公司走「邀请链接」：管理员在公司资料里生成链接/二维码，员工打开后填姓名即可。
    </view>
  </view>
</template>

<style scoped lang="scss">
@use '../../styles/tokens' as *;

// 复用全局 .tabs/.tab/.card/.field/.input/.textarea/.btn/.alert，仅保留页面专属样式
.back {
  color: $c-text-sub;
  font-size: $font-sub;
  margin-bottom: 22rpx;
}

.tip {
  margin-top: 36rpx;
  color: $c-text-sub;
  font-size: $font-tag;
  line-height: 1.6;
  text-align: center;
}
</style>

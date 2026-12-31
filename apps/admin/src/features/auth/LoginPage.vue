<script setup lang="ts">
import { Lock, User } from '@element-plus/icons-vue'
import type { FormInstance, FormRules } from 'element-plus'
import { reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import loginBg from '@/assets/images/air-city.png'
import { useSessionStore } from '@/core/auth/session'
import { errorMessage, isApiError } from '@/core/http/api-error'
import { resolvePostLoginRedirect } from '@/core/navigation/guard'
import { matches, required } from '@/core/ui/form-rules'
import { organizationSignupEnabled } from '@/core/release/external-services'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()

const formRef = ref<FormInstance>()
const form = reactive({ loginName: '', password: '' })
const submitting = ref(false)
const error = ref('')
const restoring = ref(false)

async function retrySession(): Promise<void> {
  if (restoring.value) return
  restoring.value = true
  try {
    if (await session.ensureAccount()) {
      const destination = resolvePostLoginRedirect(
        (fullPath) => router.resolve(fullPath),
        route.query.redirect,
        session.roles ?? [],
      )
      await router.replace(destination)
    }
  } finally {
    restoring.value = false
  }
}

const rules: FormRules = {
  loginName: [required('用户名'), matches(/^[\s\S]{1,80}$/, '用户名最多 80 个字符')],
  password: [required('密码'), matches(/^[\s\S]{1,256}$/, '密码最多 256 个字符')],
}

async function submit(): Promise<void> {
  if (!formRef.value || submitting.value) return
  form.loginName = form.loginName.trim()
  form.password = form.password.trim()
  const { loginName, password } = form
  submitting.value = true
  error.value = ''
  try {
    if (!(await formRef.value.validate().catch(() => false))) return
    const account = await session.login(loginName, password)
    const destination = resolvePostLoginRedirect(
      (fullPath) => router.resolve(fullPath),
      route.query.redirect,
      session.roles ?? account?.roles ?? [],
    )
    await router.replace(destination)
  } catch (failure) {
    if (!session.restoreError) error.value = isApiError(failure, 'COMMON_UNAUTHORIZED') ? '用户名或密码错误' : errorMessage(failure)
    form.password = ''
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="login-layout">
    <aside class="login-visual" :style="{ backgroundImage: `url(${loginBg})` }">
      <div class="login-brand">
        <img src="/ops-brand.svg" width="38" height="38" alt="" />
        <span>人人低空</span>
      </div>
      <div class="login-visual__caption">
        <h2>低空服务运营中心</h2>
        <p>统一管理设备商城、飞行作业与赛事研学</p>
      </div>
    </aside>
    <main class="login-workspace">
      <div class="login-box">
        <div class="login-brand login-brand--compact">
          <img src="/ops-brand.svg" width="34" height="34" alt="" />
          <span>人人低空</span>
        </div>
        <h1 class="login__title">登录工作台</h1>
        <p class="login__subtitle">请使用平台运营、客服或机构账号登录</p>

        <el-alert v-if="error && !session.restoreError && !restoring" class="login__error" type="error" :title="error" :closable="false" show-icon />

        <div v-if="session.restoreError || restoring" role="status">
          <el-alert title="暂时无法读取账号资料" :description="session.restoreError" type="warning" :closable="false" />
          <el-button type="primary" :loading="restoring" @click="retrySession">重新加载</el-button>
          <el-button :disabled="restoring" @click="session.logout()">换账号登录</el-button>
        </div>
        <el-form
          v-else
          ref="formRef"
          class="login-form"
          :model="form"
          :rules="rules"
          label-position="top"
          size="large"
          @submit.prevent="submit"
        >
          <el-form-item label="用户名" prop="loginName">
            <el-input
              v-model="form.loginName"
              autocomplete="username"
              @blur="form.loginName = form.loginName.trim()"
              placeholder="请输入用户名"
              :prefix-icon="User"
            />
          </el-form-item>
          <el-form-item label="密码" prop="password">
            <el-input
              v-model="form.password"
              type="password"
              autocomplete="current-password"
              @blur="form.password = form.password.trim()"
              placeholder="请输入密码"
              :prefix-icon="Lock"
              show-password
            />
          </el-form-item>
          <el-button class="login__submit" type="primary" native-type="submit" :loading="submitting">登录</el-button>
        </el-form>

        <div v-if="!session.restoreError && !restoring" class="login__links">
          <template v-if="organizationSignupEnabled">
            <span>商家或服务商还没有账号？</span>
            <router-link to="/signup" data-testid="signup-link">
              申请入驻
              <svg viewBox="0 0 16 16" aria-hidden="true" width="15" height="15" fill="none">
                <path stroke="currentColor" stroke-width="1.6" d="m6 3 5 5-5 5" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </router-link>
          </template>
          <span v-else>首次登录请联系平台运营开通机构账号。</span>
        </div>
      </div>
    </main>
  </div>
</template>

<style scoped>
.login-layout {
  --ops-primary: #175cce;
  --ops-ink: #0c2447;
  --el-color-primary: var(--ops-primary);
  display: grid;
  grid-template-columns: minmax(0, 56fr) minmax(440px, 44fr);
  min-height: 100vh;
  min-height: 100dvh;
  color: var(--ops-ink);
  background: white;
  font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", sans-serif;
}
.login-visual {
  position: relative;
  isolation: isolate;
  padding: clamp(30px, 5.3vh, 64px) 7.5%;
  background-color: #dceffe;
  background-position: 46% 43%;
  background-size: cover;
}
.login-visual::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background: linear-gradient(165deg, #f5fbffb0, #eff8ff50 26%, transparent 46%);
}
.login-brand { display: flex; align-items: center; gap: 12px; font-size: 23px; font-weight: 700; letter-spacing: .04em; }
.login-brand--compact { display:none; }
.login-visual__caption { margin-top: clamp(48px, 8.8vh, 104px); }
.login-visual__caption h2 { color: #0c3267; margin: 0; font-size: clamp(32px, 2.68vw, 56px); font-weight: 700; letter-spacing: .035em; line-height: 1.32; }
.login-visual__caption p { font-size: clamp(15px, 1.06vw, 20px); margin: 14px 0 0; color: #224b7c; line-height: 1.6; }
.login-workspace { align-self: stretch; display: flex; justify-content: center; align-items: center; padding: 48px clamp(34px, 4.8vw, 100px); }
.login-box { width: 100%; max-width: 398px; }
.login__title { font-size: 30px; font-weight: 680; letter-spacing: .02em; line-height: 1.4; margin: 0; color: var(--ops-ink); }
.login__subtitle { margin: 8px 0 35px; color: #62758e; font-size: 15px; line-height: 1.7; }
.login__error { margin: 0 0 20px; }
.login-box [role="status"] .el-alert { margin-bottom: 20px; }
.login-form :deep(.el-form-item) { margin-bottom: 24px; }
.login-form :deep(.el-form-item__label) { font-size: 15px; color: #203758; line-height: 1.5; margin: 0 0 9px; font-weight: 550; padding: 0; }
.login-form :deep(.el-input__wrapper) {
  font-size: 15px; border-radius: 8px; min-height: 48px; padding: 0 15px;
  --el-input-border-color: #cfdbea; --el-input-hover-border-color: #86a9d9;
}
.login-form :deep(.el-input__wrapper.is-focus) { box-shadow: inset 0 0 0 1px #236cda, 0 0 0 3px #2264c915; }
.login-form :deep(.el-input__prefix-inner .el-icon) { margin-right: 11px; color: #6581a2; font-size: 18px; }
.login-form :deep(.el-input__inner::placeholder) { color: #78899f; }
.login__submit {
  --el-button-bg-color: var(--ops-primary);
  --el-button-border-color: var(--ops-primary);
  --el-button-hover-bg-color: #134eb0;
  --el-button-hover-border-color: #134eb0;
  --el-button-active-bg-color: #103f8a;
  --el-button-active-border-color: #103f8a;
  --el-button-text-color: white;
  --el-button-hover-text-color: white;
  font-weight: 600; font-size: 16px; letter-spacing: .12em; border-radius: 8px; height: 49px; width: 100%; margin-top: 8px;
}
.login__links { display:flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 0 5px; margin-top: 25px; border-top: 1px solid #e5ebf4; padding-top: 20px; color: #536b87; font-size: 14px; line-height: 1.7; }
.login__links a { color: var(--ops-primary); display: inline-flex; gap: 1px; align-items: center; font-weight: 600; text-decoration: none; min-height: 32px; }
.login__links a:hover { text-decoration: underline; }
@media (min-aspect-ratio: 2/1) { .login-visual { background-position: 46% 32%; } .login-visual__caption { margin-top: 6vh; } }
@media (max-height: 680px) { .login-visual__caption { margin-top: 34px; } .login-workspace { padding-block: 30px; } .login__subtitle { margin-bottom: 22px; } }
@media (max-width: 880px) {
  .login-layout { display: flex; flex-direction: column; }
  .login-visual { flex: none; background-position: 43% 59%; height: clamp(144px, 26vh, 230px); padding: 0; }
  .login-visual::before { background: linear-gradient(180deg, #f4faff45, transparent 55%, #fff 100%); }
  .login-visual .login-brand, .login-visual__caption { display: none; }
  .login-brand--compact { display: flex; font-size: 20px; margin-bottom: 25px; }
  .login__title { font-size: 26px; }
  .login-workspace { padding: 16px 7% 30px; }
  .login__subtitle { margin-bottom: 25px; font-size:14px; }
}
@media (max-width:880px) and (max-height:670px) { .login-visual {display:none} .login-workspace { padding-top:32px; } }
</style>

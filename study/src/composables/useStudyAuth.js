// Modified for ClassHub (2026-11-27~28) - see MODIFICATIONS.md in this folder
import { ref, computed, onMounted } from 'vue'

/**
 * 自习室登录（2026-11-27 融合时重写）
 *
 * 上游（StudyWithMiku）用的是 mikumod.com 那套 OAuth 跳转，登录态存在
 * `study_auth_token` 里。融合进 ClassHub 之后，账号就是 ClassHub 的账号：
 *   · 站点同源，所以直接读 ClassHub 存在 localStorage 里的 token（'class-manager-token'）；
 *   · 名字 / id 从 /api/auth/me 取；
 *   · 没登录 → 跳回主站的登录页，登录完再回来。
 */
const TOKEN_KEY = 'class-manager-token'

const token = ref(localStorage.getItem(TOKEN_KEY) || '')
const username = ref('')
const userId = ref('')
const permissions = ref([])
const loaded = ref(false)
const sessionExpired = ref(false)
const tokenUserChanged = ref(false)
const previousTokenUserId = ref('')

/** 解析 JWT 的 payload（不验签，验签由服务端做；这里只为了拿 id 和过期时间） */
const decodePayload = (value) => {
  try {
    const part = String(value || '').split('.')[1]
    if (!part) return null
    const normalized = part.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return null
  }
}

const tokenId = () => {
  const payload = decodePayload(token.value)
  return typeof payload?.id === 'number' ? payload.id : ''
}

userId.value = tokenId() ? String(tokenId()) : ''

/** 给别处用的工具：解出 token 里的 payload / 用户 id */
export const getTokenPayload = (value) => decodePayload(value)

export const getTokenUserId = (value) => {
  const payload = decodePayload(value)
  return typeof payload?.id === 'number' ? String(payload.id) : ''
}

export function useStudyAuth() {
  const isLoggedIn = computed(() => !!token.value)

  const getAuthHeaders = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token.value}`,
  })

  const loadMe = async () => {
    if (!token.value) {
      loaded.value = true
      return null
    }
    try {
      const res = await fetch('/api/auth/me', { headers: getAuthHeaders(), cache: 'no-store' })
      if (res.status === 401) {
        sessionExpired.value = true
        return null
      }
      if (!res.ok) return null
      const result = await res.json()
      const user = result?.data?.user ?? result?.data ?? null
      if (user) {
        // 2026-11-27：自习室显示昵称；没设昵称才用真名
        username.value = (user.nickname && String(user.nickname).trim()) || user.name || ''
        userId.value = String(user.id ?? tokenId() ?? '')
      }
      return user
    } catch {
      return null
    } finally {
      loaded.value = true
    }
  }

  /** 登录 = 回主站登录页（同源，登录完 user 会自己点回来） */
  const login = () => {
    window.location.href = '/login'
  }

  const logout = async () => {
    const logoutToken = token.value
    // 先清本地身份，别让用户盯着一个“还没退掉”的页面等网络。
    token.value = ''
    username.value = ''
    userId.value = ''
    tokenUserChanged.value = false
    previousTokenUserId.value = ''
    permissions.value = []
    sessionExpired.value = false
    localStorage.removeItem(TOKEN_KEY)
    if (logoutToken) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${logoutToken}` },
        })
      } catch {
        /* 主站没有这个接口也无所谓，本地清掉就行 */
      }
    }
    window.location.href = '/login'
    return true
  }

  const markSessionExpired = () => {
    if (!token.value) return
    sessionExpired.value = true
  }

  const clearSessionExpired = () => {
    sessionExpired.value = false
  }

  const clearTokenUserChanged = () => {
    tokenUserChanged.value = false
    previousTokenUserId.value = ''
  }

  const isTokenExpired = () => {
    const payload = decodePayload(token.value)
    if (!payload || typeof payload.exp !== 'number') return true
    return payload.exp < Math.floor(Date.now() / 1000)
  }

  onMounted(() => {
    // 主站换了账号（同一个浏览器）→ 这里跟着刷新
    const onStorage = (event) => {
      if (event.key !== TOKEN_KEY) return
      const previousId = getTokenUserId(token.value) || userId.value
      const nextToken = event.newValue || ''
      const nextId = getTokenUserId(nextToken)
      token.value = nextToken
      if (previousId && nextId && previousId !== nextId) {
        tokenUserChanged.value = true
        previousTokenUserId.value = previousId
      }
      if (!token.value) {
        sessionExpired.value = true
        return
      }
      void loadMe()
    }
    window.addEventListener('storage', onStorage)

    if (token.value && isTokenExpired()) {
      sessionExpired.value = true
      return
    }
    void loadMe()
  })

  return {
    token,
    username,
    userId,
    permissions,
    loaded,
    tokenUserChanged,
    previousTokenUserId,
    sessionExpired,
    isLoggedIn,
    login,
    logout,
    loadMe,
    clearTokenUserChanged,
    markSessionExpired,
    clearSessionExpired,
    getAuthHeaders,
    isTokenExpired,
  }
}

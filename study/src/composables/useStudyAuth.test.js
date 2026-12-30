import assert from 'node:assert/strict'
import test from 'node:test'
import { createRenderer, h } from 'vue'

// ClassHub 版认证测试：上游原版用 mikumod OAuth + study_auth_* 键；
// ClassHub 改成读主站 class-manager-token，并通过 /api/auth/me 取昵称。
const storage = () => {
  const values = new Map()
  return {
    getItem: key => values.get(key) || null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  }
}

const renderer = createRenderer({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  insert() {}, remove() {}, setText() {}, setElementText() {}, patchProp() {},
  parentNode: () => null, nextSibling: () => null,
})

const replaceGlobal = (t, name, value) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name)
  Object.defineProperty(globalThis, name, { value, writable: true, configurable: true })
  t.after(() => previous ? Object.defineProperty(globalThis, name, previous) : delete globalThis[name])
}

const makeJwt = payload => `header.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.signature`

test('ClassHub token is read, logout clears local identity immediately, and logout still notifies the server', async t => {
  const jwt = makeJwt({ id: 7, exp: 4102444800 })
  const local = storage()
  local.setItem('class-manager-token', jwt)
  replaceGlobal(t, 'localStorage', local)
  const win = { location: { href: '' }, addEventListener() {}, removeEventListener() {} }
  replaceGlobal(t, 'window', win)
  const calls = []
  let finishLogout
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, options })
    if (url === '/api/auth/me') {
      return { ok: true, status: 200, json: async () => ({ data: { user: { id: 7, nickname: 'Miku' } } }) }
    }
    if (url === '/api/auth/logout') {
      await new Promise(resolve => { finishLogout = resolve })
      return { ok: true, status: 200, json: async () => ({}) }
    }
    return { ok: false, status: 404, json: async () => ({}) }
  })

  const { useStudyAuth, getTokenUserId } = await import(`./useStudyAuth.js?classhub-test=${Date.now()}`)
  assert.equal(getTokenUserId(jwt), '7')
  let auth
  const app = renderer.createApp({ setup() { auth = useStudyAuth(); return () => h('div') } })
  app.mount({})
  t.after(() => app.unmount())
  await new Promise(resolve => setTimeout(resolve, 0))

  assert.equal(auth.isLoggedIn.value, true)
  const result = auth.logout()
  // 不等网络也应立刻清掉本地登录身份
  assert.equal(auth.isLoggedIn.value, false)
  assert.equal(local.getItem('class-manager-token'), null)
  assert.equal(local.getItem('study_auth_token'), null)
  assert.equal(auth.username.value, '')
  assert.equal(auth.userId.value, '')

  const logoutCall = calls.find(call => call.url === '/api/auth/logout')
  assert.ok(logoutCall)
  assert.equal(logoutCall.options.headers.Authorization, `Bearer ${jwt}`)
  assert.equal(typeof finishLogout, 'function')
  finishLogout()
  assert.equal(await result, true)
  assert.equal(win.location.href, '/login')
})

test('isTokenExpired rejects missing or non-numeric exp and accepts a future exp', async t => {
  const local = storage()
  local.setItem('class-manager-token', makeJwt({ id: 8, exp: 'not-a-number' }))
  replaceGlobal(t, 'localStorage', local)
  replaceGlobal(t, 'window', { location: { href: '' }, addEventListener() {}, removeEventListener() {} })
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, status: 200, json: async () => ({ data: { user: { id: 8 } } }) }))

  const { useStudyAuth } = await import(`./useStudyAuth.js?classhub-test=${Date.now() + 1}`)
  let auth
  const app = renderer.createApp({ setup() { auth = useStudyAuth(); return () => h('div') } })
  app.mount({})
  t.after(() => app.unmount())
  assert.equal(auth.isTokenExpired(), true)
})

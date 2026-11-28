// Modified for ClassHub (2026-11-27~28) - see MODIFICATIONS.md in this folder
import { reactive } from 'vue'

// v2：2026-11-27 之前这里存的都是「取不到资料」的空结果（接口多包了一层导致的），
// 换一个 key 让旧缓存彻底作废，别让头像一直空着
const CACHE_STORAGE_KEY = 'study_user_profiles_cache_v2'
const CACHE_TTL_MS = 6 * 60 * 60 * 1000
// 取不到时只记 1 分钟（原来 10 分钟，改完代码要等很久才恢复）
const NEGATIVE_TTL_MS = 60 * 1000
const BATCH_FLUSH_DELAY_MS = 150
const BATCH_LIMIT = 50
// 融合后：ClassHub 的用户 id 是数字（原来是 UUID），所以这里改成只认数字
const USER_ID_PATTERN = /^\d+$/

// 融合后：全部走同源的 ClassHub 后端（/api/study/*）
const MIKUMOD_API = ''

const profiles = reactive({})
const expiresAtMap = new Map()
const pendingIds = new Set()
const inflightIds = new Set()
let flushTimer = null
let storageLoaded = false

const loadFromStorage = () => {
  if (storageLoaded) return
  storageLoaded = true
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return
    const now = Date.now()
    for (const [id, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry !== 'object') continue
      const expiresAt = Number(entry.expiresAt) || 0
      if (expiresAt <= now) continue
      profiles[id] = entry.profile || null
      expiresAtMap.set(id, expiresAt)
    }
  } catch (e) {
    console.warn('读取用户信息缓存失败', e)
  }
}

const persistToStorage = () => {
  try {
    const payload = {}
    for (const [id, expiresAt] of expiresAtMap) {
      payload[id] = { profile: profiles[id] ?? null, expiresAt }
    }
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(payload))
  } catch (e) {
    console.warn('写入用户信息缓存失败', e)
  }
}

const setProfile = (id, profile, ttlMs) => {
  profiles[id] = profile
  expiresAtMap.set(id, Date.now() + ttlMs)
}

const isFresh = (id) => {
  const expiresAt = expiresAtMap.get(id)
  return typeof expiresAt === 'number' && expiresAt > Date.now()
}

const fetchBatch = async (ids) => {
  if (!ids.length) return
  try {
    // ids 先排序让不同调用者的相同集合命中同一条 CDN 边缘缓存
    const sortedIds = [...ids].sort()
    const url = `${MIKUMOD_API}/api/study/profiles?ids=${sortedIds.map(encodeURIComponent).join(',')}`
    const res = await fetch(url, { credentials: 'omit' })
    if (!res.ok) {
      for (const id of ids) setProfile(id, null, NEGATIVE_TTL_MS)
      persistToStorage()
      return
    }
    // 2026-11-27：ClassHub 的接口统一包了一层 { success, message, data }，
    // 上游是直接返回 { profiles }。两种都兼容，别让头像又变回 favicon。
    const payload = await res.json().catch(() => ({}))
    const data = payload?.data ?? payload
    const received = (data && typeof data.profiles === 'object' && data.profiles) || {}
    for (const id of ids) {
      const profile = received[id]
      if (profile && (profile.username || profile.avatar_url)) {
        setProfile(id, { username: profile.username || null, avatar_url: profile.avatar_url || null }, CACHE_TTL_MS)
      } else {
        setProfile(id, null, NEGATIVE_TTL_MS)
      }
    }
    persistToStorage()
  } catch (e) {
    console.warn('拉取用户信息失败', e)
    for (const id of ids) setProfile(id, null, NEGATIVE_TTL_MS)
    persistToStorage()
  } finally {
    for (const id of ids) inflightIds.delete(id)
  }
}

const scheduleFlush = () => {
  if (flushTimer) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    if (!pendingIds.size) return
    const ids = Array.from(pendingIds).slice(0, BATCH_LIMIT)
    for (const id of ids) {
      pendingIds.delete(id)
      inflightIds.add(id)
    }
    fetchBatch(ids)
    if (pendingIds.size > 0) scheduleFlush()
  }, BATCH_FLUSH_DELAY_MS)
}

export function useUserProfiles() {
  loadFromStorage()

  const ensureProfiles = (userIds) => {
    if (!Array.isArray(userIds) || userIds.length === 0) return
    let added = false
    for (const id of userIds) {
      if (!id || typeof id !== 'string') continue
      if (!USER_ID_PATTERN.test(id)) continue
      if (isFresh(id)) continue
      if (inflightIds.has(id)) continue
      if (pendingIds.has(id)) continue
      pendingIds.add(id)
      added = true
    }
    if (added) scheduleFlush()
  }

  /**
   * 强制重新拉一次（忽略缓存）。
   * 用在哪：进自习室时刷新自己的资料 —— 同学刚在主站换了头像/昵称，进来就能看到。
   */
  const refreshProfiles = (userIds) => {
    if (!Array.isArray(userIds) || userIds.length === 0) return
    let added = false
    for (const id of userIds) {
      if (!id || typeof id !== 'string' || !USER_ID_PATTERN.test(id)) continue
      expiresAtMap.delete(id)
      profiles[id] = null
      if (!inflightIds.has(id)) {
        pendingIds.add(id)
        added = true
      }
    }
    if (added) scheduleFlush()
  }

  return { profiles, ensureProfiles, refreshProfiles }
}

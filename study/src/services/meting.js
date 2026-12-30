// Modified for ClassHub (2026-11-27~28, 2026-12-16~17, 2026-12-30) - see MODIFICATIONS.md in this folder
// 音乐接口（2026-11-28 定版：**按平台分流**；2026-12-17 音频统一走本站 proxy 兜底）
// 2026-12-30 同步上游后补：fetchSongById（歌单导入匹配用）、取消信号支持
//
//   · 网易云 → 公共 Meting 实例（主/备，默认 qijieya → injahow）取歌单元数据；
//              音频统一走本站 `/api/study/meting?type=proxy`，后端再按
//              qijieya → injahow → 自建 @meting/core 找音源
//   · QQ 音乐 → 我们自建的 `/api/study/meting`（公共实例对 QQ 一律返回空，自建才正常）
//
// 换地址不用改代码：构建时设 VITE_METING_API_NETEASE / VITE_METING_API_NETEASE_FALLBACK；
// 也兼容上游的 VITE_METING_API_1 / VITE_METING_API_2。VITE_METING_API 仍是自建接口地址。
import { songNameMap } from '../data/songNameMap.js'
import { fetchJsonWithTimeout } from '../utils/workerApi.js'

const REQUEST_TIMEOUT_MS = 6000
const QQ_REQUEST_TIMEOUT_MS = 15000
const env = import.meta.env || {}
const NETEASE_API_BASES = [...new Set([
  env.VITE_METING_API_NETEASE || env.VITE_METING_API_1 || 'https://api.qijieya.cn/meting/',
  env.VITE_METING_API_NETEASE_FALLBACK || env.VITE_METING_API_2 || 'https://api.injahow.cn/meting/',
].filter(Boolean))]
const SELF_METING_API = env.VITE_METING_API || '/api/study/meting'

let activeNeteaseIndex = 0

/**
 * 当前正在用的接口。
 * 不传 platform 时按网易云返回（保持和上游 `getActiveMetingApi()` 的调用兼容）；
 * 传 platform 时，QQ 以及其它需要走自建接口的平台返回自建接口。
 */
export const getActiveMetingApi = (platform = 'netease') => {
  if (platform === 'netease') {
    return NETEASE_API_BASES[activeNeteaseIndex] || NETEASE_API_BASES[0] || ''
  }
  return SELF_METING_API
}

/** 兼容旧名字 */
export const metingApiFor = getActiveMetingApi

/** 兼容旧用法（默认值 = 网易云的主接口） */
const METING_API = NETEASE_API_BASES[0]
const DEFAULT_PLAYLIST_ID = '17543418420'
const DEFAULT_BITRATE = '2000'

export { DEFAULT_PLAYLIST_ID, DEFAULT_BITRATE, METING_API }

export const BITRATE_OPTIONS = [
  { value: '2000', label: '高音质' },
  { value: '320', label: '标准音质' },
]

const buildPlaylistUrl = (apiBase, server, id, bitrate) => {
  let url = `${apiBase}?server=${encodeURIComponent(server)}&type=playlist&id=${encodeURIComponent(id)}`
  if (bitrate && bitrate !== '320') url += `&br=${encodeURIComponent(bitrate)}`
  return url
}

const buildSongUrl = (apiBase, server, id, bitrate) => {
  let url = `${apiBase}?server=${encodeURIComponent(server)}&type=song&id=${encodeURIComponent(id)}`
  if (bitrate && bitrate !== '320') url += `&br=${encodeURIComponent(bitrate)}`
  return url
}

const mapSongName = (originalName, id) => {
  const cleanName = originalName.replace(/\s*-\s*STUDY WITH MIKU ver.\s*-\s*$/, '')
  return id === DEFAULT_PLAYLIST_ID && songNameMap[cleanName] ? songNameMap[cleanName] : originalName
}

export const defuseHtml = (value) => String(value ?? '')
  .replace(/</g, '＜')
  .replace(/>/g, '＞')
  .replace(/"/g, '＂')

/**
 * 网易云的音频地址改走我们自己的代理（2026-11-28）
 *
 * 公共实例给的是「带 vkey 的直链」，20 分钟就过期；而且跨域 302 之后
 * 浏览器对 Range / 时长的处理时好时坏，同学反馈「一打开就从结尾播几秒、下一首也跳结尾」。
 * 改成 `/api/study/meting?type=proxy`：每次播放由后端实时解析一次，再 302 给浏览器直连 CDN，
 * 地址永远新鲜、支持拖动进度条，而且音频流量不占家宽上行。
 */
const toPlayableUrl = (rawUrl, platform, bitrate) => {
  if (!rawUrl || platform !== 'netease') return rawUrl
  const matched = /[?&]id=([^&]+)/.exec(rawUrl)
  if (!matched) return rawUrl
  const id = encodeURIComponent(matched[1])
  // 2026-12-17：网易云音频统一交给后端 proxy。后端会按 qijieya → injahow → 自建接口
  // 依次找音源，公共实例返回 200 空页面时也会继续换源。
  // 注意：不能因为歌单来自备用接口就让音频优先走备用——备用源对 VIP 可能只给 30 秒试听。
  return `/api/study/meting?server=netease&type=proxy&id=${id}&br=${bitrate}`
}

const normalizeSongs = (data, id, platform, bitrate) => data.map(song => {
  const originalName = song.title || song.name
  return {
    name: defuseHtml(mapSongName(originalName, id)),
    artist: defuseHtml(song.author || song.artist || ''),
    url: toPlayableUrl(song.url, platform, bitrate),
    cover: song.pic || song.cover,
    lrc: song.lrc ? defuseHtml(song.lrc) : song.lrc
  }
})

const requestPlaylist = async (apiBase, server, id, bitrate, signal) => {
  const data = await fetchJsonWithTimeout(buildPlaylistUrl(apiBase, server, id, bitrate), {
    timeoutMs: server === 'netease' ? REQUEST_TIMEOUT_MS : QQ_REQUEST_TIMEOUT_MS,
    signal,
  })
  if (!Array.isArray(data)) throw new Error('响应不是歌曲数组')
  if (data.length === 0) throw new Error('歌单为空')
  return data
}

/**
 * 取歌单。
 * 第四个参数保留上游新签名 `{ signal }`，支持 useMusic 在切换歌单时取消旧请求。
 */
export const fetchPlaylist = async (
  server = 'netease',
  id = DEFAULT_PLAYLIST_ID,
  bitrate = DEFAULT_BITRATE,
  { signal } = {},
) => {
  const apiBases = server === 'netease' ? NETEASE_API_BASES : [SELF_METING_API]
  if (apiBases.length === 0) {
    console.error('Meting API 未配置')
    return []
  }

  let lastError = null
  for (let offset = 0; offset < apiBases.length; offset++) {
    if (signal?.aborted) return []
    const index = server === 'netease' ? (activeNeteaseIndex + offset) % apiBases.length : 0
    const apiBase = apiBases[index]
    try {
      const data = await requestPlaylist(apiBase, server, id, bitrate, signal)
      if (signal?.aborted) return []
      if (server === 'netease') activeNeteaseIndex = index
      return normalizeSongs(data, id, server, bitrate)
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') return []
      lastError = error
      console.warn('Meting API 请求失败', apiBase, error)
    }
  }
  console.error('Meting API 全部不可用', lastError)
  return []
}

const requestSong = async (apiBase, server, id, bitrate, signal) => {
  const data = await fetchJsonWithTimeout(buildSongUrl(apiBase, server, id, bitrate), {
    timeoutMs: server === 'netease' ? REQUEST_TIMEOUT_MS : QQ_REQUEST_TIMEOUT_MS,
    signal,
  })
  if (!Array.isArray(data) || data.length === 0) throw new Error('歌曲为空')
  return data
}

/**
 * 按单曲 ID 取歌。上游歌单导入（Spotify / B站收藏夹匹配到网易云）会用到。
 * ClassHub 这边用它匹配到网易云后，音频仍然走本站 proxy。
 */
export const fetchSongById = async (
  server = 'netease',
  id,
  bitrate = DEFAULT_BITRATE,
  { signal } = {},
) => {
  if (!id) return null
  const apiBases = server === 'netease' ? NETEASE_API_BASES : [SELF_METING_API]
  if (apiBases.length === 0) return null

  for (let offset = 0; offset < apiBases.length; offset++) {
    if (signal?.aborted) return null
    const index = server === 'netease' ? (activeNeteaseIndex + offset) % apiBases.length : 0
    const apiBase = apiBases[index]
    try {
      const data = await requestSong(apiBase, server, id, bitrate, signal)
      if (signal?.aborted) return null
      if (server === 'netease') activeNeteaseIndex = index
      return normalizeSongs(data, '', server, bitrate)[0] || null
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') return null
      console.warn('Meting 单曲请求失败', apiBase, id, error)
    }
  }
  return null
}

export const getStoredConfig = () => {
  return {
    platform: localStorage.getItem('music_platform') || 'netease',
    id: DEFAULT_PLAYLIST_ID
  }
}

export const saveConfig = (platform, id) => {
  localStorage.setItem('music_platform', platform)
  localStorage.setItem('music_id', id)
}

// 歌单名字：走本站后端代理（原来指向上游 worker 的 /playlist-name）
export const PLAYLIST_NAME_API = '/api/study'

const getPlaylistNameUrl = (platform, id) => {
  if (!platform || !id) return ''
  return `${PLAYLIST_NAME_API}/playlist-name?platform=${encodeURIComponent(platform)}&id=${encodeURIComponent(id)}`
}

export const fetchPlaylistName = async (platform, id) => {
  const url = getPlaylistNameUrl(platform, id)
  if (!url) return ''
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(4000) })
    if (!response.ok) return ''
    const payload = await response.json()
    // ClassHub 的接口包了一层 data，上游是直接返回 { name }
    const data = payload?.data ?? payload
    return typeof data?.name === 'string' ? data.name.trim() : ''
  } catch {
    return ''
  }
}

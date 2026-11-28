// Modified for ClassHub (2026-11-27~28) - see MODIFICATIONS.md in this folder
// 音乐接口（2026-11-28 定版：**按平台分流**）
//
//   · 网易云 → 公共 Meting 实例（站长选择：那边对 VIP 曲目有处理，能听全曲）
//   · QQ 音乐 → 我们自建的 `/api/study/meting`（公共实例对 QQ 一律返回空，自建才正常）
//
// 换地址不用改代码：构建时设 VITE_METING_API_NETEASE / VITE_METING_API 即可。
const PUBLIC_METING_API = import.meta.env.VITE_METING_API_NETEASE || 'https://api.qijieya.cn/meting/'
const SELF_METING_API = import.meta.env.VITE_METING_API || '/api/study/meting'

/** 按平台挑接口地址 */
export const metingApiFor = (platform) => (platform === 'netease' ? PUBLIC_METING_API : SELF_METING_API)

/** 兼容旧用法（默认值 = 网易云走的那条） */
const METING_API = PUBLIC_METING_API
const DEFAULT_PLAYLIST_ID = '17543418420'
const DEFAULT_BITRATE = '2000'
import { songNameMap } from '../data/songNameMap.js'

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

const mapSongName = (originalName, id) => {
  const cleanName = originalName.replace(/\s*-\s*STUDY WITH MIKU ver.\s*-\s*$/, '')
  return id === DEFAULT_PLAYLIST_ID && songNameMap[cleanName] ? songNameMap[cleanName] : originalName
}

const defuseHtml = (value) => String(value ?? '')
  .replace(/</g, '＜')
  .replace(/>/g, '＞')
  .replace(/"/g, '＂')

/**
 * 网易云的音频地址改走我们自己的代理（2026-11-28）
 *
 * 公共实例给的是「带 vkey 的直链」，20 分钟就过期；而且跨域 302 之后
 * 浏览器对 Range / 时长的处理时好时坏，同学反馈「一打开就从结尾播几秒、下一首也跳结尾」。
 * 改成 `/api/study/meting?type=proxy`：每次播放由后端实时解析一次并按 Range 透传，
 * 地址永远新鲜、支持拖动进度条。代价是音频流量走家宽上行（一首 4~8MB）。
 */
const toPlayableUrl = (rawUrl, platform, bitrate) => {
  if (!rawUrl || platform !== 'netease') return rawUrl
  const matched = /[?&]id=([^&]+)/.exec(rawUrl)
  if (!matched) return rawUrl
  return `/api/study/meting?server=netease&type=proxy&id=${encodeURIComponent(matched[1])}&br=${bitrate}`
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

export const fetchPlaylist = async (server = 'netease', id = DEFAULT_PLAYLIST_ID, bitrate = DEFAULT_BITRATE) => {
  try {
    const response = await fetch(buildPlaylistUrl(metingApiFor(server), server, id, bitrate))
    if (!response.ok) return []
    const data = await response.json()
    if (!Array.isArray(data) || data.length === 0) return []
    return normalizeSongs(data, id, server, bitrate)
  } catch (error) {
    console.error(`Meting API 错误:`, error)
    return []
  }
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

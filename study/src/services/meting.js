// Modified for ClassHub (2026-11-27~28) - see MODIFICATIONS.md in this folder
// 融合后（2026-11-27）：没配 VITE_METING_API 就用上游同一套公共 Meting 接口，
// 保证「选平台 + 输歌单 ID」直接能听（VIP 曲目也靠它解）。
// 2026-11-28：改走**我们自己的后端**（backend/src/services/metingService.ts），
// 不再依赖第三方公共实例（那些对 QQ 音乐一律返回空）。
const METING_API = import.meta.env.VITE_METING_API || '/api/study/meting'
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

const normalizeSongs = (data, id) => data.map(song => {
  const originalName = song.title || song.name
  return {
    name: defuseHtml(mapSongName(originalName, id)),
    artist: defuseHtml(song.author || song.artist || ''),
    url: song.url,
    cover: song.pic || song.cover,
    lrc: song.lrc ? defuseHtml(song.lrc) : song.lrc
  }
})

export const fetchPlaylist = async (server = 'netease', id = DEFAULT_PLAYLIST_ID, bitrate = DEFAULT_BITRATE) => {
  try {
    const response = await fetch(buildPlaylistUrl(METING_API, server, id, bitrate))
    if (!response.ok) return []
    const data = await response.json()
    if (!Array.isArray(data) || data.length === 0) return []
    return normalizeSongs(data, id)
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

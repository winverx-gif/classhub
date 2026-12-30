// Modified for ClassHub (2026-12-30): 同步上游同步引擎，接口仍走同源 /api/study/*
import { ref, watch, getCurrentScope, onScopeDispose } from 'vue'
import { useStudyAuth } from './useStudyAuth.js'
import { createStudySyncClient } from './studySyncClient.js'

const syncStatus = ref('idle')
const lastSyncTime = ref(null)

export function useStudySync({ onDataMerged, onCalendarMerged } = {}) {
  const auth = useStudyAuth()
  const client = createStudySyncClient({
    auth,
    // ClassHub 的接口和页面同源；上游这里读 VITE_MIKUMOD_API_URL。
    api: '',
    onDataMerged,
    onCalendarMerged,
    syncStatus,
    lastSyncTime,
    // ClassHub 的 /api/study/calendar 目前是整份替换保存；用整份快照兼容。
    calendarPayloadMode: 'full',
  })
  const stop = watch([auth.userId, auth.isLoggedIn], () => client.selectUser(), { flush: 'sync' })
  if (getCurrentScope()) onScopeDispose(stop)
  return client
}

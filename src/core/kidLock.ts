import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { useCallback, useEffect, useState } from 'react'

export type KidLockMode = 'none' | 'pinned' | 'locked'

export interface KidLockStatus {
  locked: boolean
  mode: KidLockMode
}

interface KidLockPluginInterface {
  start(): Promise<KidLockStatus>
  stop(): Promise<KidLockStatus>
  status(): Promise<KidLockStatus>
  addListener(
    eventName: 'change',
    listenerFunc: (status: KidLockStatus) => void,
  ): Promise<PluginListenerHandle>
}

const KidLock = registerPlugin<KidLockPluginInterface>('KidLock')

const OFF: KidLockStatus = { locked: false, mode: 'none' }

/** 안드로이드 네이티브 앱에서만 앱 고정(Screen pinning)을 지원한다. 웹 브라우저에서는 false. */
export function isKidLockSupported(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
}

export async function getKidLockStatus(): Promise<KidLockStatus> {
  if (!isKidLockSupported()) return OFF
  try {
    return await KidLock.status()
  } catch {
    return OFF
  }
}

export async function startKidLock(): Promise<KidLockStatus> {
  if (!isKidLockSupported()) return OFF
  try {
    return await KidLock.start()
  } catch {
    return getKidLockStatus()
  }
}

export async function stopKidLock(): Promise<KidLockStatus> {
  if (!isKidLockSupported()) return OFF
  try {
    return await KidLock.stop()
  } catch {
    return getKidLockStatus()
  }
}

/**
 * 아이 잠금(안드로이드 앱 고정) 상태와 start/stop 제어 훅.
 * 웹 브라우저에서는 아무것도 하지 않고 supported: false를 돌려준다.
 */
export function useKidLock() {
  const supported = isKidLockSupported()
  const [status, setStatus] = useState<KidLockStatus>(OFF)

  const refresh = useCallback(async () => {
    if (!supported) return OFF
    const next = await getKidLockStatus()
    setStatus(next)
    return next
  }, [supported])

  useEffect(() => {
    if (!supported) return
    let active = true
    let handle: PluginListenerHandle | null = null

    void getKidLockStatus().then((st) => {
      if (active) setStatus(st)
    })

    void KidLock.addListener('change', (st) => {
      if (active) setStatus(st)
    }).then((h) => {
      if (active) handle = h
      else void h.remove()
    })

    const onVis = () => {
      if (!document.hidden && active) void refresh()
    }
    document.addEventListener('visibilitychange', onVis)

    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVis)
      void handle?.remove()
    }
  }, [supported, refresh])

  const start = useCallback(async () => {
    const next = await startKidLock()
    setStatus(next)
    return next
  }, [])

  const stop = useCallback(async () => {
    const next = await stopKidLock()
    setStatus(next)
    return next
  }, [])

  return {
    supported,
    locked: status.locked,
    mode: status.mode,
    start,
    stop,
    refresh,
  }
}

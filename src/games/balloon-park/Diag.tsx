import { useEffect, useRef, useState } from 'react'
import type { BalloonScene } from './scene'

/**
 * 진단용(diag/balloon-touch 브랜치 전용). 실제 폰에서 터치가 어디까지 전달되는지 화면에 표시한다.
 * 파란 원 = 손가락이 닿은 화면 위치(DOM), 빨간 십자 = PixiJS가 계산한 위치.
 */
interface Stats {
  winDown: number
  winTouch: number
  canvasDown: number
  pixiDown: number
  pops: number
  last: string
  top: string
  nearest: string
  env: string
}

export function Diag({ scene }: { scene: BalloonScene | null }) {
  const [s, setS] = useState<Stats>({ winDown: 0, winTouch: 0, canvasDown: 0, pixiDown: 0, pops: 0, last: '-', top: '-', nearest: '-', env: '-' })
  const [dot, setDot] = useState<{ x: number; y: number } | null>(null)
  const ref = useRef(s)
  ref.current = s

  useEffect(() => {
    if (!scene) return
    const bump = (k: keyof Stats, extra: Partial<Stats> = {}) => setS((p) => ({ ...p, [k]: (p[k] as number) + 1, ...extra }))
    const onWinDown = (e: PointerEvent) => {
      const el = document.elementFromPoint(e.clientX, e.clientY)
      setDot({ x: e.clientX, y: e.clientY })
      bump('winDown', {
        last: `client ${Math.round(e.clientX)},${Math.round(e.clientY)} type=${e.pointerType} prim=${e.isPrimary}`,
        top: el ? `${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').split(' ').slice(0, 3).join('.')}` : 'null',
      })
    }
    const onWinTouch = () => bump('winTouch')
    const canvas = scene.app.canvas
    const onCanvasDown = () => bump('canvasDown')
    window.addEventListener('pointerdown', onWinDown, true)
    window.addEventListener('touchstart', onWinTouch, { capture: true, passive: true })
    canvas.addEventListener('pointerdown', onCanvasDown, true)
    scene.onDiag = (kind, info) => bump(kind === 'stage' ? 'pixiDown' : 'pops', info ? { nearest: info } : {})
    const env = () => {
      const r = canvas.getBoundingClientRect()
      const ua = navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] ?? navigator.userAgent.slice(0, 40)
      return `renderer=${scene.app.renderer.name} res=${scene.app.renderer.resolution} dpr=${devicePixelRatio} | canvas ${canvas.width}x${canvas.height} css ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} | win ${innerWidth}x${innerHeight} vv=${window.visualViewport?.scale ?? '-'} | ${ua}`
    }
    setS((p) => ({ ...p, env: env() }))
    const t = window.setInterval(() => setS((p) => ({ ...p, env: env() })), 1500)
    return () => {
      window.removeEventListener('pointerdown', onWinDown, true)
      window.removeEventListener('touchstart', onWinTouch, true)
      canvas.removeEventListener('pointerdown', onCanvasDown, true)
      scene.onDiag = null
      window.clearInterval(t)
    }
  }, [scene])

  return (
    <>
      <div
        className="pointer-events-none fixed right-2 bottom-2 z-[200] max-w-[70vw] rounded-lg bg-black/75 p-2 font-mono text-[11px] leading-tight text-white"
        style={{ fontFamily: 'monospace' }}
      >
        <div>진단 v1 | 화면터치 {s.winDown} (touch {s.winTouch}) · 캔버스 {s.canvasDown} · Pixi {s.pixiDown} · 터짐 {s.pops}</div>
        <div>{s.last}</div>
        <div>맨위요소: {s.top}</div>
        <div>가까운풍선: {s.nearest}</div>
        <div className="break-all">{s.env}</div>
      </div>
      {dot && (
        <div
          className="pointer-events-none fixed z-[199] h-10 w-10 rounded-full border-4 border-blue-600"
          style={{ left: dot.x - 20, top: dot.y - 20 }}
        />
      )}
    </>
  )
}

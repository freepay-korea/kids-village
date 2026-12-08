import { Howler } from 'howler'
import { useSettings } from './settings'
import { onAudioRunning } from './sound'

/**
 * 배경음. 건물마다 짧은 오르골풍 루프를 WebAudio로 직접 연주한다 (음원 파일·라이선스 없음).
 * 5음 음계만 써서 어떤 순서로 울려도 거슬리지 않고, 음성 안내를 가리지 않게 아주 작게 튼다.
 * 부모 설정의 "배경음"으로 끌 수 있고, 화면이 가려지면 멈춘다.
 */
export type BgmTheme = 'village' | 'garage' | 'word-school' | 'farm' | 'balloon-park' | 'art-museum' | 'stickers'

interface Theme {
  bpm: number
  /** 기준음(MIDI). 5음 음계의 으뜸음 */
  root: number
  /** 8분음표 단위 가락. 숫자는 5음 음계의 몇 번째 음인지, null은 쉼표 */
  melody: (number | null)[]
  /** 마디(8칸)마다 한 번 울리는 낮은 음. 으뜸음에서 반음 단위로 얼마나 떨어졌는지 */
  bass: number[]
}

const PENTA = [0, 2, 4, 7, 9]
const _ = null

const themes: Record<BgmTheme, Theme> = {
  village: {
    bpm: 96,
    root: 72,
    melody: [0, 2, 3, 2, 4, 3, 2, _, 0, 2, 3, 5, 4, 3, 2, _, 3, 4, 5, 4, 3, 2, 0, _, 2, 3, 2, 0, 1, 0, _, _],
    bass: [0, -3, -7, -5],
  },
  garage: {
    bpm: 112,
    root: 67,
    melody: [0, 0, 2, _, 3, 3, 2, _, 0, 2, 3, 4, 3, _, 2, _, 4, 4, 3, _, 2, 2, 0, _, 0, 2, 3, 2, 0, _, _, _],
    bass: [0, 0, -7, -5],
  },
  'word-school': {
    bpm: 100,
    root: 74,
    melody: [0, _, 2, _, 3, 2, 0, _, 2, _, 3, _, 4, 3, 2, _, 3, _, 4, _, 5, 4, 3, _, 2, 3, 2, 0, 0, _, _, _],
    bass: [0, -5, -3, -5],
  },
  farm: {
    bpm: 104,
    root: 69,
    melody: [0, 2, 3, _, 3, 2, 0, _, 2, 3, 4, _, 4, 3, 2, _, 5, _, 4, 3, 2, _, 3, _, 2, 0, 1, 0, 0, _, _, _],
    bass: [0, -7, -3, -5],
  },
  'balloon-park': {
    bpm: 120,
    root: 76,
    melody: [0, 3, 5, 3, 0, 3, 5, _, 1, 3, 4, 3, 1, 3, 4, _, 2, 4, 5, 4, 2, 4, 5, _, 5, 4, 3, 2, 0, _, _, _],
    bass: [0, -5, -7, -5],
  },
  'art-museum': {
    bpm: 84,
    root: 71,
    melody: [0, _, 3, _, 2, _, 4, _, 3, _, 5, _, 4, 3, 2, _, 0, _, 2, _, 3, _, 2, _, 4, _, 3, 2, 0, _, _, _],
    bass: [0, -3, -5, -7],
  },
  stickers: {
    bpm: 108,
    root: 77,
    melody: [0, 2, 4, 5, 4, 2, 0, _, 2, 4, 5, 7, 5, 4, 2, _, 0, 2, 4, 5, 4, 2, 0, _, 3, 2, 1, 0, 0, _, _, _],
    bass: [0, -5, -3, -7],
  },
}

const LEVEL = 0.07
const LOOKAHEAD = 0.25

let current: BgmTheme | null = null
let wanted: BgmTheme | null = null
let timer: number | null = null
let step = 0
let nextTime = 0
let master: GainNode | null = null
let ducked = false
let watchedCtx: AudioContext | null = null

function watchCtx() {
  const c = Howler.ctx as AudioContext | undefined
  if (!c || c === watchedCtx) return
  watchedCtx?.removeEventListener('statechange', apply)
  watchedCtx = c
  c.addEventListener('statechange', apply)
}

function level() {
  return LEVEL * useSettings.getState().volume * (ducked ? 0.3 : 1)
}

/** 마스코트가 말하는 동안에는 배경음을 작게 줄인다 */
export function duckBgm(on: boolean) {
  ducked = on
  watchCtx()
  const c = ctx()
  if (master && c) master.gain.setTargetAtTime(level(), c.currentTime, on ? 0.05 : 0.4)
}

function ctx(): AudioContext | null {
  const c = Howler.ctx as AudioContext | undefined
  return c && c.state === 'running' ? c : null
}

function hz(midi: number) {
  return 440 * Math.pow(2, (midi - 69) / 12)
}

function note(c: AudioContext, out: GainNode, midi: number, t: number, dur: number, level: number, type: OscillatorType) {
  const osc = c.createOscillator()
  const g = c.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(hz(midi), t)
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(level, t + 0.012)
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur)
  osc.connect(g).connect(out)
  osc.start(t)
  osc.stop(t + dur + 0.05)
}

function schedule() {
  watchCtx()
  const c = ctx()
  if (!c || !current || !master) return
  const theme = themes[current]
  const stepDur = 60 / theme.bpm / 2
  if (nextTime < c.currentTime) nextTime = c.currentTime + 0.05
  while (nextTime < c.currentTime + LOOKAHEAD) {
    const i = step % theme.melody.length
    const degree = theme.melody[i]
    if (degree !== null) {
      const midi = theme.root + PENTA[degree % 5] + 12 * Math.floor(degree / 5)
      // 오르골: 맑은 기본음 + 한 옥타브 위의 옅은 배음
      note(c, master, midi, nextTime, 0.9, 0.5, 'sine')
      note(c, master, midi + 12, nextTime, 0.35, 0.12, 'triangle')
    }
    if (i % 8 === 0) {
      const b = theme.root - 24 + theme.bass[(i / 8) % theme.bass.length]
      note(c, master, b, nextTime, 1.6, 0.45, 'triangle')
    }
    step++
    nextTime += stepDur
  }
}

function stop() {
  if (timer !== null) window.clearInterval(timer)
  timer = null
  current = null
  const c = ctx()
  if (master) {
    const old = master
    if (c) {
      old.gain.cancelScheduledValues(c.currentTime)
      old.gain.setTargetAtTime(0, c.currentTime, 0.15)
      window.setTimeout(() => old.disconnect(), 900)
    } else {
      old.disconnect()
    }
  }
  master = null
}

function apply() {
  watchCtx()
  const { bgm, volume } = useSettings.getState()
  const c = ctx()
  const target = bgm && volume > 0 && !document.hidden && c ? wanted : null
  if (target === current) {
    if (master && c) master.gain.setTargetAtTime(level(), c.currentTime, 0.1)
    return
  }
  stop()
  if (!target || !c) return
  master = c.createGain()
  master.gain.setValueAtTime(0, c.currentTime)
  master.gain.setTargetAtTime(level(), c.currentTime, 0.4)
  master.connect(c.destination)
  current = target
  step = 0
  nextTime = c.currentTime + 0.3
  schedule()
  timer = window.setInterval(schedule, 100)
}

/** 틀 배경음을 정한다. null이면 끈다. 설정·화면 상태에 따라 실제 재생 여부가 정해진다. */
export function setBgm(theme: BgmTheme | null) {
  wanted = theme
  apply()
}

/** 앱이 뒤로 가거나 돌아올 때 */
export function refreshBgm() {
  apply()
}

useSettings.subscribe(apply)
document.addEventListener('visibilitychange', apply)
onAudioRunning(apply)

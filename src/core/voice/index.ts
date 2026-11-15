import { Howl } from 'howler'
import { duckBgm } from '../bgm'
import common from './ko.json'

/**
 * 마스코트 대사·단어 음성.
 *
 * 규칙: 정해진 대사는 미리 만든 음성 파일(public/assets/voice/ko/<file>.mp3)을 재생한다.
 * 안드로이드 WebView는 Web Speech API를 지원하지 않고 기기마다 목소리가 달라서 기기 TTS에 기대면 안 된다.
 * 음성 파일은 scripts/voice/generate.py 로 만든다(모든 대사에 파일이 있어야 하고 npm run check:voice 가 확인한다).
 * 개발 서버(npm run dev)에서만, 방금 추가해 아직 파일이 없는 대사를 브라우저 TTS로 "임시" 재생한다.
 * 배포 빌드에서는 임시 TTS를 쓰지 않으며, 이 코드는 이 파일 밖으로 나가면 안 된다.
 *
 * 대사는 `문장 ↔ 음성 파일` 쌍으로 ko.json에 둔다. 게임별 대사는 게임이 registerLines로 등록한다.
 * 영어를 추가할 때는 en.json과 영어 음성 파일만 늘린다.
 */
export interface VoiceLine {
  text: string
  /** public/assets/voice/<lang>/<file>.mp3 의 file 부분 */
  file?: string
}

export type VoiceLines = Record<string, VoiceLine>

const lang = 'ko'
const lines: VoiceLines = {}
const howls = new Map<string, Howl>()
const missing = new Set<string>()
let current: Howl | null = null
/** 지금 말하는 대사를 끝내는 함수. 새 대사가 시작되면 "끊김(false)"으로 끝낸다 */
let finishCurrent: ((finished: boolean) => void) | null = null
let speaking = 0

function fileUrl(file: string) {
  return `${import.meta.env.BASE_URL}assets/voice/${lang}/${file}.mp3`
}

function howlFor(file: string): Howl {
  let howl = howls.get(file)
  if (!howl) {
    howl = new Howl({ src: [fileUrl(file)], preload: true })
    howl.on('loaderror', () => {
      missing.add(file)
      if (import.meta.env.DEV) console.warn(`[voice] 음성 파일 없음: ${file}.mp3`)
    })
    howls.set(file, howl)
  }
  return howl
}

/** 대사를 등록하고, 처음 말할 때 기다리지 않도록 한가할 때 파일을 미리 불러온다 */
export function registerLines(extra: VoiceLines) {
  Object.assign(lines, extra)
  const files = Object.values(extra).flatMap((l) => (l.file ? [l.file] : []))
  const idle: (cb: () => void) => void =
    'requestIdleCallback' in window ? (cb) => window.requestIdleCallback(cb, { timeout: 3000 }) : (cb) => window.setTimeout(cb, 300)
  const next = () => {
    for (const file of files.splice(0, 6)) howlFor(file)
    if (files.length) idle(next)
  }
  idle(next)
}

registerLines(common)

export function lineText(key: string): string {
  return lines[key]?.text ?? key
}

/**
 * 대사 키를 말한다. 앞서 말하던 대사는 끊는다.
 * 끝까지 말했으면 true, 도중에 다른 대사에 끊겼거나 못 말했으면 false로 해결된다
 * (이어 말하기: `say(a).then((ok) => ok && say(b))`).
 */
export function say(key: string): Promise<boolean> {
  const line = lines[key]
  const text = line?.text ?? key
  stop()
  speaking++
  duckBgm(true)
  const done =
    line?.file && !missing.has(line.file)
      ? playFile(line.file).catch(() => speakTemporarily(text))
      : speakTemporarily(text)
  return done.finally(() => {
    speaking--
    if (speaking === 0) duckBgm(false)
  })
}

export function stop() {
  const finish = finishCurrent
  finishCurrent = null
  current?.stop()
  current = null
  finish?.(false)
  if (import.meta.env.DEV && 'speechSynthesis' in window) window.speechSynthesis.cancel()
}

function playFile(file: string) {
  return new Promise<boolean>((resolve, reject) => {
    const howl = howlFor(file)
    let settled = false
    const settle = (fn: () => void) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      howl.off('loaderror', fail)
      if (finishCurrent === finish) finishCurrent = null
      fn()
    }
    const finish = (finished: boolean) => settle(() => resolve(finished))
    const fail = () => settle(() => reject(new Error('voice file failed')))
    // 어떤 경우에도 뒤따르는 흐름이 멈추지 않게 한다
    const timer = window.setTimeout(() => finish(false), 12000)

    if (howl.state() === 'unloaded') howl.load()
    howl.once('loaderror', fail)
    current = howl
    finishCurrent = finish
    const id = howl.play()
    howl.once('end', () => finish(true), id)
    howl.once('playerror', fail, id)
  })
}

/** 개발 서버 전용 임시 대체. 배포 빌드에서는 아무 소리도 내지 않는다. */
function speakTemporarily(text: string) {
  return new Promise<boolean>((resolve) => {
    if (!import.meta.env.DEV || !('speechSynthesis' in window)) return resolve(false)
    const u = new SpeechSynthesisUtterance(text)
    u.lang = 'ko-KR'
    u.rate = 0.95
    u.pitch = 1.2
    u.onend = () => resolve(true)
    u.onerror = () => resolve(false)
    finishCurrent = resolve
    window.speechSynthesis.speak(u)
  })
}

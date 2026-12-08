#!/usr/bin/env node
// 브라우저로 앱 전체 흐름을 한 번 돌려 보는 점검 스크립트.
//   npm run build && npm run smoke
// 확인하는 것: 시작 → 마을 → 다섯 건물의 놀이·미션 → 스티커 지급 → 스티커북 → 부모 잠금·설정,
// 음성 파일 요청이 모두 성공하는지, 배경음이 설정에 따라 켜지고 꺼지는지, 콘솔 오류가 없는지.
// 크로미움 위치는 PLAYWRIGHT_CHROMIUM(없으면 /opt/pw-browsers/chromium, 그다음 playwright 기본값).
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { chromium, devices } from 'playwright-core'

const PORT = 4173
const BASE = `http://localhost:${PORT}/kids-village/`
const SHOTS = process.env.SMOKE_SHOTS // 폴더를 주면 화면을 찍어 둔다
const findChromium = () => {
  if (process.env.PLAYWRIGHT_CHROMIUM) return process.env.PLAYWRIGHT_CHROMIUM
  if (existsSync('/opt/pw-browsers/chromium')) return '/opt/pw-browsers/chromium'
  try {
    if (existsSync(chromium.executablePath())) return undefined
  } catch {
    /* ignore */
  }
  if (existsSync('/usr/bin/google-chrome')) return '/usr/bin/google-chrome'
  return undefined
}
const exe = findChromium()

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' })
await new Promise((r) => setTimeout(r, 2500))

const results = []
const ok = (name, pass, detail = '') => {
  results.push({ name, pass })
  console.log(`${pass ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}

/** AudioContext / OscillatorNode 후킹: 배경음 오실레이터 수, pop(square) 횟수, Howler.ctx 참조 기록 */
async function installAudioHooks(context) {
  await context.addInitScript(() => {
    window.__osc = 0
    window.__popOsc = 0
    window.__audioCtxs = []
    const origCreate = AudioContext.prototype.createOscillator
    AudioContext.prototype.createOscillator = function () {
      window.__osc++
      if (!window.__audioCtxs.includes(this)) window.__audioCtxs.push(this)
      return origCreate.call(this)
    }
    const desc = Object.getOwnPropertyDescriptor(OscillatorNode.prototype, 'type')
    if (desc?.set && desc?.get) {
      Object.defineProperty(OscillatorNode.prototype, 'type', {
        configurable: true,
        get() {
          return desc.get.call(this)
        },
        set(v) {
          if (v === 'square') window.__popOsc++
          return desc.set.call(this, v)
        },
      })
    }
  })
}

/**
 * 스크린샷 픽셀에서 풍선 덩어리를 찾아 가장 큰 덩어리의 뷰포트 좌표를 돌려준다.
 * - targetAdj가 없으면 채도가 높고 하늘색(185~215°)이 아닌 모든 풍선 픽셀
 * - targetAdj가 있으면 해당 색의 hue 범위에 해당하는 픽셀만 고른다
 */
async function findBalloonBlob(page, targetAdj = null) {
  const buf = await page.screenshot()
  const b64 = buf.toString('base64')
  return page.evaluate(
    async ({ b64, targetAdj }) => {
      const img = new Image()
      await new Promise((resolve, reject) => {
        img.onload = resolve
        img.onerror = reject
        img.src = `data:image/png;base64,${b64}`
      })
      const w = img.width
      const h = img.height
      const vw = window.innerWidth
      const vh = window.innerHeight
      const scaleX = w / vw
      const scaleY = h / vh

      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const c = canvas.getContext('2d')
      c.drawImage(img, 0, 0)
      const data = c.getImageData(0, 0, w, h).data

      const step = Math.max(3, Math.round(4 * scaleX))
      const gw = Math.ceil(w / step)
      const gh = Math.ceil(h / step)
      const grid = new Uint8Array(gw * gh)

      // 상단 HUD(y < 96 CSS px)와 왼쪽 위 홈 버튼 영역 제외
      const minY = Math.round(96 * scaleY)
      const maxY = Math.round((vh - 12) * scaleY)
      const minX = Math.round(16 * scaleX)
      const maxX = Math.round((vw - 16) * scaleX)

      const matchHue = (hue) => {
        if (!targetAdj) return hue < 185 || hue > 215
        switch (targetAdj) {
          case '빨간':
            return hue >= 345 || hue <= 14
          case '주황':
            return hue >= 15 && hue <= 40
          case '노란':
            return hue >= 41 && hue <= 72
          case '초록':
            return hue >= 100 && hue <= 168
          case '파란':
            return hue >= 214 && hue <= 248
          case '보라':
            return hue >= 252 && hue <= 300
          case '분홍':
            return hue >= 305 && hue <= 344
          default:
            return hue < 185 || hue > 215
        }
      }

      for (let gy = 0; gy < gh; gy++) {
        const y = gy * step
        if (y < minY || y > maxY) continue
        for (let gx = 0; gx < gw; gx++) {
          const x = gx * step
          if (x < minX || x > maxX) continue
          const idx = (y * w + x) * 4
          const r = data[idx] / 255
          const g = data[idx + 1] / 255
          const b = data[idx + 2] / 255
          const max = Math.max(r, g, b)
          const min = Math.min(r, g, b)
          const d = max - min
          const l = (max + min) / 2
          if (d < 0.15 || l < 0.2 || l > 0.8) continue
          const s = d / (1 - Math.abs(2 * l - 1))
          if (s < 0.45) continue
          let hue = 0
          if (max === r) hue = ((g - b) / d + (g < b ? 6 : 0)) * 60
          else if (max === g) hue = ((b - r) / d + 2) * 60
          else hue = ((r - g) / d + 4) * 60
          if (matchHue(hue)) grid[gy * gw + gx] = 1
        }
      }

      const visited = new Uint8Array(gw * gh)
      let best = null
      const q = new Int32Array(gw * gh)
      for (let i = 0; i < grid.length; i++) {
        if (!grid[i] || visited[i]) continue
        let head = 0
        let tail = 0
        q[tail++] = i
        visited[i] = 1
        let sumX = 0
        let sumY = 0
        let count = 0
        while (head < tail) {
          const cur = q[head++]
          const gx = cur % gw
          const gy = (cur - gx) / gw
          sumX += gx * step
          sumY += gy * step
          count++
          if (gx > 0 && grid[cur - 1] && !visited[cur - 1]) {
            visited[cur - 1] = 1
            q[tail++] = cur - 1
          }
          if (gx + 1 < gw && grid[cur + 1] && !visited[cur + 1]) {
            visited[cur + 1] = 1
            q[tail++] = cur + 1
          }
          if (gy > 0 && grid[cur - gw] && !visited[cur - gw]) {
            visited[cur - gw] = 1
            q[tail++] = cur - gw
          }
          if (gy + 1 < gh && grid[cur + gw] && !visited[cur + gw]) {
            visited[cur + gw] = 1
            q[tail++] = cur + gw
          }
        }
        // 작은 파편·반짝임 노이즈 제외 (풍선 몸통만 선택)
        if (count >= 25 && (!best || count > best.count)) {
          best = { count, x: sumX / count / scaleX, y: sumY / count / scaleY }
        }
      }
      return best
    },
    { b64, targetAdj },
  )
}

let browser
try {
  browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] })
  const context = await browser.newContext({ viewport: { width: 960, height: 440 }, hasTouch: true, serviceWorkers: 'block' })
  await installAudioHooks(context)
  const page = await context.newPage()
  const errors = []
  const voice = { ok: new Set(), bad: new Set() }
  const failed = []
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('response', (r) => {
    const url = r.url()
    if (url.includes('/assets/voice/')) (r.status() < 400 ? voice.ok : voice.bad).add(url.split('/assets/voice/')[1])
    else if (r.status() >= 400) failed.push(`${r.status()} ${url}`)
  })
  let shotNo = 0
  const shot = async (name) => {
    if (!SHOTS) return
    mkdirSync(SHOTS, { recursive: true })
    await page.screenshot({ path: `${SHOTS}/${String(++shotNo).padStart(2, '0')}-${name}.png` })
  }
  const tap = async (label) => {
    const loc = page.getByLabel(label, { exact: true })
    await loc.scrollIntoViewIfNeeded()
    await loc.click({ force: true })
  }
  /** 모드·분류 버튼처럼 누른 뒤 새 카드들이 튀어나오는 것은 등장 애니메이션이 끝날 때까지 기다린다 */
  const pick = async (label) => {
    await tap(label)
    await page.waitForTimeout(900)
  }
  const home = async () => {
    await tap('마을로 돌아가기')
    await page.waitForURL(/#\/$/)
    await page.waitForSelector('[aria-label="스티커북"]')
    await page.waitForTimeout(500)
  }
  const enter = async (name, id) => {
    await tap(name)
    await page.waitForURL(new RegExp(`#/${id}$`))
    await page.waitForSelector('[aria-label="미션 모드"]')
    await page.waitForTimeout(700)
  }
  const stickers = () => page.evaluate(() => JSON.parse(localStorage.getItem('kv-stickers') ?? '{"state":{"earned":{}}}').state.earned)
  const waitSticker = async (id) => {
    await page.waitForSelector('text=스티커!', { timeout: 15000 })
    await shot(`${id}-sticker`)
    await page.waitForURL(/#\/$/, { timeout: 8000 })
    const got = (await stickers())[id] ?? []
    ok(`${id}: 미션 완료 → 스티커 지급`, got.length === 1, got.join(','))
    await page.waitForTimeout(600)
  }
  /** 찾기 미션 5문제를 끝까지 푼다 (보기를 차례로 눌러 진행 표시가 바뀌면 정답) */
  const findMission = async () => {
    const progress = () => page.locator('[aria-label$="/ 5"]').getAttribute('aria-label')
    for (let round = 0; round < 5; round++) {
      const before = await progress()
      const cards = page.locator('button.card-pop')
      const n = await cards.count()
      for (let i = 0; i < n; i++) {
        await cards.nth(i).click({ force: true })
        await page.waitForTimeout(250)
        if ((await progress()) !== before) break
      }
      if (round < 4) await page.waitForTimeout(1700)
    }
  }

  // ── 시작 화면 → 마을
  await page.goto(BASE)
  await page.waitForSelector('[aria-label="탭해서 시작"]')
  await page.waitForTimeout(800)
  await shot('start')
  await tap('탭해서 시작')
  await page.waitForSelector('[aria-label="동물 농장"]')
  await page.waitForTimeout(1500)
  await shot('village')
  ok('시작 → 마을 지도', (await page.locator('[aria-label="동물 농장"]').count()) === 1)

  // ── 배경음: 가만히 있어도 음이 계속 만들어져야 한다
  const idle = async () => {
    const a = await page.evaluate(() => window.__osc)
    await page.waitForTimeout(2000)
    return (await page.evaluate(() => window.__osc)) - a
  }
  const withBgm = await idle()
  ok('배경음 재생 (마을)', withBgm >= 4, `2초 동안 음 ${withBgm}개`)

  // ── [D-3] 소리가 30초 뒤에도 살아 있는지 (Howler autoSuspend 회귀 방지)
  await page.waitForTimeout(35000)
  const stateAfter35 = await page.evaluate(() => window.__audioCtxs[0]?.state ?? 'none')
  const oscAfter35 = await idle()
  ok('35초 뒤에도 소리 살아 있음', stateAfter35 === 'running' && oscAfter35 >= 4, `state=${stateAfter35}, 2초 음 ${oscAfter35}개`)

  // ── [D-4] 앱 복귀 흉내: suspend → visibilitychange → 1회 탭 후 running 복구
  const beforeTapState = await page.evaluate(async () => {
    const c = window.__audioCtxs[0]
    if (!c) return 'no-ctx'
    await c.suspend()
    document.dispatchEvent(new Event('visibilitychange'))
    return c.state
  })
  await page.waitForTimeout(150)
  await page.touchscreen.tap(480, 30)
  await page.waitForTimeout(350)
  const afterTapState = await page.evaluate(() => window.__audioCtxs[0]?.state ?? 'none')
  const oscAfterResume = await idle()
  ok('앱 복귀 후 오디오 재개', afterTapState === 'running' && oscAfterResume >= 4, `suspend→${beforeTapState}→${afterTapState}, 2초 음 ${oscAfterResume}개`)

  // ── 동물 농장
  await enter('동물 농장', 'farm')
  await shot('farm-select')
  await pick('놀이 모드')
  await tap('돼지')
  await page.waitForTimeout(600)
  await shot('farm-play')
  await home()
  await enter('동물 농장', 'farm')
  await pick('미션 모드')
  await page.waitForSelector('[aria-label="다시 듣기"]')
  await page.waitForTimeout(900)
  await shot('farm-mission')
  await findMission()
  await waitSticker('farm')

  // ── 콕콕 단어 학교
  await enter('콕콕 단어 학교', 'word-school')
  await pick('놀이 모드')
  await pick('먹을 것')
  await tap('사과')
  await page.waitForTimeout(500)
  await shot('word-play')
  await home()
  await enter('콕콕 단어 학교', 'word-school')
  await pick('미션 모드')
  await page.waitForSelector('[aria-label="다시 듣기"]')
  await findMission()
  await waitSticker('word-school')

  // ── 부릉부릉 차고: 소리 도감 + 세차장
  await enter('부릉부릉 차고', 'garage')
  await pick('놀이 모드')
  await tap('소방차')
  await home()
  await enter('부릉부릉 차고', 'garage')
  await pick('미션 모드')
  await page.waitForSelector('canvas')
  await page.waitForTimeout(1000)
  await shot('wash')
  const hud = () => page.$$eval('[aria-label="거품 문지르기"],[aria-label="물 뿌리기"],[aria-label="반짝"]', (els) => els.map((e) => e.style.opacity).join(','))
  const stroke = async (y) => {
    await page.mouse.move(200, y)
    await page.mouse.down()
    for (let x = 200; x <= 760; x += 30) await page.mouse.move(x, y)
    await page.mouse.up()
  }
  const until = async (want) => {
    for (let i = 0; i < 60; i++) {
      await stroke(130 + (i % 6) * 40)
      if ((await hud()) === want) return true
    }
    return false
  }
  ok('세차장: 거품 → 헹굼 단계', await until('1,1,0.3'))
  await page.waitForTimeout(2000)
  ok('세차장: 헹굼 → 반짝 단계', await until('1,1,1'))
  await waitSticker('garage')

  // ── 풍선 공원: [D-1] 놀이 모드 손가락 탭 실제 터짐 (8번 중 6번 이상)
  await enter('풍선 공원', 'balloon-park')
  await pick('놀이 모드')
  await page.waitForSelector('canvas')
  await page.waitForTimeout(1500)
  await shot('balloons')
  let poppedCount = 0
  for (let attempt = 0; attempt < 8; attempt++) {
    let blob = null
    for (let wait = 0; wait < 10; wait++) {
      blob = await findBalloonBlob(page)
      if (blob) break
      await page.waitForTimeout(250)
    }
    if (!blob) continue
    const beforePop = await page.evaluate(() => window.__popOsc)
    await page.touchscreen.tap(blob.x, blob.y)
    await page.waitForTimeout(260)
    const afterPop = await page.evaluate(() => window.__popOsc)
    if (afterPop > beforePop) poppedCount++
  }
  ok('풍선 놀이: 손가락 탭으로 실제 터짐', poppedCount >= 6, `${poppedCount}/8 터짐`)

  // ── [D-7] 카메라 여백 흉내: --safe-l: 39px일 때 캔버스 left=0, 집 버튼 left>=39
  await page.evaluate(() => document.documentElement.style.setProperty('--safe-l', '39px'))
  await page.waitForTimeout(150)
  await shot('balloons-safe-area')
  const safeRects = await page.evaluate(() => {
    const canvasLeft = document.querySelector('canvas')?.getBoundingClientRect().left ?? -1
    const homeLeft = document.querySelector('[aria-label="마을로 돌아가기"]')?.getBoundingClientRect().left ?? -1
    return { canvasLeft, homeLeft }
  })
  await page.evaluate(() => document.documentElement.style.removeProperty('--safe-l'))
  ok(
    '카메라 여백(--safe-l: 39px): 캔버스 0, 집 버튼 39px 이상',
    Math.abs(safeRects.canvasLeft) < 1 && safeRects.homeLeft >= 39,
    `canvas.left=${safeRects.canvasLeft.toFixed(1)}, home.left=${safeRects.homeLeft.toFixed(1)}`,
  )
  await home()

  // ── [D-5] 빠르게 드나들기: 풍선 놀이 들어가자마자 집 버튼 3회 반복 후 canvas 1개 + 오류 없음
  const errorsBeforeChurn = errors.length
  for (let i = 0; i < 3; i++) {
    await enter('풍선 공원', 'balloon-park')
    await tap('놀이 모드')
    await page.waitForTimeout(80)
    await home()
  }
  await enter('풍선 공원', 'balloon-park')
  await pick('놀이 모드')
  await page.waitForSelector('canvas')
  await page.waitForTimeout(600)
  const canvasCount = await page.locator('canvas').count()
  ok(
    '풍선 공원: 빠르게 3회 드나들기 후 canvas 1개',
    canvasCount === 1 && errors.length === errorsBeforeChurn,
    `canvas=${canvasCount}, 신규오류=${errors.length - errorsBeforeChurn}`,
  )
  await home()

  // ── [D-2] 풍선 공원: 미션 모드 3단계 끝까지 완료 → 스티커 지급 (90초 제한)
  await enter('풍선 공원', 'balloon-park')
  await pick('미션 모드')
  await page.waitForSelector('[aria-label^="미션 "]')
  const firstPrompt = (await page.locator('[aria-label$="개"]').first().getAttribute('aria-label')) ?? ''
  ok('풍선 공원: 미션 지시 표시', /풍선 \d개/.test(firstPrompt), firstPrompt)

  const missionDeadline = Date.now() + 90_000
  let missionFinished = false
  while (Date.now() < missionDeadline) {
    if ((await page.locator('text=스티커!').count()) > 0 || /#\/$/.test(page.url())) {
      missionFinished = true
      break
    }
    const promptLoc = page.locator('[aria-label$="개"]').first()
    if ((await promptLoc.count()) === 0) {
      await page.waitForTimeout(300)
      continue
    }
    const label = (await promptLoc.getAttribute('aria-label')) ?? ''
    const match = label.match(/^(\S+)\s+풍선\s+\d+개$/)
    if (!match) {
      await page.waitForTimeout(250)
      continue
    }
    const targetAdj = match[1]
    const blob = await findBalloonBlob(page, targetAdj)
    if (blob) {
      await page.touchscreen.tap(blob.x, blob.y)
      await page.waitForTimeout(260)
    } else {
      await page.waitForTimeout(320)
    }
  }
  if (missionFinished) {
    await waitSticker('balloon-park')
  } else {
    ok('balloon-park: 미션 완료 → 스티커 지급', false, '90초 제한 초과')
    await home()
  }

  // ── 미술관
  await enter('미술관', 'art-museum')
  await pick('놀이 모드')
  await page.waitForSelector('svg[role=img]')
  await tap('색 #22c55e')
  await page.locator('[aria-label="head 칸"]').dispatchEvent('pointerdown')
  await tap('도장 ⭐')
  const box = await page.locator('svg[role=img]').boundingBox()
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.8)
  await page.waitForTimeout(300)
  await shot('museum')
  ok('미술관: 칠하기·도장', (await page.locator('[aria-label="head 칸"]').getAttribute('fill')) === '#22c55e' && (await page.locator('svg[role=img] image').count()) === 1)
  await tap('그림 저장')
  await page.waitForTimeout(500)
  await home()
  await enter('미술관', 'art-museum')
  await pick('갤러리')
  await page.waitForSelector('[aria-label^="저장한 "]')
  ok('미술관: 갤러리에 저장됨', (await page.locator('[aria-label^="저장한 "]').count()) >= 1)
  await home()
  await enter('미술관', 'art-museum')
  await pick('미션 모드')
  await page.waitForSelector('svg[role=img]')
  const regions = page.locator('svg[role=img] path[aria-label$=" 칸"]')
  const colors = ['#ef4444', '#facc15', '#38bdf8', '#a855f7']
  for (let i = 0, n = await regions.count(); i < n; i++) {
    await tap(`색 ${colors[i % colors.length]}`)
    await regions.nth(i).dispatchEvent('pointerdown')
    await page.waitForTimeout(80)
  }
  await waitSticker('art-museum')

  // ── 스티커북, 빈 공터
  await tap('스티커북')
  await page.waitForURL(/#\/stickers$/)
  await page.waitForTimeout(1300)
  await shot('stickerbook')
  ok('스티커북: 받은 스티커 5장 표시', (await page.locator('button:not([aria-label="아직 없는 스티커"]):not([aria-label="마을로 돌아가기"])').count()) === 5)
  await home()
  await tap('곧 열려요')
  await page.waitForSelector('text=곧 열려요!')

  // ── 부모 잠금 → 설정 → 배경음 끄기
  const words = { 영: 0, 하나: 1, 둘: 2, 셋: 3, 넷: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9 }
  await tap('부모 설정')
  const prompt = await page.locator('[role=dialog] .text-3xl').first().textContent()
  const m = prompt.match(/^(\S+) 더하기 (\S+)은\?$/)
  await page.locator('[role=dialog] button').filter({ hasText: new RegExp(`^${words[m[1]] + words[m[2]]}$`) }).click()
  await page.waitForURL(/#\/settings$/)
  await page.waitForTimeout(800)
  await shot('settings')
  ok('부모 잠금: 덧셈 문제 통과 → 설정', true, prompt)
  ok('웹 부모 설정: 아이 잠금 항목 숨김', (await page.locator('text=아이 잠금').count()) === 0)
  await tap('배경음')
  await page.waitForTimeout(300)
  await home()
  const withoutBgm = await idle()
  ok('배경음 끄면 멈춤', withoutBgm <= 1, `2초 동안 음 ${withoutBgm}개`)

  // ── 세로 화면 안내
  await page.setViewportSize({ width: 420, height: 900 })
  await page.waitForSelector('[aria-label="폰을 돌려주세요"]')
  await shot('portrait')
  await page.setViewportSize({ width: 960, height: 440 })
  await page.waitForSelector('[aria-label="폰을 돌려주세요"]', { state: 'detached' })
  ok('세로 화면 안내', true)

  // ── [D-6] Pixel 7 가로(839×412) 컨텍스트 점검 (스크롤 진입 + 터치 풍선 터뜨리기)
  const pixelCtx = await browser.newContext({
    ...devices['Pixel 7'],
    viewport: { width: 839, height: 412 },
    serviceWorkers: 'block',
  })
  await installAudioHooks(pixelCtx)
  const pPage = await pixelCtx.newPage()
  pPage.on('pageerror', (e) => errors.push(`pixel7: ${String(e)}`))
  pPage.on('console', (m) => m.type() === 'error' && errors.push(`pixel7: ${m.text()}`))
  await pPage.goto(BASE)
  await pPage.waitForSelector('[aria-label="탭해서 시작"]')
  await pPage.waitForTimeout(600)
  await pPage.getByLabel('탭해서 시작', { exact: true }).click({ force: true })
  await pPage.waitForSelector('[aria-label="풍선 공원"]')
  await pPage.waitForTimeout(900)
  const parkBtn = pPage.getByLabel('풍선 공원', { exact: true })
  await parkBtn.scrollIntoViewIfNeeded()
  await parkBtn.click({ force: true })
  await pPage.waitForURL(/#\/balloon-park$/)
  await pPage.waitForSelector('[aria-label="놀이 모드"]')
  await pPage.waitForTimeout(700)
  await pPage.getByLabel('놀이 모드', { exact: true }).click({ force: true })
  await pPage.waitForSelector('canvas')
  await pPage.waitForTimeout(1500)
  let pixelPopped = 0
  for (let attempt = 0; attempt < 8; attempt++) {
    let blob = null
    for (let wait = 0; wait < 10; wait++) {
      blob = await findBalloonBlob(pPage)
      if (blob) break
      await pPage.waitForTimeout(250)
    }
    if (!blob) continue
    const beforePop = await pPage.evaluate(() => window.__popOsc)
    await pPage.touchscreen.tap(blob.x, blob.y)
    await pPage.waitForTimeout(260)
    const afterPop = await pPage.evaluate(() => window.__popOsc)
    if (afterPop > beforePop) pixelPopped++
  }
  ok('Pixel 7 가로(839×412): 풍선 손가락 탭 터짐', pixelPopped >= 6, `${pixelPopped}/8 터짐`)
  await pixelCtx.close()

  // 브라우저가 실제로 디코딩할 수 있는지 (요청 성공만으로는 재생이 보장되지 않는다)
  const decoded = await page.evaluate(async () => {
    const out = []
    for (const f of ['welcome', 'farm/cow-sound', 'word/apple', 'balloon/mission-red-3']) {
      const buf = await (await fetch(`assets/voice/ko/${f}.mp3`)).arrayBuffer()
      const audio = await new AudioContext().decodeAudioData(buf)
      out.push(Number(audio.duration.toFixed(2)))
    }
    return out
  })
  ok('음성 파일 디코딩', decoded.every((d) => d > 0.3 && d < 6), `길이(초) ${decoded.join(', ')}`)
  ok('음성 파일 요청 모두 성공', voice.bad.size === 0 && voice.ok.size > 10, `성공 ${voice.ok.size}개, 실패 ${voice.bad.size}개 ${[...voice.bad].join(' ')}`)
  ok('실패한 요청 없음', failed.length === 0, failed.join(' | '))
  ok('콘솔 오류 없음', errors.length === 0, errors.slice(0, 5).join(' | '))
} catch (e) {
  ok('점검 도중 중단', false, String(e).split('\n').slice(0, 4).join(' '))
} finally {
  await browser?.close()
  server.kill()
}
const bad = results.filter((r) => !r.pass)
console.log(`\n${results.length - bad.length}/${results.length} 통과`)
process.exit(bad.length ? 1 : 0)

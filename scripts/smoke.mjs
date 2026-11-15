#!/usr/bin/env node
// 브라우저로 앱 전체 흐름을 한 번 돌려 보는 점검 스크립트.
//   npm run build && npm run smoke
// 확인하는 것: 시작 → 마을 → 다섯 건물의 놀이·미션 → 스티커 지급 → 스티커북 → 부모 잠금·설정,
// 음성 파일 요청이 모두 성공하는지, 배경음이 설정에 따라 켜지고 꺼지는지, 콘솔 오류가 없는지.
// 크로미움 위치는 PLAYWRIGHT_CHROMIUM(없으면 /opt/pw-browsers/chromium, 그다음 playwright 기본값).
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'

const PORT = 4173
const BASE = `http://localhost:${PORT}/kids-village/`
const SHOTS = process.env.SMOKE_SHOTS // 폴더를 주면 화면을 찍어 둔다
const exe = process.env.PLAYWRIGHT_CHROMIUM ?? (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined)

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' })
await new Promise((r) => setTimeout(r, 2500))

const results = []
const ok = (name, pass, detail = '') => {
  results.push({ name, pass })
  console.log(`${pass ? '✅' : '❌'} ${name}${detail ? ` — ${detail}` : ''}`)
}
let browser
try {
  browser = await chromium.launch({ executablePath: exe, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] })
  const context = await browser.newContext({ viewport: { width: 960, height: 440 }, hasTouch: true, serviceWorkers: 'block' })
  // 배경음 확인용: 오실레이터가 몇 개 만들어졌는지 센다
  await context.addInitScript(() => {
    window.__osc = 0
    const orig = AudioContext.prototype.createOscillator
    AudioContext.prototype.createOscillator = function () {
      window.__osc++
      return orig.call(this)
    }
  })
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
  const tap = (label) => page.getByLabel(label, { exact: true }).click({ force: true })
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

  // ── 풍선 공원 (캔버스라 렌더와 HUD만 확인)
  await enter('풍선 공원', 'balloon-park')
  await pick('놀이 모드')
  await page.waitForSelector('canvas')
  await page.waitForTimeout(2500)
  await shot('balloons')
  for (let i = 0; i < 12; i++) await page.mouse.click(120 + i * 60, 150 + (i % 3) * 80)
  await home()
  await enter('풍선 공원', 'balloon-park')
  await pick('미션 모드')
  await page.waitForSelector('[aria-label^="미션 "]')
  ok('풍선 공원: 미션 지시 표시', /풍선 \d개/.test((await page.locator('[aria-label$="개"]').first().getAttribute('aria-label')) ?? ''))
  await home()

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
  ok('스티커북: 받은 스티커 4장 표시', (await page.locator('button:not([aria-label="아직 없는 스티커"]):not([aria-label="마을로 돌아가기"])').count()) === 4)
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

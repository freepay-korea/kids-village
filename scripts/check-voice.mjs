#!/usr/bin/env node
// 모든 대사(ko.json)에 음성 파일이 있는지 확인한다. 하나라도 없으면 실패.
// 출시 빌드에는 임시 TTS가 없으므로, 파일이 없는 대사는 소리가 나지 않는다.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const voiceDir = join(root, 'public/assets/voice/ko')
const sources = [
  join(root, 'src/core/voice/ko.json'),
  ...readdirSync(join(root, 'src/games'))
    .map((d) => join(root, 'src/games', d, 'ko.json'))
    .filter(existsSync),
]

const used = new Set()
const missing = []
let count = 0
for (const src of sources) {
  for (const [key, line] of Object.entries(JSON.parse(readFileSync(src, 'utf8')))) {
    count++
    if (!line.file) {
      missing.push(`${key} (file 항목 없음) — ${relative(root, src)}`)
      continue
    }
    used.add(`${line.file}.mp3`)
    const path = join(voiceDir, `${line.file}.mp3`)
    if (!existsSync(path) || statSync(path).size < 1000) missing.push(`${key} → ${line.file}.mp3 — "${line.text}"`)
  }
}

const walk = (dir, base = '') =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
        e.isDirectory() ? walk(join(dir, e.name), `${base}${e.name}/`) : e.name.endsWith('.mp3') ? [`${base}${e.name}`] : [],
      )
    : []
const unused = walk(voiceDir).filter((f) => !used.has(f))

console.log(`대사 ${count}개, 음성 파일 ${used.size - missing.length}개 확인`)
if (unused.length) console.log(`쓰이지 않는 음성 파일 ${unused.length}개:\n  ${unused.join('\n  ')}`)
if (missing.length) {
  console.error(`음성 파일이 없는 대사 ${missing.length}개:\n  ${missing.join('\n  ')}`)
  console.error('\nscripts/voice/generate.py 로 만들어 주세요 (README의 "음성 파일" 참고).')
  process.exit(1)
}

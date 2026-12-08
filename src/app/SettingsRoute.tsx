import { motion } from 'framer-motion'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSettings, type PlayTimeMinutes } from '@/core/settings'
import { useKidLock } from '@/core/kidLock'
import { useStickers } from '@/core/stickers'
import { playSfx } from '@/core/sound'
import { HomeButton } from '@/ui/HomeButton'

/** 부모 설정. 부모 잠금을 통과해야 들어온다. 어른용이라 글자를 써도 된다. */
export function SettingsRoute() {
  const navigate = useNavigate()
  const s = useSettings()
  const kidLock = useKidLock()
  const resetStickers = useStickers((st) => st.reset)
  const [confirmReset, setConfirmReset] = useState(false)

  return (
    <motion.div
      className="relative h-full w-full overflow-hidden bg-gray-50 text-gray-800"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <HomeButton onClick={() => navigate('/')} />
      {/* 집 버튼은 고정하고 내용만 스크롤한다 */}
      <div className="h-full overflow-y-auto">
      <div
        className="mx-auto flex max-w-xl flex-col gap-6 pb-10"
        style={{
          paddingTop: 'calc(5rem + var(--safe-t))',
          paddingLeft: 'calc(1.5rem + var(--safe-l))',
          paddingRight: 'calc(1.5rem + var(--safe-r))',
        }}
      >
        <h1 className="text-3xl">부모 설정</h1>

        <Row label="소리 크기">
          <input
            type="range"
            min={0}
            max={1}
            step={0.1}
            value={s.volume}
            aria-label="소리 크기"
            onChange={(e) => s.set({ volume: Number(e.target.value) })}
            onPointerUp={() => playSfx('correct')}
            className="h-touch w-56 accent-amber-500"
          />
        </Row>

        <Row label="배경음">
          <Toggle on={s.bgm} onChange={(v) => s.set({ bgm: v })} label="배경음" />
        </Row>

        <Row label="난이도 쉬움 고정">
          <Toggle on={s.easyMode} onChange={(v) => s.set({ easyMode: v })} label="난이도 쉬움 고정" />
        </Row>

        <Row label="정답 진동">
          <Toggle on={s.haptics} onChange={(v) => s.set({ haptics: v })} label="정답 진동" />
        </Row>

        <Row label="놀이 시간 알림">
          <div className="flex gap-2">
            {([0, 15, 30] as PlayTimeMinutes[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => s.set({ playTimeMinutes: m })}
                className={`min-h-touch rounded-2xl px-5 text-xl ${
                  s.playTimeMinutes === m ? 'bg-amber-400 text-white' : 'bg-gray-200'
                }`}
              >
                {m === 0 ? '끔' : `${m}분`}
              </button>
            ))}
          </div>
        </Row>

        {kidLock.supported && (
          <section className="flex flex-col gap-3 rounded-2xl bg-white p-5 shadow-sm">
            <div className="flex min-h-touch items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="text-xl">아이 잠금 (앱 고정)</span>
                <span
                  className={`rounded-full px-3 py-1 text-sm ${
                    kidLock.locked ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'
                  }`}
                >
                  {kidLock.locked ? '켜짐' : '꺼짐'}
                </span>
              </div>
              {kidLock.locked ? (
                <button
                  type="button"
                  onClick={() => {
                    s.set({ kidLock: false })
                    void kidLock.stop()
                  }}
                  className="min-h-touch rounded-2xl bg-amber-400 px-5 text-xl text-white"
                >
                  잠금 풀기
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    s.set({ kidLock: true })
                    void kidLock.start()
                  }}
                  className="min-h-touch rounded-2xl bg-green-500 px-5 text-xl text-white"
                >
                  잠금 켜기
                </button>
              )}
            </div>
            {!kidLock.locked && (
              <p className="text-sm text-gray-600">
                버튼을 누르면 시스템이 &ldquo;앱을 고정할까요?&rdquo; 확인 창을 띄워요.
              </p>
            )}
            <p className="text-sm leading-relaxed text-gray-500">
              폰 설정 → 보안(또는 생체 인식 및 보안) → 기타 보안 설정 → 앱 고정에서 &apos;고정 해제 전에 PIN
              요청&apos;을 켜 두면 아이가 잠금을 풀 수 없어요. 제조사마다 메뉴 이름이 조금 달라요.
            </p>
          </section>
        )}

        <Row label="스티커 초기화">
          {confirmReset ? (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  resetStickers()
                  setConfirmReset(false)
                }}
                className="min-h-touch rounded-2xl bg-red-500 px-5 text-xl text-white"
              >
                정말 지우기
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-touch rounded-2xl bg-gray-200 px-5 text-xl"
              >
                취소
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="min-h-touch rounded-2xl bg-gray-200 px-5 text-xl"
            >
              지우기
            </button>
          )}
        </Row>

        <section className="rounded-2xl bg-white p-5 text-base leading-relaxed text-gray-600 shadow-sm">
          <h2 className="mb-2 text-xl text-gray-800">개인정보처리방침</h2>
          <p>
            이 앱은 어떤 개인정보도 수집하지 않아요. 계정이 없고, 서버로 보내는 정보도 없고, 광고나 분석
            도구도 들어 있지 않아요. 모은 스티커와 설정은 이 기기 안에만 저장되며, 위의 "스티커 초기화"나
            앱 삭제로 모두 지울 수 있어요.
          </p>
        </section>
      </div>
      </div>
    </motion.div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-touch items-center justify-between gap-4 rounded-2xl bg-white px-5 py-3 shadow-sm">
      <span className="text-xl">{label}</span>
      {children}
    </div>
  )
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative h-12 w-24 rounded-full transition ${on ? 'bg-green-400' : 'bg-gray-300'}`}
    >
      <span
        className={`absolute top-1 h-10 w-10 rounded-full bg-white shadow transition-all ${
          on ? 'left-13' : 'left-1'
        }`}
      />
    </button>
  )
}

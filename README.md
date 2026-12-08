# kids-village (가칭)

광고 없는 2~5세 아이용 종합 게임 마을. 마을 지도에서 건물을 골라 미니게임을 하고, 스티커를 모아요.

- 코드 하나로 홈페이지(웹)와 안드로이드 앱(Capacitor)을 함께 운영
- 완전 무료: 광고·결제·외부 링크·데이터 수집 없음
- 첫 출시 건물 5개: 부릉부릉 차고, 콕콕 단어 학교, 동물 농장, 풍선 공원, 미술관

기획 전체는 [docs/기획서.md](docs/기획서.md)에 있어요. 개발은 클로드 코드로, 기획서의 "클로드 코드 작업 순서"를 따라 단계별로 진행해요. 작업 규칙은 [CLAUDE.md](CLAUDE.md)에 있어요.

## 실행

```bash
npm install
npm run dev      # 개발 서버 (http://localhost:5173/kids-village/)
npm run build    # 타입 검사 + 빌드 → dist/
npm run preview  # 빌드 결과 확인
```

## 음성 파일

마스코트 대사와 단어 음성은 미리 만든 mp3(`public/assets/voice/ko/`)를 재생해요. 대사 글자는 `src/core/voice/ko.json`과 각 게임 폴더의 `ko.json`에 있어요.

대사를 고치거나 추가했을 때:

```bash
pip install sherpa-onnx soundfile numpy        # + ffmpeg
# 합성 모델(Supertonic 3)과 한국어 인식 모델을 한 번 내려받아 풀어 둔다 (주소는 scripts/voice/generate.py, verify.py 맨 위)
python3 scripts/voice/generate.py --model <합성 모델 폴더> --asr <인식 모델 폴더>   # 없는 파일만 생성
python3 scripts/voice/verify.py --asr <인식 모델 폴더>                              # 되받아쓰기로 점검
npm run check:voice                                                                # 모든 대사에 파일이 있는지 (CI에서도 실행)
```

- 생성기는 대사마다 후보를 여러 개 만들어 되받아쓰기 점수가 가장 좋은 것을 고르고, 고른 설정을 `scripts/voice/choices.json`에 적어 둬요. `--asr` 없이 돌리면 그 기록대로 똑같이 다시 만들어요.
- 글자와 다르게 읽혀야 하는 대사(의성어 등)는 `scripts/voice/speak.json`에 적어요.
- 직접 녹음한 목소리로 바꾸려면 같은 이름의 mp3로 덮어쓰기만 하면 돼요.

## 점검

```bash
npm run build && npm run smoke   # 브라우저로 시작 → 다섯 건물 미션 → 스티커 → 설정까지 한 번에 확인
```

## 안드로이드 앱

`main`에 push하면 GitHub Actions가 테스트용 APK를 만들어 Releases에 올려요. Play 스토어용 서명 AAB는 `npm run build:app` 후 Android Studio에서 만들어요. 자세한 순서는 [docs/앱빌드.md](docs/앱빌드.md)에 있어요.

**아이 잠금 (앱 고정, 안드로이드 앱 전용)**
- 마을 오른쪽 위 ⚙️(부모 설정, 덧셈 문제 통과)에서 **아이 잠금 (앱 고정)**을 켜고 시스템 확인 창을 누르면 홈·최근 앱·알림창이 막혀요.
- 폰 설정 → 보안 → 기타 보안 설정 → 앱 고정에서 **고정 해제 전에 PIN 요청**을 켜 두면 아이가 잠금을 풀 수 없어요.
- 잠금은 부모 설정의 **잠금 풀기** 버튼이나 안드로이드 앱 고정 해제 제스처로 풀 수 있어요.

## 배포

`main`에 push하면 GitHub Actions가 빌드 결과를 `gh-pages` 브랜치에 올려요.
저장소 Settings → Pages에서 Source를 **Deploy from a branch**, 브랜치를 **gh-pages / (root)** 로 한 번만 설정하면 돼요.
주소는 `https://freepay-korea.github.io/kids-village/` 예요.

## 진행 상황

- [x] 1. 뼈대: Vite+React+TS+Tailwind, 해시 라우팅, CLAUDE.md, Pages 자동 배포
- [x] 2. 마을 허브
- [x] 3. 공통 core
- [x] 4. 스티커북
- [x] 5. 동물 농장
- [ ] 6. 안드로이드 중간 확인 (실기기 필요, [docs/앱빌드.md](docs/앱빌드.md) 체크리스트)
- [x] 7. 콕콕 단어 학교
- [x] 8. 풍선 공원
- [x] 9. 부릉부릉 차고
- [x] 10. 미술관
- [x] 11. PWA·오프라인
- [~] 12. 앱 빌드: 안드로이드 프로젝트 생성, 테스트용 APK는 GitHub Actions가 자동 생성(Releases). Play용 서명 AAB만 남음 ([docs/앱빌드.md](docs/앱빌드.md))
- [~] 13. 점검: `npm run smoke`로 자동 점검 가능. 실기기·아이 테스트는 남음

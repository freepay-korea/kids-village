# 그림·소리 출처

새 그림이나 소리를 넣을 때마다 여기에 출처와 라이선스를 적는다.

| 파일/폴더 | 출처 | 라이선스 |
| --- | --- | --- |
| (아직 없음. 1단계는 시스템 이모지만 사용) | | |
| public/icons/* | 직접 제작 (단순 도형 SVG, Playwright로 PNG 렌더) | 프로젝트 자체 |
| 효과음·배경음 | 파일 없음. `src/core/sound.ts`, `src/core/bgm.ts`에서 WebAudio로 직접 합성·연주 | 프로젝트 자체 |
| public/fonts/Jua-Regular.woff2 | Jua (WOFF TYPE, Google Fonts) https://github.com/google/fonts/tree/main/ofl/jua | SIL Open Font License 1.1 (public/fonts/OFL.txt) |
| 건물·풍경·마스코트 그림 (src/app/BuildingArt.tsx, Scenery.tsx, src/ui/Mascot.tsx) | 직접 제작 (SVG) | 프로젝트 자체 |
| public/assets/pics/*.svg (동물·단어·탈것·스티커·아이콘 일러스트 73종) | Fluent Emoji (Microsoft) Color 스타일 https://github.com/microsoft/fluentui-emoji | MIT (public/assets/pics/LICENSE.txt) |
| public/assets/voice/ko/**/*.mp3 (대사·단어 음성) | `scripts/voice/generate.py`로 직접 합성. 엔진 sherpa-onnx(Apache-2.0), 모델 Supertonic 3 (Supertone Inc.) https://github.com/supertone-inc/supertonic | 모델 OpenRAIL-M, 예제 코드 MIT. 합성된 음성은 프로젝트 소유 |

#!/usr/bin/env python3
"""
대사·단어 음성 파일 생성기.

src/core/voice/ko.json 과 src/games/*/ko.json 의 모든 대사를 읽어
public/assets/voice/ko/<file>.mp3 로 합성한다. (기획서: 음성은 미리 만든 파일 재생)

엔진: sherpa-onnx + Supertonic 3 (Supertone Inc., 모델 OpenRAIL-M). 오프라인 합성, 키 필요 없음.

준비:
  pip install sherpa-onnx soundfile numpy      (+ ffmpeg)
  wget https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2
  tar xjf sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2

사용:
  python3 scripts/voice/generate.py --model <모델 폴더>             # 없는 파일만 생성
  python3 scripts/voice/generate.py --model <모델 폴더> --force     # 전부 다시 생성
  python3 scripts/voice/generate.py --model <모델 폴더> --only farm.cow word.apple

합성은 난수(씨앗)에 따라 결과가 조금씩 달라진다. --asr <한국어 인식 모델 폴더> 를 주면
대사마다 후보를 여러 개 만들어 되받아쓰기 점수가 가장 좋은 것을 고르고, 고른 씨앗과 읽은 글자를
scripts/voice/choices.json 에 적는다. --asr 없이 돌리면 그 기록대로 똑같이 다시 만든다.

대사 글자와 실제로 읽힐 글자가 달라야 할 때는 scripts/voice/speak.json 에
"대사 키": "읽을 글자" 또는 ["후보1", "후보2"] 로 적는다.
"""
import argparse, json, pathlib, subprocess, sys, tempfile

import numpy as np
import sherpa_onnx
import soundfile as sf

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from common import OUT, create_recognizer, hangul, load_lines, resample, similarity, transcribe

HERE = pathlib.Path(__file__).parent
SPEAK = HERE / "speak.json"
CHOICES = HERE / "choices.json"

SID = 1               # 밝고 높은 여성 목소리
SPEED_SENTENCE = 0.8  # 아이가 알아듣기 쉽게 천천히
SPEED_WORD = 0.7      # 낱말 하나는 더 또박또박
STEPS = 20
TARGET_RMS = 0.11
PAD_HEAD, PAD_TAIL = 0.03, 0.12  # 초
SEEDS = [11, 23, 37, 41, 59, 67, 73, 89, 97, 101, 113, 127, 131, 149, 157, 163]


def create_tts(model_dir, threads=4):
    cfg = sherpa_onnx.OfflineTtsConfig(
        model=sherpa_onnx.OfflineTtsModelConfig(
            supertonic=sherpa_onnx.OfflineTtsSupertonicModelConfig(
                duration_predictor=f"{model_dir}/duration_predictor.int8.onnx",
                text_encoder=f"{model_dir}/text_encoder.int8.onnx",
                vector_estimator=f"{model_dir}/vector_estimator.int8.onnx",
                vocoder=f"{model_dir}/vocoder.int8.onnx",
                tts_json=f"{model_dir}/tts.json",
                unicode_indexer=f"{model_dir}/unicode_indexer.bin",
                voice_style=f"{model_dir}/voice.bin",
            ),
            debug=False,
            num_threads=threads,
            provider="cpu",
        )
    )
    if not cfg.validate():
        sys.exit("모델 폴더를 확인하세요")
    return sherpa_onnx.OfflineTts(cfg)


def synth(tts, text, seed, speed, sid=SID):
    g = sherpa_onnx.GenerationConfig()
    g.sid, g.num_steps, g.speed = sid, STEPS, speed
    # 주의: g.extra["lang"] = ... 처럼 항목만 넣으면 복사본에 들어가 엔진에 전달되지 않는다. 통째로 대입할 것.
    g.extra = {"lang": "ko", "seed": str(seed)}
    a = tts.generate(text, g)
    return np.array(a.samples, dtype=np.float32), a.sample_rate


def trim_and_normalize(x, sr):
    """앞뒤 무음을 자르고 크기를 맞춘다."""
    win = int(sr * 0.01)
    n = len(x) // win
    if n == 0:
        return x
    rms = np.sqrt(np.mean(x[: n * win].reshape(n, win) ** 2, axis=1))
    loud = np.where(rms > max(0.01, rms.max() * 0.04))[0]
    if len(loud) == 0:
        return x
    a = max(0, loud[0] * win - int(sr * PAD_HEAD))
    b = min(len(x), (loud[-1] + 1) * win + int(sr * PAD_TAIL))
    y = x[a:b].copy()
    voiced = rms[loud[0] : loud[-1] + 1]
    level = np.sqrt(np.mean(voiced[voiced > rms.max() * 0.1] ** 2))
    y *= TARGET_RMS / max(level, 1e-6)
    peak = np.abs(y).max()
    if peak > 0.97:
        y *= 0.97 / peak
    fade = int(sr * 0.01)
    y[:fade] *= np.linspace(0, 1, fade)
    y[-fade:] *= np.linspace(1, 0, fade)
    return y


def to_mp3(x, sr, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(suffix=".wav") as tmp:
        sf.write(tmp.name, x, sr, subtype="PCM_16")
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", tmp.name, "-ac", "1", "-ar", "44100",
             "-codec:a", "libmp3lame", "-q:a", "5", str(path)],
            check=True,
        )


def is_word(text):
    return " " not in text.strip() and len(hangul(text)) <= 4


def variants(key, text, speak):
    """읽을 글자 후보. 한 음절 낱말은 문장부호에 따라 억양이 달라져서 몇 가지를 시도한다."""
    if key in speak:
        v = speak[key]
        return v if isinstance(v, list) else [v]
    if is_word(text) and len(hangul(text)) <= 2:
        base = text.rstrip(".!?~")
        return list(dict.fromkeys([text, base + ".", base + "!", base]))
    return [text]


MAX_PACE = 6.0     # 음절/초. 이보다 빠르면 속도를 낮춰 다시 합성한다
TARGET_PACE = 5.3


def render(tts, say, seed, speed, syll):
    """합성 → 다듬기. 너무 빠르면 속도를 낮춰 한 번 더."""
    x, sr = synth(tts, say, seed, speed)
    y = trim_and_normalize(x, sr)
    pace = syll / (len(y) / sr)
    if pace > MAX_PACE:
        speed = max(0.55, round(speed * TARGET_PACE / pace, 2))
        x, sr = synth(tts, say, seed, speed)
        y = trim_and_normalize(x, sr)
    return y, sr, speed


def pick(tts, rec, key, text, speak, tries):
    """후보를 만들어 가장 좋은 것(소리, 표본율, 고른 설정, 점수, 받아쓴 글자)을 돌려준다."""
    base = SPEED_WORD if is_word(text) else SPEED_SENTENCE
    syll = max(len(hangul(text)), 1)
    best = None
    for seed in SEEDS[:tries]:
        for say in variants(key, text, speak):
            y, sr, speed = render(tts, say, seed, base, max(len(hangul(say)), 1))
            dur = len(y) / sr
            heard = transcribe(rec, resample(y, sr))
            score = max(similarity(text, heard), similarity(say, heard))
            if dur < 0.3:
                score -= 0.3
            if syll / dur > 6.5:
                score -= 0.2
            if best is None or score > best[3] + 1e-6:
                best = (y, sr, {"seed": seed, "say": say, "speed": speed}, score, heard)
            if score >= 0.99:
                return best
    return best


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--asr", help="한국어 인식 모델 폴더. 주면 후보 중 가장 또렷한 것을 고른다")
    ap.add_argument("--tries", type=int, default=6, help="--asr 일 때 대사당 씨앗 후보 수")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--only", nargs="*")
    ap.add_argument("--out", default=str(OUT))
    args = ap.parse_args()

    lines = load_lines()
    speak = json.loads(SPEAK.read_text(encoding="utf-8")) if SPEAK.exists() else {}
    choices = json.loads(CHOICES.read_text(encoding="utf-8")) if CHOICES.exists() else {}
    out = pathlib.Path(args.out)
    tts = create_tts(args.model)
    rec = create_recognizer(args.asr) if args.asr else None
    made, weak = 0, []
    for key, line in lines.items():
        if "file" not in line or (args.only and key not in args.only):
            continue
        path = out / f"{line['file']}.mp3"
        if path.exists() and not args.force and not args.only:
            continue
        text = line["text"]
        if rec:
            y, sr, choice, score, heard = pick(tts, rec, key, text, speak, args.tries)
            choices[key] = choice
            if score < 0.75:
                weak.append((key, text, heard, score))
            note = f"점수 {score:.2f} ← {heard}"
        else:
            choice = choices.get(key)
            if choice and "speed" in choice:
                x, sr = synth(tts, choice["say"], choice["seed"], choice["speed"])
                y = trim_and_normalize(x, sr)
            else:
                say = (choice or {}).get("say") or variants(key, text, speak)[0]
                seed = (choice or {}).get("seed", SEEDS[0])
                y, sr, speed = render(tts, say, seed, SPEED_WORD if is_word(text) else SPEED_SENTENCE, max(len(hangul(say)), 1))
                choice = {"seed": seed, "say": say, "speed": speed}
            note = ""
        to_mp3(y, sr, path)
        made += 1
        print(f"{key:28s} {len(y)/sr:4.2f}s  씨앗 {choice['seed']:2d}  {choice['say']}  {note}", flush=True)
    if rec:
        CHOICES.write_text(json.dumps(choices, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\n생성 {made}개 / 전체 대사 {len(lines)}개 → {out}")
    if weak:
        print(f"사람이 들어 볼 것 {len(weak)}개 (인식 점수 낮음):")
        for key, text, heard, score in weak:
            print(f"   {key}: '{text}' → '{heard}' ({score:.2f})")


if __name__ == "__main__":
    main()

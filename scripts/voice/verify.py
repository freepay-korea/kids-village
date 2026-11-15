#!/usr/bin/env python3
"""
생성된 음성 파일 검증.
1) 모든 대사에 파일이 있는지, 길이·크기가 정상인지 확인 (모델 없이 동작. 빌드 전 점검용)
2) --asr <한국어 인식 모델 폴더> 를 주면 되받아써서 대사와 비교 (사람이 들어 보기 전 1차 거름망)

인식 모델:
  https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-zipformer-korean-2024-06-24.tar.bz2
"""
import argparse, pathlib, sys

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from common import OUT, create_recognizer, decode_file, hangul, load_lines, similarity, transcribe


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--asr")
    ap.add_argument("--dir", default=str(OUT))
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args()
    out = pathlib.Path(args.dir)
    lines = load_lines()
    rec = create_recognizer(args.asr) if args.asr else None

    missing, odd, scores, total = [], [], [], 0
    for key, line in lines.items():
        if "file" not in line:
            continue
        path = out / f"{line['file']}.mp3"
        if not path.exists():
            missing.append(key)
            continue
        total += path.stat().st_size
        x = decode_file(path)
        dur = len(x) / 16000
        peak = float(np.abs(x).max()) if len(x) else 0
        syll = max(len(hangul(line["text"])), 1)
        note = []
        if dur < 0.3 or peak < 0.1:
            note.append("너무 짧거나 작음")
        if dur > 0.8 + syll * 0.6:
            note.append("너무 김")
        heard = ""
        if rec:
            heard = transcribe(rec, x)
            score = similarity(line["text"], heard)
            scores.append(score)
            if score < 0.75:
                note.append(f"인식 점수 {score:.2f}")
        if note:
            odd.append((key, ", ".join(note)))
        if not args.quiet:
            mark = "  !! " + ", ".join(note) if note else ""
            print(f"{key:28s} {dur:4.2f}s {syll/dur:4.1f}음절/초  {line['text']}  →  {heard}{mark}")

    used = {f"{l['file']}.mp3" for l in lines.values() if "file" in l}
    extra = sorted(str(p.relative_to(out)) for p in out.rglob("*.mp3") if str(p.relative_to(out)) not in used)
    print(f"\n대사 {len(lines)}개, 파일 합계 {total/1024:.0f} KB")
    if scores:
        print(f"인식 점수 평균 {np.mean(scores):.2f}")
    if extra:
        print(f"쓰이지 않는 파일 {len(extra)}개: {extra}")
    if odd:
        print(f"들어 볼 것 {len(odd)}개:")
        for k, n in odd:
            print("  ", k, "-", n)
    if missing:
        print(f"파일 없는 대사 {len(missing)}개: {missing}")
        sys.exit(1)
    print("모든 대사에 음성 파일이 있습니다.")


if __name__ == "__main__":
    main()

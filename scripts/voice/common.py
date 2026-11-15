"""음성 생성·검증 공용 함수."""
import difflib, json, pathlib, re, subprocess

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "public/assets/voice/ko"

_CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"
_JUNG = "ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ"
_JONG = [""] + list("ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ")
# 소리가 사실상 같은 모음은 하나로 본다
_MERGE = {"ㅐ": "ㅔ", "ㅒ": "ㅖ", "ㅙ": "ㅚ", "ㅞ": "ㅚ"}


def load_lines():
    lines = {}
    for f in [ROOT / "src/core/voice/ko.json", *sorted((ROOT / "src/games").glob("*/ko.json"))]:
        for key, line in json.loads(f.read_text(encoding="utf-8")).items():
            if key in lines:
                raise SystemExit(f"대사 키 중복: {key} ({f})")
            lines[key] = line
    return lines


def hangul(s):
    return re.sub(r"[^가-힣]", "", s)


def jamo(s):
    out = []
    for ch in hangul(s):
        c = ord(ch) - 0xAC00
        jung = _JUNG[(c // 28) % 21]
        out += [_CHO[c // 588], _MERGE.get(jung, jung), _JONG[c % 28]]
    return "".join(out)


def similarity(expected, heard):
    """자모 단위 일치도 0~1. 표기만 다른 경우(터뜨려/터트려, 메/매)에 너그럽다."""
    a, b = jamo(expected), jamo(heard)
    if not a:
        return 0.0
    return difflib.SequenceMatcher(None, a, b).ratio()


def decode_file(path, sr=16000):
    raw = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(sr), "-"],
        check=True, capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32)


def resample(x, sr_from, sr_to=16000):
    if sr_from == sr_to:
        return x
    n = int(len(x) * sr_to / sr_from)
    return np.interp(np.linspace(0, len(x) - 1, n), np.arange(len(x)), x).astype(np.float32)


def create_recognizer(model_dir, threads=4):
    import sherpa_onnx
    return sherpa_onnx.OfflineRecognizer.from_transducer(
        encoder=f"{model_dir}/encoder-epoch-99-avg-1.int8.onnx",
        decoder=f"{model_dir}/decoder-epoch-99-avg-1.onnx",
        joiner=f"{model_dir}/joiner-epoch-99-avg-1.int8.onnx",
        tokens=f"{model_dir}/tokens.txt",
        num_threads=threads,
    )


def transcribe(rec, x16k):
    """16kHz 음성을 받아써서 글자로 돌려준다. 짧은 낱말은 앞뒤 여백이 있어야 안정적이다."""
    pad = np.zeros(8000, dtype=np.float32)
    s = rec.create_stream()
    s.accept_waveform(16000, np.concatenate([pad, x16k, pad]))
    rec.decode_stream(s)
    return s.result.text

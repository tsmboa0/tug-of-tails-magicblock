"""Transcribes commentary clips with the local faster-whisper model (small.en, as for the trailer).

Usage: python3 commentary/voice/stt.py list.json out.json
list.json is [{"id": ..., "wav": ...}]; out.json maps each id to what was heard.
With STT_WORDS=1, each id maps to {"text": ..., "words": [[word, start, end], ...]} (seconds), for captions.
Uses the Mac's GPU when this build supports it (about twice as fast), otherwise the CPU.
"""
import json
import os
import sys

from faster_whisper import WhisperModel

items = json.load(open(sys.argv[1]))
words_mode = os.environ.get("STT_WORDS") == "1"
try:
    if os.environ.get("STT_DEVICE") == "cpu":
        raise RuntimeError("CPU asked for")
    model = WhisperModel("small.en", device="mps", compute_type="float16")
    if items:
        segs, _ = model.transcribe(items[0]["wav"], language="en")
        list(segs)  # transcribing is lazy: make sure the GPU really works
except Exception:
    model = WhisperModel("small.en", device="cpu", compute_type="int8")
heard = {}
for n, it in enumerate(items, 1):
    segs, _ = model.transcribe(it["wav"], language="en", beam_size=5, condition_on_previous_text=False, word_timestamps=words_mode)
    segs = list(segs)
    text = " ".join(s.text.strip() for s in segs).strip()
    if words_mode:
        words = [[w.word.strip(), round(w.start, 3), round(w.end, 3)] for s in segs for w in (s.words or [])]
        heard[it["id"]] = {"text": text, "words": words}
    else:
        heard[it["id"]] = text
    if n % 25 == 0:
        print(f"  heard {n}/{len(items)}", flush=True)
json.dump(heard, open(sys.argv[2], "w"), indent=1)

"""CrisperWhisper transcription worker.

Run this with the Oshun TextCut Studio venv python (which has
crisperwhisper + torch CUDA installed). Prints one JSON line of
word segments to stdout: [{"start":..., "end":..., "text":...}]

Usage: python crisper_worker.py <wav> <model_id> [language|auto]
"""
import json
import sys
from pathlib import Path


def main() -> int:
    if len(sys.argv) < 3:
        print("usage: crisper_worker.py <wav> <model_id> [language]", file=sys.stderr)
        return 2
    wav_path = sys.argv[1]
    model_id = sys.argv[2]
    language = sys.argv[3] if len(sys.argv) > 3 else "auto"

    import torch
    from crisperwhisper import CrisperWhisperModel
    from transformers.utils import logging as hf_logging

    hf_logging.set_verbosity_error()
    cuda_ok = torch.cuda.is_available()
    model = CrisperWhisperModel(
        model_id,
        backend="transformers",
        compute_type="float16" if cuda_ok else "float32",
        device="cuda" if cuda_ok else "cpu",
    )
    kwargs = {"mode": "verbatim", "word_timestamps": True, "word_confidence": True}
    if language and language != "auto":
        kwargs["language"] = language
    result = model.transcribe(str(wav_path), **kwargs)
    words = []
    for w in result.words or []:
        if w.start is None or w.end is None:
            continue
        text = (w.word or "").strip()
        if text:
            words.append({"start": float(w.start), "end": float(w.end), "text": text})
    sys.stdout.write(json.dumps(words, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

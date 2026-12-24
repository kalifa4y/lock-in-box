"""CrisperWhisper transcription worker.

Supports two modes:
1. Single-file (backwards-compatible):
       python crisper_worker.py <wav> <model_id> [language|auto]
   Prints one JSON line of word segments to stdout:
       [{"start":..., "end":..., "text":...}]

2. Batch (loads torch + model ONCE, serves multiple wav slices over stdin/stdout):
       python crisper_worker.py --batch <model_id> [language|auto]
   Reads one JSON line per request from stdin:
       {"wav": "<path>", "language": "<lang|auto>"}  or  {"cmd": "quit"}
   Writes one JSON line per response to stdout:
       {"ok": true, "words": [...]}  or  {"ok": false, "error": "..."}
"""
import json
import sys


def _load_model(model_id: str):
    import torch
    from crisperwhisper import CrisperWhisperModel
    from transformers.utils import logging as hf_logging

    hf_logging.set_verbosity_error()
    cuda_ok = torch.cuda.is_available()
    return CrisperWhisperModel(
        model_id,
        backend="transformers",
        compute_type="float16" if cuda_ok else "float32",
        device="cuda" if cuda_ok else "cpu",
    )


def _transcribe_one(model, wav_path: str, language: str) -> list[dict]:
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
    return words


def _run_batch(model_id: str, default_language: str) -> int:
    model = _load_model(model_id)
    # Signal readiness after model load so caller knows the worker is live.
    sys.stdout.write(json.dumps({"ready": True}) + "\n")
    sys.stdout.flush()
    for line in sys.stdin:
        raw = line.strip()
        if not raw:
            continue
        try:
            req = json.loads(raw)
        except ValueError as exc:
            sys.stdout.write(json.dumps({"ok": False, "error": f"Requête invalide : {exc}"}) + "\n")
            sys.stdout.flush()
            continue
        if req.get("cmd") == "quit":
            break
        wav_path = req.get("wav")
        lang = req.get("language") or default_language or "auto"
        if not wav_path:
            sys.stdout.write(json.dumps({"ok": False, "error": "Champ wav manquant"}) + "\n")
            sys.stdout.flush()
            continue
        try:
            words = _transcribe_one(model, str(wav_path), str(lang))
            sys.stdout.write(json.dumps({"ok": True, "words": words}, ensure_ascii=False) + "\n")
        except Exception as exc:
            sys.stdout.write(json.dumps({"ok": False, "error": str(exc)}, ensure_ascii=False) + "\n")
        sys.stdout.flush()
    return 0


def main() -> int:
    if len(sys.argv) < 3:
        print("usage: crisper_worker.py <wav|--batch> <model_id> [language]", file=sys.stderr)
        return 2
    if sys.argv[1] == "--batch":
        model_id = sys.argv[2]
        language = sys.argv[3] if len(sys.argv) > 3 else "auto"
        return _run_batch(model_id, language)

    wav_path = sys.argv[1]
    model_id = sys.argv[2]
    language = sys.argv[3] if len(sys.argv) > 3 else "auto"
    model = _load_model(model_id)
    words = _transcribe_one(model, wav_path, language)
    sys.stdout.write(json.dumps(words, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

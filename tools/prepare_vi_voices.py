#!/usr/bin/env python3
"""Generate all 62 Vietnamese assets with the existing JA/EN synthesis pipeline.
Requires edge-tts, numpy, ffmpeg and ffprobe. Fail closed; never substitute English.
Existing JA/EN audio is measured but not overwritten. Use --verify-only to inspect.
"""
import argparse
import asyncio
import hashlib
import json
import math
import pathlib
import re
import shutil
import subprocess
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "tools" / "voices.json"
REPORT = ROOT / "tools" / "build12-vi-voices-report.json"

def command(*args):
    return subprocess.run(args, check=True, text=True, capture_output=True)

def inspect(path):
    p = json.loads(command("ffprobe", "-v", "error", "-select_streams", "a:0",
        "-show_entries", "stream=codec_name,sample_rate,channels,bit_rate:format=duration",
        "-of", "json", str(path)).stdout)
    stream = p["streams"][0]
    duration = float(p["format"]["duration"])
    size = path.stat().st_size
    if stream["codec_name"] != "mp3" or int(stream["sample_rate"]) != 24000 or stream["channels"] != 1:
        raise ValueError(f"{path}: not mono 24kHz MP3")
    if not 0.10 <= duration <= 10 or not 800 < size < 40 * 1024:
        raise ValueError(f"{path}: invalid duration/size {duration}s/{size}B")
    stats = command("ffmpeg", "-hide_banner", "-nostats", "-i", str(path),
        "-af", "loudnorm=I=-17:TP=-2:LRA=9:print_format=json", "-f", "null", "-").stderr
    loud = json.loads(re.findall(r'\{[^{}]*"input_i"[^{}]*\}', stats, re.S)[-1])
    lufs = float(loud["input_i"])
    peak = float(loud["input_tp"])
    # EBU integrated loudness needs a 400 ms block. Some existing JA/EN clips are shorter.
    if not math.isfinite(lufs) and duration < 0.45:
        lufs = None
    if (lufs is not None and not -40 <= lufs <= -5) or not -40 <= peak <= 0.5:
        raise ValueError(f"{path}: invalid loudness/peak {loud}")
    return {"seconds": duration, "bytes": size, "sample_rate": 24000, "channels": 1,
        "integrated_lufs": lufs, "true_peak_dbtp": peak,
        "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}

def expected(script, lang):
    return {f"{who}-{key}.mp3": (who, key, text)
        for who, lines in script["lines"][lang].items() for key, text in lines.items()}

async def generate(script, pending, dest):
    import gen_voices
    # Reuse the existing edge-tts, trimming and -17 LUFS / -2 dBTP encoding.
    for name, (who, key, text) in pending.items():
        cfg = script["voices"]["vi"][who]
        for attempt in range(4):
            try:
                path = dest / name
                await asyncio.wait_for(gen_voices.synth(text, cfg["voice"], cfg["pitch"], cfg["rate"], path), timeout=60)
                inspect(path)
                print(f"verified {name}", flush=True)
                break
            except Exception as exc:
                if attempt == 3:
                    raise RuntimeError(f"{name}: synthesis failed") from exc
                await asyncio.sleep(2 ** attempt)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--verify-only", action="store_true")
    args = parser.parse_args()
    for cmd in ["ffmpeg", "ffprobe"]:
        if not shutil.which(cmd): raise RuntimeError(f"{cmd} is required")
    script = json.loads(SCRIPT.read_text(encoding="utf-8"))
    names = expected(script, "vi")
    assert len(names) == 62 and set(names) == set(expected(script,"ja")) == set(expected(script,"en"))
    voice_dir = ROOT / "assets" / "voices"
    target = voice_dir / "vi"
    target.mkdir(parents=True, exist_ok=True)
    old = {}
    for lang in ("ja", "en"):
        actual = set(p.name for p in (voice_dir / lang).glob("*.mp3"))
        if actual != set(names): raise RuntimeError(f"{lang}: voice set mismatch")
        old[lang] = {n: inspect(voice_dir / lang / n) for n in names}
    pending = {}
    for name, item in names.items():
        try: inspect(target / name)
        except Exception: pending[name] = item
    if pending:
        if args.verify_only: raise RuntimeError(f"Vietnamese assets missing or invalid: {list(pending)}")
        with tempfile.TemporaryDirectory(dir=voice_dir) as tmp:
            temp = pathlib.Path(tmp)
            asyncio.run(generate(script, pending, temp))
            for name in pending: (temp / name).replace(target / name)
    if set(p.name for p in target.glob("*.mp3")) != set(names): raise RuntimeError("Vietnamese voice set mismatch")
    vi = {n: {**inspect(target / n), "text": names[n][2], "voice": script["voices"]["vi"][names[n][0]]["voice"]} for n in names}
    for lang in ("ja", "en"):
        for n in names:
            if hashlib.sha256((voice_dir/lang/n).read_bytes()).hexdigest() != old[lang][n]["sha256"]:
                raise RuntimeError(f"{lang}/{n} unexpectedly modified")
    REPORT.write_text(json.dumps({"count": {"ja":62,"en":62,"vi":62},
        "encoding": {"codec":"mp3","sample_rate":24000,"channels":1,"target_lufs":-17,"target_true_peak_dbtp":-2},
        "script_sha256":hashlib.sha256(SCRIPT.read_bytes()).hexdigest(),
        "languages": {**old,"vi":vi}}, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    print("Verified 186 files; report:", REPORT)

if __name__ == "__main__":
    main()

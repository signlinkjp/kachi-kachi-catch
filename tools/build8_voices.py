#!/usr/bin/env python3
"""Build 8 のセリフ加工（ffmpeg）。

トモアキさんが用意した15本の元音声を、セリフの意味ごとにウサギロー／ポコ丸へ
振り分け、キャラの声質に整えて assets/voices/ja/<who>-<key>.mp3 を書き出す。

加工の中身はキャラごとに固定（同じキャラのセリフはどれも同じ声質になる）:
  1. 無音のトリム（頭と尻の余白を切る。語尾の余韻は 40ms だけ残す）
  2. rubberband でピッチ／テンポを変える（声の明るさ・速さ）
  3. EQ と軽いコンプでキャラらしさ（ウサギロー=明るい、ポコ丸=丸い）
  4. 喋っている部分の RMS をキャラごとの目標にそろえる
     （ウサギロー -15dBFS / ポコ丸 -16.5dBFS。既存の声と同じ聞こえ方）
     ピークは -1.5dBFS を超えない（割れない）
  5. 24kHz モノラル 40kbps の mp3（これまでの声と同じ形式）

使い方: python3 tools/build8_voices.py
"""
import json
import pathlib
import subprocess
import sys
import tempfile

import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "tools" / "build8_voices.json"
REPORT = ROOT / "tools" / "build8-voices-report.json"

TRIM_IN = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02:detection=peak"
TRIM_OUT = (
    "areverse,"
    "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.04:detection=peak,"
    "areverse"
)
PEAK_CEILING_DB = -1.5


def filters_for(cfg):
    return ",".join(
        [
            TRIM_IN,
            TRIM_OUT,
            "rubberband=pitch=%s:tempo=%s:formant=shifted:transients=crisp:pitchq=quality"
            % (cfg["pitch"], cfg["tempo"]),
            cfg["filters"],
        ]
    )


def decode(path):
    raw = subprocess.run(
        ["ffmpeg", "-v", "quiet", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", "24000", "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype="<f4").astype(np.float64)


def levels(x, sr=24000):
    win = int(sr * 0.02)
    frames = np.array([np.sqrt(np.mean(x[i : i + win] ** 2)) for i in range(0, len(x) - win, win)])
    peak = float(np.max(np.abs(x))) if len(x) else 0.0
    if not len(frames):
        return -90.0, -90.0
    gate = max(0.01, peak * 0.06)
    active = frames[frames > gate]
    rms = float(np.sqrt(np.mean(active**2))) if len(active) else 1e-6
    db = lambda v: 20 * np.log10(max(v, 1e-9))
    return db(rms), db(peak)


def main():
    script = json.loads(SCRIPT.read_text(encoding="utf-8"))
    src_dir = ROOT / script["source_dir"]
    out_dir = ROOT / script["out_dir"]
    out_dir.mkdir(parents=True, exist_ok=True)
    chains = script["chains"]

    report = []
    with tempfile.TemporaryDirectory() as tmp:
        for line in script["lines"]:
            src = src_dir / (line["id"] + ".mp3")
            if not src.exists():
                sys.exit("元音声がありません: %s" % src)
            for role in line["roles"]:
                who, key = role["who"], role["key"]
                cfg = chains[who]
                dst = out_dir / ("%s-%s.mp3" % (who, key))
                wav = pathlib.Path(tmp) / ("%s-%s.wav" % (who, key))
                subprocess.run(
                    [
                        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                        "-i", str(src),
                        "-af", filters_for(cfg),
                        "-ac", "1", "-ar", "24000",
                        str(wav),
                    ],
                    check=True,
                )
                x = decode(wav)
                rms_db, peak_db = levels(x)
                gain = min(cfg["target_rms"] - rms_db, PEAK_CEILING_DB - peak_db)
                subprocess.run(
                    [
                        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                        "-i", str(wav),
                        "-af", "volume=%.2fdB,afade=t=in:st=0:d=0.004" % gain,
                        "-ac", "1", "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "40k",
                        str(dst),
                    ],
                    check=True,
                )
                y = decode(dst)
                rms2, peak2 = levels(y)
                dur = len(y) / 24000
                report.append(
                    {
                        "file": str(dst.relative_to(ROOT)),
                        "who": who,
                        "key": key,
                        "text": line["text"],
                        "situation": line["situation"],
                        "source": src.name,
                        "duration": round(dur, 2),
                        "gain_db": round(gain, 1),
                        "active_rms_dbfs": round(rms2, 1),
                        "peak_dbfs": round(peak2, 1),
                        "kb": round(dst.stat().st_size / 1024, 1),
                    }
                )
                print(
                    "%s  <=  %s  「%s」  %.2fs gain%+.1fdB rms%.1f peak%.1f"
                    % (dst.relative_to(ROOT), src.name, line["text"], dur, gain, rms2, peak2)
                )

    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("%d 本を書き出しました（元音声 %d 本）" % (len(report), len(script["lines"])))


if __name__ == "__main__":
    main()

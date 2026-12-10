#!/usr/bin/env python3
"""Build 9 のセリフ加工（ffmpeg）。

配信中 1.0.0 の声（edge-tts。ウサギロー約306Hz・ポコ丸107〜182Hz＝中央値150Hz、
1本0.6〜1.1秒）を基準に、書き下ろしの元音声をキャラごとに整えて
assets/voices/ja/<who>-<key>.mp3 を書き出す。

  - ウサギロー: Build 8 の元音声31本（assets/voices-src/build8/）を固定の加工
    （ピッチ0.75・テンポ1.18・明るいEQ）
  - ポコ丸    : トモアキさんが送った男性音声12本（assets/voices-src/build9/）を、
    1本ずつ 1.0.0 の中央値 150Hz へ寄せる（ピッチ 0.50〜0.77 の範囲）＋テンポ1.20・丸いEQ。
    元音声は 162〜480Hz と1本ごとに高さが違うため、固定倍率だと別人のように聞こえる。

加工の中身:
  1. 無音のトリム（頭 15ms まで・尻は語尾の余韻 40ms だけ残す）
  2. rubberband でピッチ／テンポを変える（声の高さ・速さ）
  3. EQ と軽いコンプでキャラらしさ（ウサギロー=明るい、ポコ丸=丸い）
  4. 喋っている部分の RMS をキャラごとの目標にそろえる
     （ウサギロー -15dBFS / ポコ丸 -16.5dBFS）
     ピークは -1.5dBFS を超えない（割れない）
  5. 24kHz モノラル 40kbps の mp3（これまでの声と同じ形式）

使い方: python3 tools/build9_voices.py

※ Build 10 以降、日本語の音声は tools/gen_voices.py（edge-tts）が作る。
  1本ごとに別の元音声を加工すると声質が揃わないため、Build 10 で全62本を
  1.0.0 と同じ声（キャラごとに1つの声）で作り直した。このスクリプトは Build 9 の記録で、
  実行すると assets/voices/ja の音声を上書きしてしまうので動かさない。
"""
import json
import pathlib
import subprocess
import sys
import tempfile

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from voice_stats import centroid_hz, decode, f0_median, levels  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "tools" / "build9_voices.json"
REPORT = ROOT / "tools" / "build9-voices-report.json"

TRIM_IN = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.015:detection=peak"
TRIM_OUT = (
    "areverse,"
    "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.04:detection=peak,"
    "areverse"
)
PEAK_CEILING_DB = -1.5
SR = 24000


def filters_for(cfg, pitch):
    return ",".join(
        [
            TRIM_IN,
            TRIM_OUT,
            "rubberband=pitch=%s:tempo=%s:formant=%s:transients=crisp:pitchq=quality"
            % (pitch, cfg["tempo"], cfg.get("formant", "shifted")),
            cfg["filters"],
        ]
    )


def pick_pitch(cfg, src_f0):
    """1本ごとのピッチ倍率。target_f0 が無ければ固定値。"""
    if not cfg.get("target_f0") or src_f0 <= 0:
        return cfg["pitch"]
    want = cfg["target_f0"] / src_f0
    return round(min(max(want, cfg["pitch_min"]), cfg["pitch_max"]), 3)


def finalize(wav, dst, cfg):
    """加工済み WAV の音量をキャラの目標にそろえて mp3 に書き出す。"""
    x = decode(wav)
    rms_db, peak_db = levels(x)
    # 喋り部分を目標の音量まで上げ、ピークはリミッターで -1.5dBFS に抑える
    # （単純なゲイン制限だと、山の高い1本だけ小声になってしまう）
    gain = cfg["target_rms"] - rms_db
    subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-i", str(wav),
            "-af", "volume=%.2fdB,alimiter=limit=0.84:attack=1:release=60:level=false,afade=t=in:st=0:d=0.004" % gain,
            "-ac", "1", "-ar", str(SR), "-c:a", "libmp3lame", "-b:a", "40k",
            str(dst),
        ],
        check=True,
    )
    return gain, decode(dst)


def main():
    script = json.loads(SCRIPT.read_text(encoding="utf-8"))
    chains = script["chains"]
    report = []
    with tempfile.TemporaryDirectory() as tmp:
        for who in ("usagiro", "pokomaru"):
            block = script[who]
            cfg = chains[who]
            src_dir = ROOT / block["source_dir"]
            out_dir = ROOT / block["out_dir"]
            out_dir.mkdir(parents=True, exist_ok=True)
            for line in block["lines"]:
                src = src_dir / line["source"]
                if not src.exists():
                    sys.exit("元音声がありません: %s" % src)
                dst = out_dir / ("%s-%s.mp3" % (who, line["key"]))
                wav = pathlib.Path(tmp) / ("%s-%s.wav" % (who, line["key"]))
                src_f0 = f0_median(decode(src))
                base = pick_pitch(cfg, src_f0)
                # 1本ごとに、加工後の実測 F0 が目標（1.0.0 の中央値）に届く候補を選ぶ。
                # 元音声の F0 推定は倍音で1オクターブずれることがあるので、最後は
                # 出来上がった音を測って決める（元の倍率・0.8倍・1.25倍の3候補から最短）。
                cand = []
                seen = set()
                for factor in (1.0, 0.8, 1.25):
                    want = cfg.get("target_f0") or 0
                    p = base * factor if not want else base * factor
                    p = round(min(max(p, cfg.get("pitch_min", 0.4)), cfg.get("pitch_max", 1.2)), 3)
                    if p in seen:
                        continue
                    seen.add(p)
                    w = pathlib.Path(tmp) / ("%s-%s-%d.wav" % (who, line["key"], len(cand)))
                    subprocess.run(
                        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(src),
                         "-af", filters_for(cfg, p), "-ac", "1", "-ar", str(SR), str(w)],
                        check=True,
                    )
                    y_wav = decode(w)
                    f = f0_median(y_wav) if want else 0.0
                    cand.append({"pitch": p, "wav": w, "f0": f,
                                 "score": abs(np.log2(f / want)) if (want and f > 0) else 0.0})
                best = min(cand, key=lambda c: c["score"]) if cfg.get("target_f0") else cand[0]
                pitch = best["pitch"]
                gain, y = finalize(best["wav"], dst, cfg)
                f0 = best["f0"] if cfg.get("target_f0") else f0_median(y)
                rms2, peak2 = levels(y)
                dur = len(y) / SR
                clip = int(np.sum(np.abs(y) >= 0.999))
                report.append(
                    {
                        "file": str(dst.relative_to(ROOT)),
                        "who": who,
                        "key": line["key"],
                        "text": line["text"],
                        "situation": line["situation"],
                        "source": "%s/%s" % (block["source_dir"], line["source"]),
                        "duration": round(dur, 2),
                        "pitch": pitch,
                        "source_f0_hz": src_f0,
                        "f0_hz": f0,
                        "centroid_hz": centroid_hz(y),
                        "gain_db": round(gain, 1),
                        "active_rms_dbfs": round(rms2, 1),
                        "peak_dbfs": round(peak2, 1),
                        "clipped_samples": clip,
                        "kb": round(dst.stat().st_size / 1024, 1),
                    }
                )
                print(
                    "%-34s 「%s」 %5.2fs pitch %.2f F0 %5.0fHz rms %5.1f peak %5.1f clip %d"
                    % (dst.name, line["text"], dur, pitch, f0, rms2, peak2, clip)
                )

    reference = {}
    for who, keys in script.get("reference", {}).items():
        rows = []
        for key in keys:
            path = ROOT / "assets" / "voices" / "ja" / ("%s-%s.mp3" % (who, key))
            if not path.exists():
                continue
            x = decode(path)
            rows.append((f0_median(x), centroid_hz(x)))
        reference[who] = {
            "files": len(rows),
            "f0_hz": round(float(np.median([r[0] for r in rows])), 1) if rows else 0,
            "centroid_hz": round(float(np.median([r[1] for r in rows])), 1) if rows else 0,
        }
    out = {
        "note": "1.0.0 の基準音声（reference と同じキー）は report に含めず、実測値だけを reference に入れている。",
        "reference": reference,
        "lines": report,
    }
    REPORT.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    total = sum(r["kb"] for r in report)
    longest = max(report, key=lambda r: r["duration"])
    print("reference:", reference)
    print(
        "\n%d 本 / %.0fKB / 最長 %.2fs（%s）"
        % (len(report), total, longest["duration"], longest["file"])
    )


if __name__ == "__main__":
    main()

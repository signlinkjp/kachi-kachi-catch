#!/usr/bin/env python3
"""Build 11 の英語セリフ（日本語と同じ全62本に揃える）。

トモアキさんの依頼（#65679 / #65695）: 英語を選んだときも、日本語と同じ全62本の
セリフ音声と、その声と同じ内容の英語字幕を出したい。

  - 声は 1.0.0 から英語で使っているネイティブのまま（tools/voices.json の en 設定）
      ウサギロー: en-US-AnaNeural   pitch +30Hz  rate +12%
      ポコ丸    : en-US-BrianNeural pitch +8Hz   rate +8%
  - 台本は tools/voices.json の lines.en（1.0.0 の19本＋Build 11 で書き下ろした43本＝62本）
  - 場面の振り分け（situations.en）は日本語の62本と同じ構成

音声の書き出し（無音トリム・24kHz モノラル 32kbps）は tools/gen_voices.py の synth() を
そのまま使う。つまり生成の道は日本語と同じ1本だけで、音量・テンポ・形式もそろう。

  python3 tools/build11_en_voices.py

で assets/voices/en/*.mp3（62本）を作り、tools/build11-en-voices-report.json に実測を残す。
作り直す前の英語19本（1.0.0 から鳴っている声。控えは artifacts/kachi-en-voices-b11/
reference-en-19/）は、作り直した音と突き合わせて（相関・長さ・F0・重心・音量）、
同じ声質・音量・テンポのままであることを確かめる。
"""
import asyncio
import hashlib
import json
import pathlib
import sys

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))

import gen_voices  # noqa: E402
from voice_stats import centroid_hz, decode, f0_median, levels  # noqa: E402

SCRIPT = ROOT / "tools" / "voices.json"
REPORT = ROOT / "tools" / "build11-en-voices-report.json"
OUT_DIR = ROOT / "assets" / "voices" / "en"
# 作り直す前の英語19本（1.0.0 の声）の控え。無ければ突き合わせは飛ばす。
REF_DIR = pathlib.Path("/workspace/artifacts/kachi-en-voices-b11/reference-en-19")
SR = 24000
MAX_KB = 40
MAX_SECONDS = 2.4
PEAK_CEILING_DB = -1.0


def sha256(path):
    return hashlib.sha256(pathlib.Path(path).read_bytes()).hexdigest()


def correlation(new, old):
    """同じ長さにそろえて、波形の一致度（1.0 で完全一致）を出す。"""
    n = min(len(new), len(old))
    if n < SR // 10:
        return 0.0
    a = new[:n]
    b = old[:n]
    if float(np.std(a)) < 1e-9 or float(np.std(b)) < 1e-9:
        return 0.0
    return round(float(np.corrcoef(a, b)[0, 1]), 5)


def situations_for(script, who, key):
    return [name for name, keys in script["situations"]["en"][who].items() if key in keys]


def measure(path):
    x = decode(path)
    rms_db, peak_db = levels(x)
    return {
        "duration": round(len(x) / SR, 3),
        "f0_hz": f0_median(x),
        "centroid_hz": centroid_hz(x),
        "rms_dbfs": round(rms_db, 1),
        "peak_dbfs": round(peak_db, 1),
        "clipped_samples": int(np.sum(np.abs(x) >= 0.999)),
        "wav": x,
    }


async def make_all(script, out_dir):
    made = []
    for who, lines in script["lines"]["en"].items():
        cfg = script["voices"]["en"][who]
        for key, text in lines.items():
            out = out_dir / f"{who}-{key}.mp3"
            await gen_voices.synth(text, cfg["voice"], cfg["pitch"], cfg["rate"], out)
            made.append((who, key, text, cfg, out))
    return made


def med(xs):
    return round(float(np.median(xs)), 3)


def stats(rows):
    if not rows:
        return {"files": 0}
    return {
        "files": len(rows),
        "f0_hz_median": med([r["f0_hz"] for r in rows]),
        "centroid_hz_median": med([r["centroid_hz"] for r in rows]),
        "active_rms_dbfs_median": med([r["active_rms_dbfs"] for r in rows]),
        "duration_s_median": med([r["duration"] for r in rows]),
        "duration_s_max": max(r["duration"] for r in rows),
    }


def main():
    script = json.loads(SCRIPT.read_text(encoding="utf-8"))
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    print("== 英語 %d 本を edge-tts で作る ==" % sum(len(v) for v in script["lines"]["en"].values()))
    made = asyncio.run(make_all(script, OUT_DIR))

    rows = []
    for who, key, text, cfg, out in made:
        m = measure(out)
        rows.append(
            {
                "file": str(out.relative_to(ROOT)),
                "who": who,
                "key": key,
                "text": text,
                "situations": situations_for(script, who, key),
                "voice": cfg["voice"],
                "pitch": cfg["pitch"],
                "rate": cfg["rate"],
                "duration": m["duration"],
                "f0_hz": m["f0_hz"],
                "centroid_hz": m["centroid_hz"],
                "active_rms_dbfs": m["rms_dbfs"],
                "peak_dbfs": m["peak_dbfs"],
                "clipped_samples": m["clipped_samples"],
                "kb": round(out.stat().st_size / 1024, 1),
                "sha256": sha256(out),
                "_wav": m["wav"],
            }
        )

    # 作り直す前の19本（1.0.0 の英語）と突き合わせる
    prior = []
    ref_stats = {}
    ref_rows = []
    for row in rows:
        old_path = REF_DIR / pathlib.Path(row["file"]).name
        if not old_path.exists():
            continue
        old = decode(old_path)
        o_rms, o_peak = levels(old)
        ref_rows.append(
            {
                "who": row["who"],
                "key": row["key"],
                "duration": round(len(old) / SR, 3),
                "f0_hz": f0_median(old),
                "centroid_hz": centroid_hz(old),
                "active_rms_dbfs": round(o_rms, 1),
            }
        )
        prior.append(
            {
                "file": row["file"],
                "corr_vs_previous": correlation(row["_wav"], old),
                "duration_delta_s": round(row["duration"] - len(old) / SR, 3),
                "f0_delta_hz": round(row["f0_hz"] - f0_median(old), 1),
                "centroid_delta_hz": round(row["centroid_hz"] - centroid_hz(old), 1),
                "rms_delta_db": round(row["active_rms_dbfs"] - round(o_rms, 1), 1),
                "previous_sha256": sha256(old_path),
                "new_sha256": row["sha256"],
            }
        )

    for who in ("usagiro", "pokomaru"):
        ref_stats[who] = stats([r for r in ref_rows if r["who"] == who])

    groups = {}
    for who in ("usagiro", "pokomaru"):
        before = {r["key"] for r in ref_rows if r["who"] == who}
        groups[who] = {
            "previous_1_0_0_lines": stats([r for r in rows if r["who"] == who and r["key"] in before]),
            "new_43_lines": stats([r for r in rows if r["who"] == who and r["key"] not in before]),
        }

    for row in rows:
        del row["_wav"]
    rows.sort(key=lambda r: (r["who"] != "usagiro", list(script["lines"]["en"][r["who"]].keys()).index(r["key"])))

    report = {
        "note": "Build 11: 英語を日本語と同じ62本に揃えた実測。声は 1.0.0 から英語で使っている "
                "Ana（ウサギロー +30Hz/+12%）と Brian（ポコ丸 +8Hz/+8%）のままで、"
                "台本（tools/voices.json の lines.en）も場面の振り分け（situations.en）も日本語の62本と同じ構成。",
        "engine": {
            "tool": "edge-tts",
            "module_version": getattr(gen_voices.edge_tts, "__version__", "unknown"),
            "format": "24kHz mono mp3 32kbps（無音トリムは tools/gen_voices.py と同じ）",
            "voices": script["voices"]["en"],
        },
        "previous_1_0_0": {"dir": str(REF_DIR), "per_char": ref_stats},
        "previous_compare": prior,
        "groups": groups,
        "lines": rows,
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    for who in ("usagiro", "pokomaru"):
        sub = [r for r in rows if r["who"] == who]
        print("\n%s: %d 本 / %s %s %s" % (who, len(sub), sub[0]["voice"], sub[0]["pitch"], sub[0]["rate"]))
        for r in sub:
            print("  %-28s \"%s\" %5.2fs F0 %5.1fHz 重心 %5.0fHz %5.1fKB %s"
                  % (pathlib.Path(r["file"]).name, r["text"], r["duration"], r["f0_hz"],
                     r["centroid_hz"], r["kb"], "/".join(r["situations"])))
    total_kb = sum(r["kb"] for r in rows)
    longest = max(rows, key=lambda r: r["duration"])
    print("\n合計 %d 本 / %.0fKB / 最長 %.2fs（%s）" % (len(rows), total_kb, longest["duration"], longest["file"]))
    if prior:
        worst = min(prior, key=lambda c: c["corr_vs_previous"])
        print("以前の19本との一致: %d 本 / 最低の相関 %.5f（%s） / 長さの差 最大 %.3fs / F0 差 最大 %.1fHz"
              % (len(prior), worst["corr_vs_previous"], worst["file"],
                 max(abs(c["duration_delta_s"]) for c in prior),
                 max(abs(c["f0_delta_hz"]) for c in prior)))
    for who, g in groups.items():
        for name, s in g.items():
            print("%s %s: %d本 F0 %sHz 重心 %sHz 喋り %sdBFS 長さ 中央 %ss 最長 %ss"
                  % (who, name, s["files"], s["f0_hz_median"], s["centroid_hz_median"],
                     s["active_rms_dbfs_median"], s["duration_s_median"], s["duration_s_max"]))

    problems = []
    for r in rows:
        if r["duration"] > MAX_SECONDS:
            problems.append("%s が長い %.2fs" % (r["file"], r["duration"]))
        if r["kb"] > MAX_KB:
            problems.append("%s が重い %.1fKB" % (r["file"], r["kb"]))
        if r["clipped_samples"]:
            problems.append("%s が割れている" % r["file"])
        if r["peak_dbfs"] > PEAK_CEILING_DB:
            problems.append("%s のピーク %s" % (r["file"], r["peak_dbfs"]))
    if problems:
        print("\n!! 要確認:")
        for p in problems:
            print(" -", p)
        return 1
    print("\nOK: 62本とも長さ・重さ・ピークの条件内")
    return 0


if __name__ == "__main__":
    sys.exit(main())

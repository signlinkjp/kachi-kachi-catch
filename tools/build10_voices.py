#!/usr/bin/env python3
"""Build 10 のセリフ（edge-tts で全62本を作り直す）。

Build 8/9 は、送られてきた元音声（別々の人の声）を ffmpeg でピッチ・テンポ・EQ 加工して
1.0.0 の高さに寄せていた。高さは合っても、声そのもの（声質・フォルマント）は1本ごとに
違うままだった。Build 10 では、配信中 1.0.0 の音声を作ったのと同じ edge-tts の設定で、
日本語の全62本を作り直す。

  - ウサギロー: ja-JP-NanamiNeural  pitch +30Hz  rate +12%  （1.0.0 と同じ）
  - ポコ丸    : ja-JP-KeitaNeural   pitch +8Hz   rate +8%   （1.0.0 と同じ）

台本は tools/voices.json（1.0.0 の19本＋Build 8/9 の書き下ろし43本＝62本）。
音声の書き出し（無音トリム・24kHz モノラル 32kbps）は tools/gen_voices.py の
synth() をそのまま使う。つまり生成の道は1本だけで、声質はキャラごとに完全に同じ。

  python3 tools/build10_voices.py

で assets/voices/ja/*.mp3 を作り、tools/build10-voices-report.json に実測を残す。
1.0.0 の19本は、作り直した音を配信中の音と突き合わせて（相関・長さ・F0・重心）、
同じ声になっていることを確かめる。英語（en/19本）も同じ設定で作れることを確かめる
（ファイルは書き換えない）。
"""
import asyncio
import hashlib
import json
import pathlib
import sys
import tempfile

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))

import gen_voices  # noqa: E402
from voice_stats import centroid_hz, decode, f0_median, levels  # noqa: E402

SCRIPT = ROOT / "tools" / "voices.json"
REPORT = ROOT / "tools" / "build10-voices-report.json"
REF_DIR = pathlib.Path("/workspace/artifacts/kachi-voices-b10/reference-1.0.0")
SR = 24000
MAX_KB = 40
MAX_SECONDS = 3.0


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
    return [name for name, keys in script["situations"]["ja"][who].items() if key in keys]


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


async def make_all(script, out_dir, want_lang):
    made = []
    for who, lines in script["lines"][want_lang].items():
        cfg = script["voices"][want_lang][who]
        for key, text in lines.items():
            out = out_dir / f"{who}-{key}.mp3"
            await gen_voices.synth(text, cfg["voice"], cfg["pitch"], cfg["rate"], out)
            made.append((who, key, text, cfg, out))
    return made


def main():
    script = json.loads(SCRIPT.read_text(encoding="utf-8"))
    out_dir = ROOT / "assets" / "voices" / "ja"
    out_dir.mkdir(parents=True, exist_ok=True)

    print("== 日本語 %d 本を edge-tts で作り直す ==" % sum(len(v) for v in script["lines"]["ja"].values()))
    made = asyncio.run(make_all(script, out_dir, "ja"))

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

    # 1.0.0 の19本は、配信中の音と突き合わせる（同じ声で作り直せているか）
    ref_keys = {who: script["reference_1_0_0"][who]["keys"] for who in ("usagiro", "pokomaru")}
    compare = []
    for row in rows:
        if row["key"] not in ref_keys[row["who"]]:
            continue
        shipped = REF_DIR / pathlib.Path(row["file"]).name
        if not shipped.exists():
            continue
        old = decode(shipped)
        old_f0 = f0_median(old)
        old_centroid = centroid_hz(old)
        compare.append(
            {
                "file": row["file"],
                "corr_vs_1_0_0": correlation(row["_wav"], old),
                "duration_delta_s": round(row["duration"] - len(old) / SR, 3),
                "f0_delta_hz": round(row["f0_hz"] - old_f0, 1),
                "centroid_delta_hz": round(row["centroid_hz"] - old_centroid, 1),
                "shipped_sha256": sha256(shipped),
                "new_sha256": row["sha256"],
            }
        )

    # 英語は今のファイルのままでよいか（同じ設定で作り直せるか）を、書き換えずに確かめる
    en_check = {"files": 0, "worst_corr": 1.0, "worst_duration_delta_s": 0.0}
    with tempfile.TemporaryDirectory() as td:
        tmp = pathlib.Path(td)
        en_made = asyncio.run(make_all(script, tmp, "en"))
        for who, key, text, cfg, out in en_made:
            cur = ROOT / "assets" / "voices" / "en" / f"{who}-{key}.mp3"
            if not cur.exists():
                en_check.setdefault("missing", []).append(f"{who}-{key}")
                continue
            new = decode(out)
            old = decode(cur)
            en_check["files"] += 1
            en_check["worst_corr"] = min(en_check["worst_corr"], correlation(new, old))
            en_check["worst_duration_delta_s"] = round(
                max(en_check["worst_duration_delta_s"], abs(round(len(new) / SR - len(old) / SR, 3))), 3
            )

    for row in rows:
        del row["_wav"]
    rows.sort(key=lambda r: (r["who"] != "usagiro", list(script["lines"]["ja"][r["who"]].keys()).index(r["key"])))

    report = {
        "note": "Build 10: 1.0.0 と同じ edge-tts の設定（キャラごとに同一の voice/pitch/rate）で日本語62本を作り直した実測。",
        "engine": {
            "tool": "edge-tts",
            "module_version": getattr(gen_voices.edge_tts, "__version__", "unknown"),
            "format": "24kHz mono mp3 32kbps（無音トリムは tools/gen_voices.py と同じ）",
            "voices": script["voices"]["ja"],
        },
        "reference_1_0_0": script["reference_1_0_0"],
        "reference_compare": compare,
        "en_check": en_check,
        "lines": rows,
    }
    REPORT.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 画面にも表を出す
    for who in ("usagiro", "pokomaru"):
        sub = [r for r in rows if r["who"] == who]
        print("\n%s: %d 本 / %s %s %s" % (who, len(sub), sub[0]["voice"], sub[0]["pitch"], sub[0]["rate"]))
        for r in sub:
            print("  %-26s 「%s」 %5.2fs F0 %5.1fHz 重心 %5.0fHz %5.1fKB %s"
                  % (pathlib.Path(r["file"]).name, r["text"], r["duration"], r["f0_hz"], r["centroid_hz"], r["kb"], "/".join(r["situations"])))
    total_kb = sum(r["kb"] for r in rows)
    longest = max(rows, key=lambda r: r["duration"])
    worst = min(compare, key=lambda c: c["corr_vs_1_0_0"]) if compare else None
    print("\n合計 %d 本 / %.0fKB / 最長 %.2fs（%s）" % (len(rows), total_kb, longest["duration"], longest["file"]))
    if worst:
        print("1.0.0 との一致: %d 本 / 最低の相関 %.5f（%s） / 長さの差 最大 %.3fs"
              % (len(compare), worst["corr_vs_1_0_0"], worst["file"],
                 max(abs(c["duration_delta_s"]) for c in compare)))
    print("英語: %d 本 / 最低の相関 %.5f / 長さの差 最大 %.3fs"
          % (en_check["files"], en_check["worst_corr"], en_check["worst_duration_delta_s"]))

    # 破綻していないかは、ここで止める（テストと同じ条件）
    problems = []
    for r in rows:
        if r["duration"] > MAX_SECONDS:
            problems.append("%s が長い %.2fs" % (r["file"], r["duration"]))
        if r["kb"] > MAX_KB:
            problems.append("%s が重い %.1fKB" % (r["file"], r["kb"]))
        if r["clipped_samples"]:
            problems.append("%s が割れている" % r["file"])
        if r["peak_dbfs"] > -1.0:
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

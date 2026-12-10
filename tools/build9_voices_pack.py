#!/usr/bin/env python3
"""Build 9 のボイスパック（ZIP）を作る。

  python3 tools/build9_voices_pack.py /workspace/downloads/kachi-kachi-catch-voices-pack-2026-12-10.zip

中身:
  01-usagiro-src/    … ウサギローの元音声（Build 8 で送られた39本）
  02-pokomaru-src/   … ポコ丸の元音声（今回送られた男性音声16本・重複2本は省く）
  03-usagiro/        … ウサギロー用に加工した声31本
  04-pokomaru/       … ポコ丸用に加工した声12本
  05-existing-en/    … これまでの英語の声19本
  06-reference-ja/   … 配信中 1.0.0 の日本語の声（加工の基準にした19本）
  07-script/         … 台本・加工レポート・加工スクリプト
  08-stock/          … 今回は使わない元音声（他作の戦闘ボイス用）
  README.md          … 振り分け表と加工内容・実測値
"""
import json
import pathlib
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCRIPT = json.loads((ROOT / "tools" / "build9_voices.json").read_text(encoding="utf-8"))
REPORT = json.loads((ROOT / "tools" / "build9-voices-report.json").read_text(encoding="utf-8"))

OLD_JA = (
    ["usagiro-%s%d.mp3" % (key, i) for key in ("start", "tap", "clear", "fail") for i in (1, 2)]
    + ["pokomaru-taunt%d.mp3" % i for i in range(4)]
    + ["pokomaru-panic%d.mp3" % i for i in (1, 2, 3)]
    + ["pokomaru-%s%d.mp3" % (key, i) for key in ("caught", "escape") for i in (1, 2)]
)

LABEL = {
    "start": "ゲーム開始",
    "tap": "木槌で叩く",
    "hint": "ヒント",
    "clear": "捕獲・勝利",
    "fail": "失敗（逃げられた）",
    "taunt": "挑発",
    "panic": "追い詰められ",
    "caught": "捕まった",
    "escape": "逃げ切った",
}


def situation_of(who, key):
    for name, keys in SCRIPT["situations"][who].items():
        if key in keys:
            return LABEL.get(name, name)
    return ""


def main():
    out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/workspace/downloads/kachi-kachi-catch-voices-pack-2026-12-10.zip")
    out.parent.mkdir(parents=True, exist_ok=True)
    lines = {r["file"]: r for r in REPORT["lines"]}

    readme = []
    readme.append("# Kachi Kachi Catch ボイスパック（2026-12-10 / Build 9）")
    readme.append("")
    readme.append("書き下ろしのセリフを、**配信中 1.0.0 の声（edge-tts）の高さ・明るさ・速さに合わせて**加工したものです。")
    readme.append("アプリ（Build 9）では状況ごとに候補からランダムに1本鳴り、吹き出しの文字も同じセリフになります。")
    readme.append("")
    readme.append("## フォルダ")
    readme.append("")
    readme.append("- `01-usagiro-src/` … ウサギローの元音声（Build 8 で送られた39本のうち、ウサギローに使う31本）")
    readme.append("- `02-pokomaru-src/` … ポコ丸の元音声（今回送られた男性音声17本のうち、ポコ丸に使う12本）")
    readme.append("- `03-usagiro/` … ウサギロー用に加工した声（%d本）" % sum(1 for r in REPORT["lines"] if r["who"] == "usagiro"))
    readme.append("- `04-pokomaru/` … ポコ丸用に加工した声（%d本）" % sum(1 for r in REPORT["lines"] if r["who"] == "pokomaru"))
    readme.append("- `05-existing-en/` … これまでの英語の声19本（そのまま）")
    readme.append("- `06-reference-ja/` … 配信中 1.0.0 の日本語の声19本（加工の基準）")
    readme.append("- `07-script/` … 台本（build9_voices.json）・加工レポート・加工スクリプト")
    readme.append("- `08-stock/` … 今回は使わない元音声4本（他作の戦闘ボイス用に温存）")
    readme.append("")
    readme.append("## 加工の内容")
    readme.append("")
    for who, cfg in SCRIPT["chains"].items():
        readme.append("- **%s**: %s" % (who, cfg["desc"]))
        readme.append("  - pitch %s〜%s / tempo %s / formant=%s / EQ `%s`" % (cfg["pitch_min"], cfg["pitch_max"], cfg["tempo"], cfg["formant"], cfg["filters"]))
        readme.append("  - 喋っている部分の RMS を %s dBFS に。ピークは -1.5 dBFS 以下（リミッター）。24kHz モノラル 40kbps mp3" % cfg["target_rms"])
    readme.append("")
    readme.append("## 実測（1.0.0 との比較）")
    readme.append("")
    ref = REPORT["reference"]
    readme.append("| キャラ | 1.0.0 の F0 中央値 | 加工後 | 1.0.0 の明るさ（重心） | 加工後 |")
    readme.append("|---|---|---|---|---|")
    for who in ("usagiro", "pokomaru"):
        rows = [r for r in REPORT["lines"] if r["who"] == who]
        f = sorted(r["f0_hz"] for r in rows)
        c = sorted(r["centroid_hz"] for r in rows)
        med = lambda xs: xs[len(xs) // 2] if len(xs) % 2 else (xs[len(xs) // 2 - 1] + xs[len(xs) // 2]) / 2
        readme.append("| %s | %.0f Hz | %.0f Hz | %.0f Hz | %.0f Hz |" % (who, ref[who]["f0_hz"], med(f), ref[who]["centroid_hz"], med(c)))
    readme.append("")
    readme.append("## 振り分け")
    readme.append("")
    readme.append("| 元音声 | セリフ | キャラ | 状況 | ピッチ | できあがり F0 | 長さ | ファイル |")
    readme.append("|---|---|---|---|---|---|---|---|")
    for who in ("usagiro", "pokomaru"):
        for line in SCRIPT[who]["lines"]:
            key = "%s-%s" % (who, line["key"])
            row = lines.get("assets/voices/ja/%s.mp3" % key, {})
            readme.append(
                "| %s | %s | %s | %s | %.2f | %.0f Hz | %.2fs | `%s.mp3` |"
                % (line["source"], line["text"], who, line.get("situation", ""), row.get("pitch", 0), row.get("f0_hz", 0), row.get("duration", 0), key)
            )
    readme.append("")
    readme.append("## 今回は使わない元音声（`08-stock/`）")
    readme.append("")
    for item in SCRIPT.get("stock", []):
        readme.append("- `%s` 「%s」 … %s" % (item["id"], item["text"], item["use"]))
    readme.append("")
    readme.append("## 使い方（アプリ側）")
    readme.append("")
    readme.append("- 台本は `src/voices.js` の `VOICE_SETS_JA`。状況ごとの候補からランダムに選び、直前と同じセリフは避けます。")
    readme.append("- 声は1本ずつ（掛け合いキュー）。タップの声はその場で鳴らし、前のセリフの終わりは待ちません。")
    readme.append("- 吹き出しの文字は、声が実際に鳴り始めた瞬間に出します（文字だけ先に出ません）。")
    readme.append("- 設定の「ボイス」OFF では鳴りません。")
    readme.append("")
    readme.append("## 再生成")
    readme.append("")
    readme.append("    python3 tools/build9_voices.py      # 元音声 → assets/voices/ja/（実測レポートも更新）")
    readme.append("    python3 tools/build9_voices_pack.py # この ZIP")
    readme.append("")
    readme_text = "\n".join(readme) + "\n"

    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("README.md", readme_text)
        for line in SCRIPT["usagiro"]["lines"]:
            src = ROOT / SCRIPT["usagiro"]["source_dir"] / line["source"]
            z.write(src, "01-usagiro-src/" + src.name)
        for line in SCRIPT["pokomaru"]["lines"]:
            src = ROOT / SCRIPT["pokomaru"]["source_dir"] / line["source"]
            z.write(src, "02-pokomaru-src/" + src.name)
        for row in REPORT["lines"]:
            folder = "03-usagiro" if row["who"] == "usagiro" else "04-pokomaru"
            z.write(ROOT / row["file"], "%s/%s.mp3" % (folder, "%s-%s" % (row["who"], row["key"])))
        for f in sorted((ROOT / "assets" / "voices" / "en").glob("*.mp3")):
            z.write(f, "05-existing-en/" + f.name)
        for name in OLD_JA:
            path = ROOT / "assets" / "voices" / "ja" / name
            if path.exists():
                z.write(path, "06-reference-ja/" + name)
        for f in ("tools/build9_voices.json", "tools/build9-voices-report.json", "tools/build9_voices.py", "tools/voice_stats.py"):
            z.write(ROOT / f, "07-script/" + pathlib.Path(f).name)
        for item in SCRIPT.get("stock", []):
            src = ROOT / "assets" / "voices-src" / "build9" / (item["id"] + ".mp3")
            if src.exists():
                z.write(src, "08-stock/" + src.name)
    print(out, "%.2f MB" % (out.stat().st_size / 1024 / 1024))


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Build 8 のボイスパック（ZIP）を作る。

  python3 tools/build8_voices_pack.py ../../downloads/kachi-kachi-catch-voices-pack-2026-12-10.zip

中身:
  01-original/      … トモアキさんが送った元音声（ファイル名はそのまま）
  02-usagiro/       … ウサギロー用に加工した声
  03-pokomaru/      … ポコ丸用に加工した声
  04-existing-en/   … これまでの英語の声
  05-existing-ja/   … これまでの日本語の声（旧 edge-tts。Build 8 の台本では使わない）
  06-script/        … 台本・加工レポート・加工スクリプト
  README.md         … 振り分け表と加工内容
"""
import json
import pathlib
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCRIPT = json.loads((ROOT / "tools" / "build8_voices.json").read_text(encoding="utf-8"))
REPORT = json.loads((ROOT / "tools" / "build8-voices-report.json").read_text(encoding="utf-8"))

OLD_JA = (
    ["usagiro-%s%d.mp3" % (key, i) for key in ("start", "tap", "clear", "fail") for i in (1, 2)]
    + ["pokomaru-taunt0.mp3"]
    + ["pokomaru-%s%d.mp3" % (key, i) for key in ("taunt", "panic") for i in (1, 2, 3)]
    + ["pokomaru-%s%d.mp3" % (key, i) for key in ("caught", "escape") for i in (1, 2)]
)


def situation_label(who, key):
    for name, keys in SCRIPT["situations"][who].items():
        if key in keys:
            return {
                "start": "ゲーム開始",
                "tap": "木槌で叩く",
                "hint": "ヒント",
                "clear": "捕獲・勝利",
                "fail": "失敗（逃げられた）",
                "taunt": "挑発",
                "panic": "追い詰められ",
                "caught": "捕まった",
                "escape": "逃げ切った",
            }[name]
    return ""


def main():
    out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "downloads" / "kachi-kachi-catch-voices-pack-2026-12-10.zip")
    out.parent.mkdir(parents=True, exist_ok=True)
    rows = []
    for line in SCRIPT["lines"]:
        for role in line["roles"]:
            rows.append((line, role))

    readme = []
    readme.append("# Kachi Kachi Catch ボイスパック（2026-12-10 / Build 8）")
    readme.append("")
    readme.append("トモアキさんが用意した元音声39本を、セリフの意味ごとにウサギロー／ポコ丸へ振り分け、")
    readme.append("ffmpeg でキャラの声質に整えたものです。アプリ（Build 8）では状況ごとに候補からランダムに1本鳴ります。")
    readme.append("")
    readme.append("## フォルダ")
    readme.append("")
    readme.append("- `01-original/` … 送られたままの元音声39本（うち3本は他のファイルと同一の中身）")
    readme.append("- `02-usagiro/` … ウサギロー用に加工した声（%d本）" % sum(1 for r in REPORT if r["who"] == "usagiro"))
    readme.append("- `03-pokomaru/` … ポコ丸用に加工した声（%d本）" % sum(1 for r in REPORT if r["who"] == "pokomaru"))
    readme.append("- `04-existing-en/` … これまでの英語の声19本（そのまま）")
    readme.append("- `05-existing-ja/` … これまでの日本語の声19本（旧 edge-tts。Build 8 の台本では使いません）")
    readme.append("- `06-script/` … 台本（build8_voices.json）・加工レポート・加工スクリプト")
    readme.append("")
    readme.append("## 加工の内容（キャラごとに固定）")
    readme.append("")
    for who, cfg in SCRIPT["chains"].items():
        readme.append("- **%s**: %s" % (who, cfg["desc"]))
        readme.append("  - pitch %s / tempo %s / EQ `%s`" % (cfg["pitch"], cfg["tempo"], cfg["filters"]))
        readme.append("  - 喋っている部分の RMS を %s dBFS に。/ ピークは -1.5 dBFS 以下。/ 24kHz モノラル 40kbps mp3" % cfg["target_rms"])
    readme.append("")
    readme.append("## 振り分け")
    readme.append("")
    readme.append("| 元音声 | セリフ | キャラ | 状況 | ファイル |")
    readme.append("|---|---|---|---|---|")
    for i, (line, role) in enumerate(rows):
        readme.append(
            "| %s %s | %s | %s | %s | `%s-%s.mp3` |"
            % (i + 1, line["id"], line["text"], role["who"], situation_label(role["who"], role["key"]), role["who"], role["key"])
        )
    readme.append("")
    readme.append("## 同じ中身のファイル")
    readme.append("")
    for line in SCRIPT["lines"]:
        if not line["roles"]:
            readme.append("- `%s` （%s）… %s と同じ音源なので、加工は1本だけにしています。" % (line["id"], line["text"], line.get("duplicateOf", "")))
    readme.append("")
    readme.append("## 使い方（アプリ側）")
    readme.append("")
    readme.append("- 台本は `src/voices.js` の `VOICE_SETS_JA`。状況ごとの候補からランダムに選び、直前と同じセリフは避けます。")
    readme.append("- 声は1本ずつ（掛け合いキュー）。決着（捕獲・敗北）とヒントの声は、鳴っている途中のセリフより優先します。")
    readme.append("- 設定の「ボイス」OFF では鳴りません。")
    readme.append("")
    readme.append("## 再生成")
    readme.append("")
    readme.append("    python3 tools/build8_voices.py      # 元音声 → assets/voices/ja/")
    readme.append("    python3 tools/build8_voices_pack.py # この ZIP")
    readme.append("")
    (ROOT / "tmp").mkdir(exist_ok=True)
    readme_text = "\n".join(readme) + "\n"

    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("README.md", readme_text)
        # 元音声（ファイル名は送られたまま）
        for line in SCRIPT["lines"]:
            src = ROOT / SCRIPT["source_dir"] / (line["id"] + ".mp3")
            z.write(src, "01-original/" + src.name)
        # 加工後
        for row in REPORT:
            z.write(ROOT / row["file"], "%s/%s.mp3" % ("02-usagiro" if row["who"] == "usagiro" else "03-pokomaru", "%s-%s" % (row["who"], row["key"])))
        for f in sorted((ROOT / "assets" / "voices" / "en").glob("*.mp3")):
            z.write(f, "04-existing-en/" + f.name)
        # 日本語の旧ボイス（edge-tts の19本）だけ。Build 8 の書き下ろしは 02/03 に入れている
        for name in OLD_JA:
            z.write(ROOT / "assets" / "voices" / "ja" / name, "05-existing-ja/" + name)
        for f in ("tools/build8_voices.json", "tools/build8-voices-report.json", "tools/build8_voices.py"):
            z.write(ROOT / f, "06-script/" + pathlib.Path(f).name)
    print(out, "%.2f MB" % (out.stat().st_size / 1024 / 1024))


if __name__ == "__main__":
    main()

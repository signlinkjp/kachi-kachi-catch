#!/usr/bin/env python3
"""Build 10 のボイスパック（ZIP）を作る。

  python3 tools/build10_voices_pack.py /workspace/downloads/kachi-kachi-catch-voices-pack-2026-12-11.zip

中身:
  01-voices-ja/       … 新しい日本語の声62本（アプリに入っているものと同じ）
  02-voices-en/       … 英語の声19本（従来のまま）
  03-script/          … 台本（voices.json）・実測レポート・生成スクリプト
  04-reference-1.0.0/ … 配信中 1.0.0 の日本語の声19本（比べる基準。作り直す前のもの）
  05-before-build9/   … 昨日の Build 9 の声43本（ffmpeg で高さだけ寄せたもの。聴き比べ用）
  README.md           … 設定・1.0.0 との一致・状況ごとの振り分け表
"""
import json
import pathlib
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
SCRIPT = json.loads((ROOT / "tools" / "voices.json").read_text(encoding="utf-8"))
REPORT = json.loads((ROOT / "tools" / "build10-voices-report.json").read_text(encoding="utf-8"))
REF_DIR = pathlib.Path("/workspace/artifacts/kachi-voices-b10/reference-1.0.0")
OLD_PACK = pathlib.Path("/workspace/downloads/kachi-kachi-catch-voices-pack-2026-12-10.zip")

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


def median(xs):
    xs = sorted(xs)
    m = len(xs) // 2
    return xs[m] if len(xs) % 2 else (xs[m - 1] + xs[m]) / 2


def readme_text():
    rows = {"%s-%s" % (r["who"], r["key"]): r for r in REPORT["lines"]}
    ref = SCRIPT["reference_1_0_0"]
    cmp = REPORT["reference_compare"]
    total = len(REPORT["lines"])
    out = []
    out.append("# Kachi Kachi Catch ボイスパック（2026-12-11 / Build 10）")
    out.append("")
    out.append("昨日の zip のセリフを、**すべて配信中 1.0.0 と同じ声質**（同じ `edge-tts` の声・ピッチ・速度）で")
    out.append("作り直したものです。状況（開始・タップ・正解・失敗・ヒント・挑発・ピンチ・捕獲・逃走）ごとに")
    out.append("候補を複数持ち、鳴らすたびにランダムで1本選びます（直前と同じセリフは避ける）。")
    out.append("")
    out.append("## フォルダ")
    out.append("")
    out.append("- `01-voices-ja/` … 新しい日本語の声 **%d本**（アプリに入っているものと同じ）" % total)
    out.append("- `02-voices-en/` … 英語の声19本（従来のまま）")
    out.append("- `03-script/` … 台本（`voices.json`）・実測レポート（`build10-voices-report.json`）・生成スクリプト")
    out.append("- `04-reference-1.0.0/` … 配信中 1.0.0 の日本語の声19本（作り直す前のもの。聴き比べの基準）")
    out.append("- `05-before-build9/` … 昨日の Build 9 の声43本（ffmpeg で高さだけ寄せたもの。聴き比べ用）")
    out.append("")
    out.append("聴き比べは、同じセリフの `04-reference-1.0.0/`（配信中）と `01-voices-ja/`（新）を並べると分かりやすいです。")
    out.append("")
    out.append("## 声の設定（1.0.0 と同じ）")
    out.append("")
    out.append("| キャラ | 声（edge-tts） | ピッチ | 速度 | 本数 |")
    out.append("|---|---|---|---|---|")
    for who in ("usagiro", "pokomaru"):
        cfg = SCRIPT["voices"]["ja"][who]
        n = len(SCRIPT["lines"]["ja"][who])
        out.append("| %s | `%s` | %s | %s | %d |" % (who, cfg["voice"], cfg["pitch"], cfg["rate"], n))
    out.append("")
    out.append("音声は 24kHz モノラル 32kbps の mp3（1.0.0 と同じ書き出し。頭と語尾の余分な無音だけ切る）。")
    out.append("")
    out.append("## 1.0.0 と同じ声であることの確認（実測）")
    out.append("")
    out.append("1.0.0 の19本を作り直し、**配信中の音と波形を突き合わせ**ました。")
    out.append("")
    out.append("| キャラ | 突き合わせ | 波形の相関（最低） | 長さの差（最大） | F0 中央値（1.0.0 → 新） |")
    out.append("|---|---|---|---|---|")
    for who in ("usagiro", "pokomaru"):
        sub = [c for c in cmp if c["file"].split("/")[-1].startswith(who)]
        new = [r["f0_hz"] for r in REPORT["lines"] if r["who"] == who and r["key"] in ref[who]["keys"]]
        out.append(
            "| %s | %d本 | %.5f | %.3f秒 | %.0fHz → %.0fHz |"
            % (who, len(sub), min(c["corr_vs_1_0_0"] for c in sub), max(abs(c["duration_delta_s"]) for c in sub),
               ref[who]["f0_hz"], median(new))
        )
    out.append("")
    out.append("## 状況ごとの振り分け（%d本すべてがどこかで鳴る）" % total)
    out.append("")
    for who in ("usagiro", "pokomaru"):
        out.append("### %s" % who)
        out.append("")
        out.append("| 状況 | セリフ | ファイル | 由来 | 長さ |")
        out.append("|---|---|---|---|---|")
        for situation, keys in SCRIPT["situations"]["ja"][who].items():
            for key in keys:
                row = rows["%s-%s" % (who, key)]
                origin = "1.0.0" if key in ref[who]["keys"] else "書き下ろし"
                file = "%s-%s.mp3" % (who, key)
                out.append("| %s | %s | `%s` | %s | %.2fs |"
                           % (LABEL.get(situation, situation), row["text"], file, origin, row["duration"]))
        out.append("")
    out.append("## アプリ側の鳴らし方")
    out.append("")
    out.append("- 台本は `src/voices.js` の `VOICE_SETS_JA`（`tools/voices.json` の situations と同じ）。")
    out.append("- 状況ごとの候補からランダムに1本。直前と同じセリフは避けます。")
    out.append("- 声は1本ずつ（掛け合いキュー）。タップの声はその場で鳴らし、前のセリフの終わりは待ちません。")
    out.append("- 吹き出しの文字は、声が実際に鳴り始めた瞬間に出します（文字だけ先に出ません）。")
    out.append("- 設定の「ボイス」OFF では鳴りません。")
    out.append("")
    out.append("## 再生成")
    out.append("")
    out.append("    python3 tools/build10_voices.py       # 台本 → assets/voices/ja/（実測レポートも更新）")
    out.append("    python3 tools/gen_voices.py           # 台本 → assets/voices/{ja,en}/（同じ設定で全本）")
    out.append("    python3 tools/build10_voices_pack.py  # この ZIP")
    out.append("")
    return "\n".join(out) + "\n"


def main():
    out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/workspace/downloads/kachi-kachi-catch-voices-pack-2026-12-11.zip")
    out.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("README.md", readme_text())
        for row in REPORT["lines"]:
            z.write(ROOT / row["file"], "01-voices-ja/%s-%s.mp3" % (row["who"], row["key"]))
        for f in sorted((ROOT / "assets" / "voices" / "en").glob("*.mp3")):
            z.write(f, "02-voices-en/" + f.name)
        for f in ("tools/voices.json", "tools/build10-voices-report.json", "tools/gen_voices.py",
                  "tools/build10_voices.py", "tools/voice_stats.py"):
            z.write(ROOT / f, "03-script/" + pathlib.Path(f).name)
        for f in sorted(REF_DIR.glob("*.mp3")):
            z.write(f, "04-reference-1.0.0/" + f.name)
        stats = pathlib.Path("/workspace/artifacts/kachi-voices-b10/reference-stats.json")
        if stats.exists():
            z.write(stats, "04-reference-1.0.0/reference-stats.json")
        if OLD_PACK.exists():
            with zipfile.ZipFile(OLD_PACK) as old:
                for name in old.namelist():
                    if name.startswith(("03-usagiro/", "04-pokomaru/")) and name.endswith(".mp3"):
                        z.writestr("05-before-build9/" + pathlib.Path(name).name, old.read(name))
    print(out, "%.2f MB" % (out.stat().st_size / 1024 / 1024))
    with zipfile.ZipFile(out) as z:
        for i in z.infolist():
            if not i.filename.endswith(".mp3"):
                print(" ", i.filename, i.file_size)
        print("  mp3:", sum(1 for i in z.infolist() if i.filename.endswith(".mp3")))


if __name__ == "__main__":
    main()

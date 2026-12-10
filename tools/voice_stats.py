#!/usr/bin/env python3
"""音声ファイルの実測（F0・RMS・ピーク・クリップ数・長さ）。

使い方:
  python3 tools/voice_stats.py <file.mp3> [...]

F0 は「声が出ている区間（フレーム RMS が十分大きいところ）」だけで測り、
その中央値（Hz）を出す。

測り方は2段構え:
  1. 各フレームの自己相関から、周期の候補（山）を全部ひろう
  2. 前のフレームの周期から大きく離れる候補にペナルティをかけて、
     いちばん自然につながる周期の道すじ（動的計画法）を選ぶ
声の高さは急に1オクターブ飛ばないので、これで「2倍音を掴んで
1オクターブ上と報告する」取り違えを防げる。この測り方で
配信中 1.0.0 の声は ウサギロー287〜336Hz・ポコ丸108〜167Hz と、
実際の声どおりに測れる。
"""
import subprocess
import sys

import numpy as np

SR = 24000


def decode(path):
    raw = subprocess.run(
        ["ffmpeg", "-v", "quiet", "-i", str(path), "-f", "f32le", "-ac", "1", "-ar", str(SR), "-"],
        check=True,
        capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype="<f4").astype(np.float64)


def f0_median(x, sr=SR, fmin=80, fmax=900, octave_penalty=0.25):
    win = 960
    hop = 320
    lo = max(2, int(sr / fmax))
    hi = int(sr / fmin)
    if len(x) < win * 2:
        return 0.0
    peak = float(np.max(np.abs(x)))
    gate = max(0.01, peak * 0.12)
    frames = []
    for i in range(0, len(x) - win, hop):
        frame = x[i : i + win]
        if float(np.sqrt(np.mean(frame**2))) < gate:
            continue
        f = frame - np.mean(frame)
        ac = np.correlate(f, f, mode="full")[win - 1 :]
        if ac[0] <= 0:
            continue
        ac = ac / ac[0]
        cands = [
            (k, float(ac[k]))
            for k in range(lo, min(hi, len(ac) - 1))
            if ac[k] > ac[k - 1] and ac[k] >= ac[k + 1] and ac[k] > 0.35
        ]
        if not cands:
            continue
        # 2倍の周期（1オクターブ下）の候補は、短い周期の候補が強ければ捨てる
        cands = [
            (k, a)
            for k, a in cands
            if not any(abs(k * 2 - k2) <= 2 and a2 > a * 0.92 for k2, a2 in cands)
        ]
        frames.append(cands)
    if not frames:
        return 0.0
    prev = {k: a for k, a in frames[0]}
    back = []
    for cands in frames[1:]:
        cur = {}
        bk = {}
        for k, a in cands:
            best_cost, best_prev = -9.0, None
            for pk, pc in prev.items():
                cost = pc - octave_penalty * abs(np.log2(k / pk))
                if cost > best_cost:
                    best_cost, best_prev = cost, pk
            cur[k] = best_cost + a * 0.5
            bk[k] = best_prev
        back.append(bk)
        prev = cur
    k = max(prev, key=prev.get)
    path = [k]
    for bk in reversed(back):
        k = bk.get(k)
        path.append(k if k else path[-1])
    values = [sr / kk for kk in path if kk]
    return round(float(np.median(values)), 1) if values else 0.0


def levels(x, sr=SR):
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


def centroid_hz(x, sr=SR):
    win = 1024
    hop = 512
    freqs = np.fft.rfftfreq(win, 1 / sr)
    mask = freqs > 80
    values = []
    for i in range(0, max(0, len(x) - win), hop):
        frame = x[i : i + win]
        if float(np.sqrt(np.mean(frame**2))) < 0.02:
            continue
        power = np.abs(np.fft.rfft(frame * np.hanning(win))) ** 2
        values.append(float((freqs[mask] * power[mask]).sum() / max(power[mask].sum(), 1e-12)))
    return round(float(np.median(values)), 1) if values else 0.0


def stats(path):
    x = decode(path)
    rms_db, peak_db = levels(x)
    return {
        "duration": len(x) / SR,
        "f0": f0_median(x),
        "centroid": centroid_hz(x),
        "rms_db": rms_db,
        "peak_db": peak_db,
        "clip": int(np.sum(np.abs(x) >= 0.999)),
    }


def main():
    for p in sys.argv[1:]:
        s = stats(p)
        print(
            "%7.2fs  F0 %6.1fHz  centroid %5.0fHz  RMS %6.1fdB  peak %5.1fdB  clip %d  %s"
            % (s["duration"], s["f0"], s["centroid"], s["rms_db"], s["peak_db"], s["clip"], p)
        )


if __name__ == "__main__":
    main()

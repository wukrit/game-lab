# Two shores. 48 bars in 6/8, lilting G major, bell motif G-D-B-A-G.
import subprocess
from pathlib import Path

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

sr = 44100
q = 1 / 3
N = 48 * 6
game = Path(__file__).resolve().parents[1]
rng = np.random.default_rng(481)
audio = np.zeros((int(N * q * sr), 2))


def add(b, note, value, kind, length=2, pan=0):
    if not note:
        return
    start = round((b * q + rng.normal(0, 0.008)) * sr)
    f = 440 * 2 ** ((note - 69) / 12)
    t = np.arange(round(sr * length * q)) / sr
    a = 2 * np.pi * t * f
    end = t[-1] - t
    if kind == "pluck":
        y = 0
        for i, v in enumerate([1, 0.38, 0.24, 0.09, 0.095, 0.045, 0.021, 0.033, 0.016, 0.01], 1):
            y += (
                v
                * np.sin(i * a * (1 + i * i * 0.000033) + rng.normal(0, 0.12))
                * np.exp(-t * (1.48 + 0.8 * i))
            )
        y += rng.normal(0, 0.036, len(t)) * np.exp(-90 * t)
        y *= np.minimum(1, t * 160) * np.minimum(1, end * 16)
    if kind == "pipe":
        ph = (
            a
            + 0.04 * np.sin(t * 31)
            + 0.44 * np.exp(-t * 36)
            + 0.15 * np.sin(t * 32) * np.minimum(1, t * 2.2)
        )
        y = np.sin(ph) + 0.14 * np.sin(2 * ph) + 0.06 * np.sin(ph * 3) + 0.012 * np.sin(ph * 4)
        y += sosfilt(
            butter(2, [1000, 5700], btype="bandpass", fs=sr, output="sos"),
            rng.normal(0, 0.046, len(t)),
        )
        y *= (
            np.minimum(1, t * 13)
            * np.minimum(1, end * 8)
            * (0.96 + 0.04 * np.sin(30 * t))
            * (0.84 + 0.16 * np.exp(-t * 6))
        )
    if kind == "bow":
        y = 0
        for i in range(3):
            ph = a * (1 + (i - 1) * 0.0027) + 0.09 * np.sin(30 * t + i) + rng.uniform(0, 6)
            for j, v in enumerate([1, 0.36, 0.21, 0.13, 0.09, 0.065, 0.034, 0.024, 0.012], 1):
                y += np.sin(ph * j) * v * 0.45
        y *= np.minimum(1, t * 2.5) * np.minimum(1, end * 2.4)
    if kind == "bell":
        y = sum(
            v * np.sin(a * m) * np.exp(-t * k)
            for v, m, k in [(1, 1, 1.55), (0.4, 2.007, 2), (0.26, 3.019, 4), (0.1, 5.28, 5)]
        )
        y *= np.minimum(1, t * 145) * np.minimum(1, end * 4)
    if kind == "drum":
        y = (
            (np.sin(2 * np.pi * 86 * t - 3 * np.exp(-t * 78)) + 0.15 * rng.normal(size=len(t)))
            * np.exp(-15 * t)
            * np.minimum(1, t * 400)
            * np.minimum(1, end * 20)
        )
    audio[(start + np.arange(len(t))) % len(audio)] += (
        y[:, None] * value * rng.uniform(0.86, 1.06) * np.sqrt([1 - pan, 1 + pan])
    )


chords = {
    "G": [43, 50, 55, 59, 62, 67],
    "D": [38, 45, 54, 57, 62, 66],
    "e": [40, 47, 55, 59, 64, 67],
    "C": [36, 43, 52, 55, 60, 64],
    "a": [45, 52, 57, 60, 64, 69],
    "b": [47, 54, 59, 62, 66, 71],
    "s": [38, 45, 55, 57, 62, 67],
}
song = "GDeCGaDG" + "GCebCaDG" + "eCGDeCas" + "GCebCaDG" + "eCGDGaDs" + "GDeCGCDG"
phrases = [
    [(67, 3), (74, 2), (71, 1)],
    [(69, 4), (67, 1), (69, 1)],
    [(71, 3), (76, 2), (74, 1)],
    [(72, 4), (71, 1), (69, 1)],
    [(67, 2), (71, 1), (74, 2), (71, 1)],
    [(69, 3), (64, 2), (67, 1)],
    [(66, 2), (69, 1), (62, 3)],
    [(67, 5), (0, 1)],
    [(71, 2), (74, 1), (79, 3)],
    [(76, 2), (74, 1), (72, 2), (71, 1)],
    [(71, 2), (67, 1), (64, 2), (67, 1)],
    [(66, 4), (62, 2)],
    [(64, 2), (67, 1), (72, 3)],
    [(71, 1), (69, 2), (64, 2), (67, 1)],
    [(69, 2), (71, 1), (69, 2), (66, 1)],
    [(67, 4), (0, 2)],
]
for i, ch in enumerate(song):
    b = i * 6
    c = chords[ch]
    section = i // 8
    order = [[0, 3, 4, 1, 5, 3], [0, 2, 4, 3, 2, 4], [0, 3, 5, 1, 4, 3], [0, 2, 3, 4, 2, 1]][i % 4]
    for j, k in enumerate(order):
        if i in (7, 23, 39, 47) and j > 2:
            continue
        add(
            b + j + 0.046 * (j % 3 == 1),
            c[k],
            [0.31, 0.17, 0.18, 0.22, 0.16, 0.13][j],
            "pluck",
            5,
            -0.39,
        )
        if section in (1, 2, 3, 5) and j in (0, 3):
            for n in range(2, 5):
                add(b + j + 0.028 * n, c[n], 0.043, "pluck", 4, 0.65)
        if section in (2, 3):
            add(b + j, c[k] + 12, 0.056, "pluck", 3, 0.38)
    if i > 2 and i < 47:
        add(b - 0.12, c[0] - 12, 0.13, "bow", 6.85, 0.06)
        add(b, c[2], 0.06, "bow", 6.9, 0.5)
        if section != 4:
            add(b, c[3], 0.04, "bow", 7, 0.31)
    if section in (2, 3, 5) and i < 46:
        add(b, 1, 0.19, "drum", 2)
        add(b + 3, 1, 0.09, "drum", 2)
    m = phrases[i % 16]
    dx = 0
    for n, d in m:
        if section in (1, 2, 3, 5) and i != 47:
            add(b + dx, n, 0.135 if section != 2 else 0.104, "pipe", d + 0.055, 0.18)
            if d >= 3 and i % 3 == 1:
                add(b + dx - 0.21, n + 2, 0.08, "pipe", 0.23, 0.19)
        if section in (0, 4) or i >= 40:
            add(b + dx, n, 0.23 if section != 5 else 0.12, "pluck", d + 2, 0.28)
        if d >= 3 and section != 2:
            add(b + dx, n + 12, 0.057, "bell", 9, 0.18)
        dx += d
for chan in range(2):
    t = np.arange(int(sr * 2.8)) / sr
    ir = sosfilt(butter(2, 3600, fs=sr, output="sos"), rng.normal(size=len(t))) * np.exp(-2.35 * t)
    ir[:1500] = 0
    ir = ir / np.linalg.norm(ir) * 0.32
    wet = fftconvolve(audio[:, chan], ir)
    audio[:, chan] += wet[: len(audio)]
    audio[: len(ir) - 1, chan] += wet[len(audio) :]
audio = np.tanh(audio * 1.15) * 0.5
# Bake attenuation into the file so hardware-volume-only devices get the same mix.
subprocess.run(
    [
        "ffmpeg",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "s16le",
        "-ar",
        str(sr),
        "-ac",
        "2",
        "-i",
        "-",
        "-af",
        "volume=-23dB",
        "-metadata",
        "title=Two Shores",
        "-b:a",
        "112k",
        game / "assets/two-shores.mp3",
    ],
    input=np.int16(audio * 32767).tobytes(),
    check=True,
)

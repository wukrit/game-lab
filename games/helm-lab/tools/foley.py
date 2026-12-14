"""Render the Helm Lab effects bank and cue table. Run from games/helm-lab with NumPy, SciPy, and ffmpeg."""

import subprocess
from pathlib import Path

import numpy as np
import scipy.signal as sig

game = Path(__file__).resolve().parents[1]
rng = np.random.default_rng(55680)
u = rng.uniform
s = 24000


def times(d):
    return np.arange(round(d * s)) / s


def noise(t, lo, hi):
    a = sig.sosfilt(
        sig.butter(2, [lo, hi], fs=s, btype="bandpass", output="sos"), rng.normal(size=len(t))
    )
    return a / np.std(a)


def env(t, r, d):
    return (1 - np.exp(-t / r)) * np.exp(-t / d)


def mode(t, f, d, r=0.0008):
    return np.sin(6.283185 * t * f) * env(t, r, d)


def add(x, y, a, g=1):
    i = round(a * s)
    if i < len(x):
        x[i : i + len(y)] += g * y[: len(x) - i]


def knock(f):
    t = times(0.22)
    return (
        mode(t, f, 0.023)
        + 0.5 * mode(t, 1.86 * f, 0.014)
        + 0.28 * mode(t, 3.22 * f, 0.008)
        + 0.68 * noise(t, 640, 3300) * env(t, 0.00035, 0.004)
        + 0.22 * noise(t, 150, 650) * env(t, 0.001, 0.019)
    )


def metal(f):
    t = times(0.18)
    return (
        0.22 * knock(680)[: len(t)]
        + 0.63 * mode(t, f, 0.021)
        + 0.32 * mode(t, f * 1.45, 0.018)
        + 0.23 * mode(t, f * 2.71, 0.009)
        + 0.4 * noise(t, 900, 3900) * env(t, 0.00045, 0.007)
    )


def water(d, pace, weight):
    t = times(d)
    x = (noise(t, 180, 680) + 0.35 * noise(t, 780, 2700)) * env(t, pace * 0.23, pace)
    for i in range(int(320 * pace) + 25):
        a = rng.exponential(pace * 1.22)
        if a > d - 0.025:
            continue
        f = u(360, 2500) * (1 + min(a / pace, 2) * 0.15)
        b = times(u(0.011, 0.062))
        z = mode(b, f * (1 + b * u(0.5, 3.5)), u(0.002, 0.008), 0.0006)
        add(
            x,
            z + noise(b, 440, 4000) * env(b, 0.0008, 0.005),
            a,
            u(0.1, 0.63) * np.exp(-a / pace * 0.43),
        )
    return x + weight * noise(t, 78, 205) * env(t, 0.006, 0.049)


def reverb(x, send=0.2):
    t = times(0.7)
    h = noise(t, 120, 2200) * np.exp(-t / 0.12)
    h[:480] = 0
    return x + sig.fftconvolve(x, h / np.linalg.norm(h))[: len(x)] * send


def swell(t, n):
    return np.interp(t, np.linspace(0, t[-1], n), u(0.42, 1.22, n))


chunks = []
cues = {}


def save(name, x, db, peak=0.26, loop=False):
    # Retain guard bands around each cue for codec delay.
    start = sum(map(len, chunks)) / s
    x = x.copy()
    n = min(len(x) // 3, 2400 if loop else 310)
    x[-n:] *= np.linspace(1, 0, n)
    if loop:
        x[:n] *= np.linspace(0, 1, n)
    if loop:
        x[n : 2 * n] = x[n : 2 * n] * np.sin(np.linspace(0, np.pi / 2, n)) + x[
            -2 * n : -n
        ] * np.cos(np.linspace(0, np.pi / 2, n))
        x[-2 * n : -n] = x[n : 2 * n]
    x *= min(10 ** (db / 20) / np.std(x), peak / max(abs(x)))
    print(name, round(20 * np.log10(np.std(x)), 2), round(max(abs(x)), 3))
    cues[name] = [round(start, 5), len(x) / s]
    chunks.extend([np.zeros(1680), x, np.zeros(2160)])


for i in range(3):
    x = knock(u(485, 590))
    add(x, metal(u(1010, 1190)), 0.009, 0.39)
    save("tick" + str(i), reverb(x), -49, 0.085)
for name, f in [("lock", 360), ("release", 254), ("clunk", 155)]:
    x = knock(f)
    add(x, metal(932), 0.022, 0.54)
    add(x, knock(f * 1.28), 0.047, 0.55)
    save(name, reverb(x), -46 if f > 200 else -41, 0.11)
for i in range(3):
    x = water(0.88, 0.177, 1.22)
    add(x, knock(u(238, 284)), 0.025, 0.52)
    add(x, water(0.42, 0.074, 0), u(0.31, 0.41), 0.29)
    save("oar" + str(i), x, -46, 0.088)
for i in range(2):
    save("surf" + str(i), water(1.3, 0.28, 2.5), -39, 0.133)
    save(
        "plume" + str(i),
        water(1.12, 0.16, 2) + np.pad(water(0.94, 0.195, 0), [4320, 0]) * 0.68,
        -40,
        0.14,
    )
x = times(1.7) * 0
for i in range(10):
    add(x, metal(u(720, 1360)), i * 0.038 + u(0, 0.015), u(0.4, 1.18))
add(x, knock(156), 0, 1.3)
add(x, water(1.25, 0.255, 1.74), 0.32)
save("anchor", reverb(x), -37, 0.17)
for i in range(3):
    t = times(1.75)
    x = (
        noise(t, 52, 161) * env(t, 0.006, 0.166)
        + 0.73 * noise(t, 150, 490) * env(t, 0.001, 0.069)
        + 0.42 * noise(t, 520, 2600) * env(t, 0.0006, 0.021)
    )
    for a in [0.058, 0.12, 0.227, 0.39]:
        add(x, noise(t, 48, 290) * env(t, 0.027, 0.187), a, u(0.13, 0.32))
    save("boom" + str(i), reverb(np.tanh(x), 0.51), -33, 0.24)
for i in range(2):
    x = knock(u(120, 165))
    t = times(0.1)
    for a in sorted(u(0, 0.146, 14) ** 1.6 * 2.4):
        add(x, noise(t, 550, u(1540, 3970)) * env(t, 0.0006, 0.01), a, u(0.12, 0.42))
        add(x, knock(u(270, 491)), a, 0.25)
    save("crack" + str(i), reverb(x, 0.37), -36, 0.17)
t = times(3.6)
x = (
    mode(t, 196, 0.82, 0.005) * 0.36
    + mode(t, 392, 0.68, 0.003)
    + 0.33 * mode(t, 393.24, 0.54, 0.007)
    + 0.37 * mode(t, 469, 0.31)
    + 0.28 * mode(t, 588, 0.41)
    + 0.52 * mode(t, 784.9, 0.43)
    + 0.19 * mode(t, 1061, 0.145)
    + 0.12 * mode(t, 1594, 0.12)
    + 0.081 * mode(t, 2102, 0.068)
)
add(x, knock(532), 0, 0.35)
save("bell", reverb(x, 0.39), -37, 0.135)
for i in range(2):
    t = times(4.4)
    x = noise(t, 64, 380) * env(t, 0.022, 0.29)
    for a in [0, 0.23, 0.56, 1.14, 1.6]:
        add(x, noise(t, 36, u(104, 181)) * env(t, u(0.07, 0.24), 0.62), a, 1 - a * 0.38)
    save("roll" + str(i), reverb(x, 0.46), -37, 0.155)
t = times(11)
x = noise(t, 490, 3480) * swell(t, 17) + 0.65 * noise(t, 201, 730) * swell(t, 22)
for i in range(480):
    a = u(0, 11)
    add(x, knock(u(420, 1260)), a, u(0.2, 2.4))
save("rain", x, -46, loop=True)
t = times(13)
x = (
    noise(t, 102, 354) * swell(t, 12)
    + 0.49 * noise(t, 390, 870) * swell(t, 17)
    + 0.19 * noise(t, 1100, 2180) * swell(t, 8)
)
save("wind", x, -53, loop=True)
t = times(17)
x = noise(t, 66, 391) * swell(t, 17) + 0.33 * noise(t, 510, 2500) * swell(t, 24)
for i in range(76):
    add(x, water(1.35, u(0.12, 0.31), u(0.19, 0.88)), u(0, 17), u(0.14, 1.43))
save("ocean", x, -48, loop=True)
# Encode with headroom for the quieter passages, then attenuate on playback.
subprocess.run(
    [
        "ffmpeg",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "f32le",
        "-ar",
        str(s),
        "-ac",
        "1",
        "-i",
        "-",
        "-b:a",
        "96k",
        game / "assets/foley.mp3",
    ],
    input=(np.concatenate(chunks) * 3.5).astype("float32").tobytes(),
    check=True,
)
with (game / "src/foley.ts").open("w") as out:
    out.write(
        "// Offsets and lengths in seconds, including 70 ms of codec padding before each cue.\n"
    )
    out.write("export const cues = {\n")
    for name, timing in cues.items():
        out.write(f"  {name}: {timing},\n")
    out.write("} as const\n")

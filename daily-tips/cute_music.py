"""Original, copyright-free cute background loop (glockenspiel + soft pluck + bass + shaker) and pop/ding SFX."""
import math
import wave
import numpy as np

SR = 44100
NOTE = {n: i for i, n in enumerate(["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"])}


def hz(name, octave):
    return 440.0 * 2 ** ((NOTE[name] + 12 * (octave + 1) - 69) / 12)


def env(n, attack, decay):
    t = np.arange(n) / SR
    e = np.exp(-t / decay)
    a = max(1, int(attack * SR))
    e[:a] *= np.linspace(0, 1, a)
    return e


def bell(f, dur, vol):
    n = int(dur * SR); t = np.arange(n) / SR
    s = np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-t / 0.12) + 0.15 * np.sin(2 * np.pi * f * 5.4 * t) * np.exp(-t / 0.05)
    return vol * s * env(n, 0.003, 0.45)


def pluck(f, dur, vol):
    n = int(dur * SR); t = np.arange(n) / SR
    s = sum((1 / k) * np.sin(2 * np.pi * f * k * t) * np.exp(-t * (2.5 + 2.2 * k)) for k in range(1, 7))
    return vol * s * env(n, 0.004, 10)


def bass(f, dur, vol):
    n = int(dur * SR); t = np.arange(n) / SR
    return vol * (np.sin(2 * np.pi * f * t) + 0.2 * np.sin(4 * np.pi * f * t)) * env(n, 0.01, 0.35)


def add(buf, x, at):
    i = int(at * SR)
    if i >= len(buf):
        return
    j = min(len(buf), i + len(x))
    buf[i:j] += x[: j - i]


CHORDS = [("C", ["C", "E", "G"]), ("G", ["G", "B", "D"]), ("A", ["A", "C", "E"]), ("F", ["F", "A", "C"])]
PENTA = ["C", "D", "E", "G", "A"]


def music(seconds, seed=1, bpm=112):
    rng = np.random.default_rng(seed)
    beat = 60 / bpm
    buf = np.zeros(int((seconds + 2) * SR))
    bar = 0
    t = 0.0
    idx = rng.integers(0, len(PENTA))
    while t < seconds:
        root, tones = CHORDS[bar % 4]
        add(buf, bass(hz(root, 2), beat * 1.8, 0.30), t)
        add(buf, bass(hz(root, 2), beat * 1.8, 0.22), t + 2 * beat)
        for b in (0, 1.5, 2, 3):  # bouncy ukulele-like strum
            for k, tone in enumerate(tones):
                add(buf, pluck(hz(tone, 4), beat * 1.6, 0.10), t + b * beat + k * 0.012)
        for e in range(8):  # glockenspiel: chord tones on strong 8ths, pentatonic walk otherwise
            if rng.random() < (0.15 if e % 2 else 0.05):
                continue
            if e % 4 == 0:
                name = tones[rng.integers(0, 3)]
            else:
                idx = int(np.clip(idx + rng.choice([-1, 1, 1, 2, -2]), 0, len(PENTA) - 1))
                name = PENTA[idx]
            add(buf, bell(hz(name, 6 if rng.random() < .8 else 5), beat * 1.2, 0.16), t + e * beat / 2)
        for e in range(8):  # soft shaker
            n = int(0.05 * SR)
            noise = rng.standard_normal(n)
            noise = np.diff(noise, prepend=0) * env(n, 0.002, 0.018)
            add(buf, noise * (0.035 if e % 2 else 0.02), t + e * beat / 2)
        t += 4 * beat
        bar += 1
    buf = buf[: int(seconds * SR)]
    fade = int(1.2 * SR)
    buf[-fade:] *= np.linspace(1, 0, fade)
    buf[: int(0.3 * SR)] *= np.linspace(0, 1, int(0.3 * SR))
    return buf / (np.max(np.abs(buf)) + 1e-9) * 0.8


def pop():
    n = int(0.12 * SR); t = np.arange(n) / SR
    f = 900 * np.exp(-t * 18) + 380
    return 0.5 * np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.002, 0.04)


def ding():
    return 0.45 * (bell(hz("E", 6), 0.9, 1) + 0.6 * bell(hz("B", 6), 0.9, 1)) / 1.6


def write_wav(path, mono):
    st = np.clip(mono, -1, 1)
    data = (np.stack([st, st], 1) * 32767).astype(np.int16)
    with wave.open(path, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(data.tobytes())


if __name__ == "__main__":
    import sys
    write_wav(sys.argv[1] if len(sys.argv) > 1 else "cute_loop.wav", music(30, seed=int(sys.argv[2]) if len(sys.argv) > 2 else 1))

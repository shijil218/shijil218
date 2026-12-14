"""Make one ~30 s Malayalam computer-tip Reel (1080x1920) for Kannur Computers.

  python make_tip.py <tip_id> <out.mp4> [--voice ml-IN-SobhanaNeural] [--num N] [--preview t1,t2,...]
Needs: ffmpeg, edge-tts (network access to speech.platform.bing.com), Noto Sans Malayalam, Pillow with raqm.
"""
import argparse, json, math, os, re, subprocess, sys, tempfile
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "promo"))
import make_promo as mp  # noqa: E402
from make_promo import W, H, WHITE, ACCENT, CYAN, MUTED, NAVY, LAT_B, LAT, text_img, ease, place, appear, overlay, scene_alpha, font  # noqa: E402
import cute_music as cm  # noqa: E402

FPS = 30
PINK = (255, 138, 190)
MINT = (110, 230, 190)
GAP = 0.35
LEAD = 0.5
MAX_LEN = 30.0


# ---------------- audio ----------------
def tts(text, path, voice, rate):
    env = dict(os.environ, SSL_CERT_FILE="/root/.ccr/ca-bundle.crt") if os.path.exists("/root/.ccr/ca-bundle.crt") else dict(os.environ)
    cmd = ["edge-tts", "--voice", voice, f"--rate={rate:+d}%", "--text", text, "--write-media", path]
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    if proxy:
        cmd[1:1] = ["--proxy", proxy]
    for _ in range(3):
        if subprocess.run(cmd, env=env, capture_output=True).returncode == 0 and os.path.getsize(path) > 0:
            return
    sys.exit(f"Text-to-speech failed for: {text[:40]}...")


def dur(path):
    return float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path]))


def build_audio(tip, cta, voice, work):
    texts = [tip["hook"]] + [s["voice"] for s in tip["steps"]] + [cta]
    for rate in (0, 8, 15, 22):
        files, ds = [], []
        for i, tx in enumerate(texts):
            f = os.path.join(work, f"seg{i}_{rate}.mp3"); tts(tx, f, voice, rate); files.append(f); ds.append(dur(f))
        total = LEAD + sum(ds) + GAP * (len(ds) - 1) + 0.9
        if total <= MAX_LEN:
            break
    starts, t = [], LEAD
    for d in ds:
        starts.append(t); t += d + GAP
    total = round(starts[-1] + ds[-1] + 0.9, 2)
    sr = cm.SR
    voice_buf = np.zeros(int((total + 1) * sr))
    for f, st in zip(files, starts):
        raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", f, "-f", "f32le", "-ac", "1", "-ar", str(sr), "-"])
        cm.add(voice_buf, np.frombuffer(raw, np.float32).copy(), st)
    voice_buf = voice_buf[: int(total * sr)]
    voice_buf /= max(1e-6, np.max(np.abs(voice_buf))) / 0.95
    music = cm.music(total, seed=sum(map(ord, tip["id"])))
    # duck music under the voice
    env_v = np.convolve(np.abs(voice_buf), np.ones(2205) / 2205, mode="same")
    duck = np.where(env_v > 0.02, 0.10, 0.28)
    duck = np.convolve(duck, np.ones(8820) / 8820, mode="same")
    sfx = np.zeros_like(voice_buf)
    cm.add(sfx, cm.ding(), 0.05)
    for st in starts[1:4]:
        cm.add(sfx, cm.pop(), max(0, st - 0.15))
    cm.add(sfx, cm.ding(), starts[4] - 0.1)
    mix = voice_buf + music[: len(voice_buf)] * duck + sfx * 0.35
    mix /= max(1.0, np.max(np.abs(mix)) / 0.97)
    wav = os.path.join(work, "mix.wav")
    cm.write_wav(wav, mix)
    return wav, starts, ds, total


# ---------------- visuals ----------------
def keyline(text, size, color):
    """Render text where [Key] parts become keycaps."""
    parts = re.split(r"(\[[^\]]+\])", text)
    ims = []
    for p in parts:
        if not p:
            continue
        if p.startswith("["):
            k = p[1:-1]
            f = font(LAT_B, int(size * .85)); tw = f.getlength(k)
            w, h = int(tw + size * .9), int(size * 1.45)
            im = Image.new("RGBA", (w + 8, h + 12), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
            d.rounded_rectangle((4, 10, w + 4, h + 10), radius=14, fill=(170, 180, 205, 255))
            d.rounded_rectangle((4, 2, w + 4, h + 2), radius=14, fill=(255, 255, 255, 255))
            d.text((4 + w / 2, 2 + h / 2), k, font=f, fill=NAVY, anchor="mm")
            ims.append(im)
        else:
            ims.append(text_img(p, LAT_B, size, color, 2000))
    wsum = sum(i.width for i in ims) + 6 * (len(ims) - 1)
    hmax = max(i.height for i in ims)
    out = Image.new("RGBA", (wsum, hmax), (0, 0, 0, 0)); x = 0
    for i in ims:
        out.alpha_composite(i, (x, (hmax - i.height) // 2)); x += i.width + 6
    if out.width > 800:
        r = 800 / out.width; out = out.resize((800, int(out.height * r)), Image.LANCZOS)
    return out


def mascot(d, cx, cy, s, a, t, happy=False):
    """Cute laptop character: screen face with blinking eyes, rosy cheeks and a smile."""
    bob = math.sin(t * 4) * s * .04
    cy += bob
    sw, sh = s * 1.3, s * .9
    d.rounded_rectangle((cx - sw / 2, cy - sh / 2, cx + sw / 2, cy + sh / 2), radius=int(s * .14), fill=(235, 242, 255, a), outline=CYAN + (a,), width=max(4, int(s * .05)))
    d.rounded_rectangle((cx - sw * .62, cy + sh / 2 - 4, cx + sw * .62, cy + sh / 2 + s * .14), radius=int(s * .06), fill=(200, 212, 235, a))
    blink = (t % 3.2) < 0.12
    ex = s * .22; ey = cy - s * .08; er = s * .075
    for sx in (-1, 1):
        x = cx + sx * ex
        if blink or happy:
            d.arc((x - er, ey - er * .6, x + er, ey + er * 1.2), 200, 340, fill=NAVY + (a,), width=max(3, int(s * .03)))
        else:
            d.ellipse((x - er, ey - er, x + er, ey + er), fill=NAVY + (a,))
            d.ellipse((x - er * .2, ey - er * .65, x + er * .35, ey - er * .1), fill=WHITE + (a,))
        d.ellipse((x + sx * s * .06 - s * .07, ey + s * .1, x + sx * s * .06 + s * .07, ey + s * .17), fill=PINK + (int(a * .8),))
    mw = s * (.2 if happy else .14)
    d.arc((cx - mw, cy - s * .02, cx + mw, cy + s * .2), 20, 160, fill=NAVY + (a,), width=max(3, int(s * .035)))


def sparkle(d, cx, cy, r, a, t, col=ACCENT):
    k = .6 + .4 * math.sin(t * 6)
    r *= k
    d.polygon([(cx, cy - r), (cx + r * .25, cy - r * .25), (cx + r, cy), (cx + r * .25, cy + r * .25), (cx, cy + r), (cx - r * .25, cy + r * .25), (cx - r, cy), (cx - r * .25, cy - r * .25)], fill=col + (a,))


def build_assets(tip, num):
    A = {
        "pill": text_img(f"COMPUTER TIP #{num}", LAT_B, 46, NAVY),
        "pill_ml": text_img("ഇന്നത്തെ ടിപ്പ്", LAT_B, 46, WHITE),
        "title_ml": text_img(tip["title_ml"], LAT_B, 84, WHITE, 960),
        "title_en": text_img(tip["title_en"], LAT_B, 50, CYAN, 960),
        "small_title": text_img(tip["title_ml"], LAT_B, 56, WHITE, 900),
        "steps": [(text_img(s["ml"], LAT_B, 52, WHITE, 760), keyline(s["en"], 42, MUTED)) for s in tip["steps"]],
        "nums": [text_img(str(i + 1), LAT_B, 56, NAVY) for i in range(3)],
        "cta": [text_img("ഉപകാരപ്പെട്ടോ?", LAT_B, 76, WHITE), text_img("SAVE  ·  SHARE  ·  FOLLOW", LAT_B, 54, ACCENT),
                text_img("KANNUR COMPUTERS", LAT_B, 72, WHITE), text_img("+91 94475 40218", LAT_B, 80, ACCENT),
                text_img("www.kannurcomputers.com", LAT_B, 44, WHITE), text_img("Chakkarakal Bus Stand, Kannur", LAT, 38, MUTED)],
    }
    return A


def pill(c, cx, y, im, bg, a, pad=26):
    w, h = im.width + pad * 2, im.height + pad
    overlay(c, lambda d: d.rounded_rectangle((cx - w / 2, y, cx + w / 2, y + h), radius=h // 2, fill=bg + (int(255 * a),)))
    place(c, im, cx, y + pad / 2, a)


def frame(t, A, starts, ds, total):
    c = mp.background(t)
    hook_end = starts[1] - 0.05
    cta_start = starts[4] - 0.15
    # --- hook
    sa = scene_alpha(t, 0, hook_end, .3)
    if sa:
        p, dy = appear(t, .05)
        pill(c, W / 2, 250 + dy, A["pill"], ACCENT, p * sa)
        ov = Image.new("RGBA", c.size); d = ImageDraw.Draw(ov)
        pm = ease((t - .2) / .5)
        mascot(d, W / 2, 650 + (1 - pm) * 120, 330, int(255 * pm * sa), t)
        for i, (x, y) in enumerate([(250, 470), (840, 520), (800, 860)]):
            sparkle(d, x, y, 34, int(255 * pm * sa), t + i, [ACCENT, PINK, MINT][i])
        c.alpha_composite(ov)
        p, dy = appear(t, .5); place(c, A["title_ml"], W / 2, 980, p * sa, dy)
        p, dy = appear(t, .85); place(c, A["title_en"], W / 2, 1100, p * sa, dy)
    # --- steps
    sa = scene_alpha(t, hook_end, cta_start)
    if sa:
        ov = Image.new("RGBA", c.size); d = ImageDraw.Draw(ov)
        mascot(d, 175, 300, 120, int(255 * sa), t)
        c.alpha_composite(ov)
        place(c, A["small_title"], 270 + A["small_title"].width / 2 if A["small_title"].width < 740 else W / 2 + 100, 270, sa)
        for i, (ml, en) in enumerate(A["steps"]):
            st = starts[i + 1] - 0.15
            p = ease((t - st) / .45)
            if p <= 0:
                continue
            active = starts[i + 1] - .15 <= t < starts[i + 1] + ds[i + 1]
            y = 470 + i * 330 + (1 - p) * 80
            sc = 1 + .05 * math.sin(min(1, (t - st) / .45) * math.pi)
            def card(d, y=y, p=p, active=active):
                d.rounded_rectangle((70, y, 1010, y + 290), radius=36, fill=(255, 255, 255, int((40 if active else 20) * p * sa)),
                                    outline=(ACCENT if active else CYAN) + (int((230 if active else 110) * p * sa),), width=4 if active else 2)
                d.ellipse((105, y + 40, 195, y + 130), fill=(ACCENT if active else MINT) + (int(255 * p * sa),))
            overlay(c, card)
            place(c, A["nums"][i], 150, y + 50, p * sa)
            place(c, ml, 230 + ml.width / 2, y + 45, p * sa)
            e2 = en if sc == 1 else en
            place(c, e2, 230 + e2.width / 2 if e2.width < 760 else W / 2 + 60, y + 165, p * sa)
    # --- CTA
    sa = scene_alpha(t, cta_start, total + 1)
    if sa:
        st = cta_start
        ov = Image.new("RGBA", c.size); d = ImageDraw.Draw(ov)
        pm = ease((t - st) / .5)
        mascot(d, W / 2, 470, 260, int(255 * pm * sa), t, happy=True)
        for i, (x, y) in enumerate([(300, 330), (790, 360), (260, 600), (830, 610)]):
            sparkle(d, x, y, 30, int(255 * pm * sa), t + i, [PINK, ACCENT, MINT, PINK][i])
        c.alpha_composite(ov)
        ys = [720, 830, 1000, 1100, 1235, 1305]
        dl = [.2, .45, 1.2, 1.5, 1.8, 2.0]
        for im, y, de in zip(A["cta"], ys, dl):
            p, dy = appear(t, st + de); place(c, im, W / 2, y, p * sa, dy)
    g = min(1.0, t / .25, (total - t) / .4)
    img = c.convert("RGB")
    if g < 1:
        img = Image.blend(Image.new("RGB", (W, H)), img, max(0.0, g))
    return img


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("tip_id"); ap.add_argument("out")
    ap.add_argument("--voice", default="ml-IN-SobhanaNeural")
    ap.add_argument("--num", type=int)
    ap.add_argument("--preview", help="comma-separated times: save PNG stills instead of the video")
    a = ap.parse_args()
    data = json.load(open(os.path.join(HERE, "tips.json")))
    tips = data["tips"]
    tip = next(t for t in tips if t["id"] == a.tip_id)
    num = a.num or (tips.index(tip) + 1)
    work = tempfile.mkdtemp(prefix="tip_")
    wav, starts, ds, total = build_audio(tip, data["cta_voice"], a.voice, work)
    A = build_assets(tip, num)
    if a.preview:
        for tt in a.preview.split(","):
            frame(float(tt), A, starts, ds, total).save(f"{a.out}_{tt}.png")
        print(json.dumps({"starts": starts, "durations": ds, "total": total}))
        return
    ff = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                           "-i", wav, "-c:v", "libx264", "-preset", "medium", "-crf", "21", "-pix_fmt", "yuv420p",
                           "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", a.out], stdin=subprocess.PIPE)
    for i in range(int(total * FPS)):
        ff.stdin.write(frame(i / FPS, A, starts, ds, total).tobytes())
    ff.stdin.close(); ff.wait()
    print(f"{a.out}: {total:.1f}s")


if __name__ == "__main__":
    main()

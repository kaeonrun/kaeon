# Composite the transparent Blender frames onto their page colours and encode web videos + posters into site/media.
#   python art/encode.py hero|icons
import sys, os, glob, subprocess
from PIL import Image
FF = os.environ.get("FFMPEG", "ffmpeg")   # set FFMPEG if ffmpeg is not on PATH
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
which = sys.argv[1]
src = os.path.join(ROOT, "art", "out", which); tmp = os.path.join(src, "flat"); os.makedirs(tmp, exist_ok=True)
bg = (232, 232, 232) if which == "hero" else (16, 12, 32)
frames = sorted(glob.glob(os.path.join(src, "f*.png")))
for i, f in enumerate(frames):
    im = Image.open(f).convert("RGBA"); b = Image.new("RGBA", im.size, bg + (255,)); b.alpha_composite(im); b.convert("RGB").save(os.path.join(tmp, f"{i:04d}.png"))
media = os.path.join(ROOT, "site", "media"); os.makedirs(media, exist_ok=True)
out = os.path.join(media, f"{which}.mp4")
subprocess.run([FF, "-y", "-hide_banner", "-loglevel", "error", "-framerate", "25", "-i", os.path.join(tmp, "%04d.png"), "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p",
  "-crf", "20" if which == "hero" else "16", "-preset", "slow", "-movflags", "+faststart", "-an", out], check=True)
Image.open(os.path.join(tmp, "0000.png")).save(os.path.join(media, f"{which}-poster.webp"), "WEBP", quality=88)
print("wrote", out, os.path.getsize(out) // 1024, "KB,", len(frames), "frames")

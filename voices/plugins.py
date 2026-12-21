#!/usr/bin/env python3
"""Build the "Ava voice" registry plugin from the clips gen.py made.

    python3 voices/plugins.py --mavcraft ../mavcraft [--version 1.0.0]

One pack plugin, com.uavmatrix.voice-ava, with one downloadable [[voices]]
per language except English (which MavCraft ships with). Each language is a
zip (voice.json, clips/, sample.mp3) at plugins/com.uavmatrix.voice-ava/
voices/<lang>.zip, pinned by size and SHA-256 in plugin.toml; MavCraft
downloads only the languages the pilot picks. <lang>.mp3 next to it is the
sample the plugin page plays before a download.

The clips are worked on in voices/work/<lang> (not committed); gen.py
unpacks a language's zip there first, so clips already made are never sent
to Azure again.
"""
import argparse
import hashlib
import io
import json
import re
import subprocess
import tempfile
import zipfile
from pathlib import Path

import gen

ROOT = Path(__file__).resolve().parent.parent
ID = "com.uavmatrix.voice-ava"
BASE = ROOT / "plugins" / ID
RAW = f"https://raw.githubusercontent.com/uavmatrix/mavcraft-plugins/main/plugins/{ID}/voices"
CLIP = re.compile(r"^clips/[A-Za-z0-9_-]{1,64}\.mp3$")

# Each language's name in English and in itself.
NAMES = {
    "cs": ("Czech", "Čeština"), "da": ("Danish", "Dansk"), "de": ("German", "Deutsch"),
    "es": ("Spanish", "Español"), "fi": ("Finnish", "Suomi"), "fil": ("Filipino", "Filipino"),
    "fr": ("French", "Français"), "he": ("Hebrew", "עברית"), "hi": ("Hindi", "हिन्दी"),
    "id": ("Indonesian", "Bahasa Indonesia"), "it": ("Italian", "Italiano"), "ja": ("Japanese", "日本語"),
    "ko": ("Korean", "한국어"), "ms": ("Malay", "Bahasa Melayu"), "nl": ("Dutch", "Nederlands"),
    "pl": ("Polish", "Polski"), "pt": ("Portuguese", "Português"), "ru": ("Russian", "Русский"),
    "sv": ("Swedish", "Svenska"), "th": ("Thai", "ไทย"), "tr": ("Turkish", "Türkçe"),
    "uk": ("Ukrainian", "Українська"), "vi": ("Vietnamese", "Tiếng Việt"),
    "zh-Hans": ("Chinese (Simplified)", "简体中文"), "zh-Hant": ("Chinese (Traditional)", "繁體中文"),
}


def work_dir(lang: str) -> Path:
    return ROOT / "voices/work" / lang


def unpack_existing(lang: str):
    """Put a language's published clips into its work folder (for gen.py)."""
    z = BASE / "voices" / f"{lang}.zip"
    w = work_dir(lang)
    if z.exists() and not (w / "voice.json").exists():
        with zipfile.ZipFile(z) as f:
            for n in f.namelist():
                if n == "voice.json" or CLIP.match(n):
                    (w / n).parent.mkdir(parents=True, exist_ok=True)
                    (w / n).write_bytes(f.read(n))


def sample_lines(mavcraft: Path, lang: str, app_name: str):
    loc = mavcraft / "app/src/locales"
    en = json.loads((loc / "en/alerts.json").read_text())
    own = json.loads((loc / f"{lang}/alerts.json").read_text())
    say = {**en["say"], **own.get("say", {})}
    test = own.get("testLine", en["testLine"])
    return [
        gen.render(test, {"appName": app_name}),
        say["armed"],
        gen.render(say["mode"], {"mode": "R T L"}),
        say["gpsLost"],
    ]


def make_sample(pack: Path, lines) -> bytes:
    clips = json.loads((pack / "voice.json").read_text())["clips"]
    files = [pack / clips[gen.norm(t)] for t in lines if gen.norm(t) in clips]
    if not files:
        raise SystemExit(f"{pack}: none of the sample lines have clips")
    with tempfile.TemporaryDirectory() as d:
        gap = Path(d) / "gap.mp3"
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                        "anullsrc=r=24000:cl=mono", "-t", "0.45", "-b:a", f"{gen.KBPS}k", str(gap)], check=True)
        lst = Path(d) / "list.txt"
        parts = []
        for f in files:
            parts += [f"file '{f}'", f"file '{gap}'"]
        lst.write_text("\n".join(parts[:-1]) + "\n")
        out = Path(d) / "sample.mp3"
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst),
                        "-ac", "1", "-ar", "24000", "-b:a", f"{gen.KBPS}k", "-map_metadata", "-1",
                        "-fflags", "+bitexact", "-flags:a", "+bitexact", str(out)], check=True)
        return out.read_bytes()


def write_if_changed(path: Path, data: bytes):
    if not path.exists() or path.read_bytes() != data:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


def make_zip(pack: Path, sample: bytes) -> bytes:
    """Same clips, same bytes: sorted, fixed times, stored (MP3 doesn't shrink)."""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as z:
        def add(name, data):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            info.external_attr = 0o644 << 16
            z.writestr(info, data)
        add("voice.json", (pack / "voice.json").read_bytes())
        add("sample.mp3", sample)
        for f in sorted((pack / "clips").glob("*.mp3")):
            add(f"clips/{f.name}", f.read_bytes())
    return buf.getvalue()


def toml_str(s: str) -> str:
    return json.dumps(s, ensure_ascii=False)


def build(mavcraft: Path, langs, version: str, app_name: str):
    voices = []
    for lang in langs:
        pack = work_dir(lang)
        unpack_existing(lang)
        if not (pack / "voice.json").exists():
            raise SystemExit(f"{pack}: no voice.json; run gen.py for {lang} first")
        sample_path = BASE / "voices" / f"{lang}.mp3"
        old_zip = BASE / "voices" / f"{lang}.zip"
        # Unchanged clips keep the published sample and zip byte for byte.
        sample = None
        if sample_path.exists() and old_zip.exists():
            with zipfile.ZipFile(old_zip) as z:
                if z.read("voice.json") == (pack / "voice.json").read_bytes():
                    sample = sample_path.read_bytes()
        if sample is None:
            sample = make_sample(pack, sample_lines(mavcraft, lang, app_name))
        write_if_changed(sample_path, sample)
        data = make_zip(pack, sample)
        write_if_changed(old_zip, data)
        english, native = NAMES[lang]
        voices.append(f"""
[[voices]]
id = "{lang.lower()}"
name = {toml_str(native)}
lang = "{lang}"
sample_url = "{RAW}/{lang}.mp3"

[voices.archive]
url = "{RAW}/{lang}.zip"
sha256 = "{hashlib.sha256(data).hexdigest()}"
size = {len(data)}
""")
        print(f"{lang}: {len(data) / 1e6:.1f} MB")
    src = BASE / "source"
    src.mkdir(parents=True, exist_ok=True)
    (src / "plugin.toml").write_text(f"""# Generated by voices/plugins.py: edit that, not this.
id = "{ID}"
name = "Ava voice"
version = "{version}"
api = 1
mavcraft = ">=0.1"
kind = "pack"
author = "UAVmatrix"
license = "CC-BY-4.0"
description = "Ava, the natural recorded voice MavCraft speaks alerts with in English, in {len(langs)} more languages. Download the languages you want on this page: each one then shows up in Messages and alerts › Voice, and the first one you add is used. Lines Ava has no recording for use the voice on your computer."
category = "other"
source = "https://github.com/uavmatrix/mavcraft-plugins/tree/main/plugins/{ID}"
""" + "".join(voices))
    (src / "README.md").write_text(
        "# Ava voice\n\nRecorded alert callouts for MavCraft in "
        f"{len(langs)} languages, made with Azure neural text to speech "
        "(en-US-AvaMultilingualNeural) by voices/gen.py in this repository. "
        "Each language is downloaded on its own from ../voices/<lang>.zip. "
        "Clips: CC-BY-4.0, UAVmatrix.\n")
    (BASE / "listing.json").write_text(json.dumps({
        "section": "official",
        "reviewed": True,
        "source": {"repo": "self", "path": f"plugins/{ID}/source", "commit": "self"},
    }, indent=2) + "\n")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mavcraft", required=True, type=Path)
    ap.add_argument("--version", default="1.0.0")
    ap.add_argument("--app-name", default="MavCraft GCS")
    a = ap.parse_args()
    build(a.mavcraft, list(NAMES), a.version, a.app_name)


if __name__ == "__main__":
    main()

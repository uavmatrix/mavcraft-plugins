#!/usr/bin/env python3
"""Build MavCraft natural-voice packs with Azure text to speech.

For each language it lists everything MavCraft's voice engine may ask for:
whole sentences for the common callouts (mode changes, arming, battery %,
waypoints), the pieces other callouts are built from (each template's
words, numbers, unit words) and, in English, common autopilot messages.
Each line becomes one trimmed mono MP3 named by a hash of voice + language
+ text, so a rerun only makes what is new. voice.json maps the normalised
text to its file; MavCraft's lib/voice/clips.ts uses the same norm().

Usage: gen.py --mavcraft PATH [--root DIR] [--langs en,de] [--voice NAME]

English goes to voices/packs/en (MavCraft bundles it); every other language
straight into its registry plugin, plugins/com.uavmatrix.voice-<lang>/source/voice
(voices/plugins.py writes the rest of that plugin).
Needs AZURE_SPEECH_KEY and AZURE_SPEECH_REGION, and ffmpeg on PATH.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from xml.sax.saxutils import escape

VOICE = "en-US-AvaMultilingualNeural"

# MavCraft language code -> the locale the voice speaks.
LOCALES = {
    "en": "en-US", "cs": "cs-CZ", "da": "da-DK", "de": "de-DE", "es": "es-ES",
    "fi": "fi-FI", "fil": "fil-PH", "fr": "fr-FR", "he": "he-IL", "hi": "hi-IN",
    "id": "id-ID", "it": "it-IT", "ja": "ja-JP", "ko": "ko-KR", "ms": "ms-MY",
    "nl": "nl-NL", "pl": "pl-PL", "pt": "pt-PT", "ru": "ru-RU", "sv": "sv-SE",
    "th": "th-TH", "tr": "tr-TR", "uk": "uk-UA", "vi": "vi-VN",
    "zh-Hans": "zh-CN", "zh-Hant": "zh-TW",
    "nb": "nb-NO", "ar": "ar-SA", "ro": "ro-RO", "hu": "hu-HU", "el": "el-GR",
}

VAR = re.compile(r"\{\{\s*(\w+)\s*\}\}")


def norm(s: str) -> str:
    """Same as norm() in MavCraft's lib/voice/clips.ts."""
    s = unicodedata.normalize("NFC", s).lower()
    s = re.sub(r"\s+", " ", s)
    edge = lambda c: c.isspace() or unicodedata.category(c).startswith("P")
    i, j = 0, len(s)
    while i < j and edge(s[i]):
        i += 1
    while j > i and edge(s[j - 1]):
        j -= 1
    return s[i:j]


def trim(s: str) -> str:
    """The text norm() keys, with its case kept (for the speech request)."""
    s = re.sub(r"\s+", " ", unicodedata.normalize("NFC", s))
    edge = lambda c: c.isspace() or unicodedata.category(c).startswith("P")
    i, j = 0, len(s)
    while i < j and edge(s[i]):
        i += 1
    while j > i and edge(s[j - 1]):
        j -= 1
    return s[i:j]


def message_texts(mavcraft: Path):
    """Autopilot messages (app/src/lib/voice/messages.json, from the ArduPilot
    and PX4 source): every whole line, and every piece of the ones with values."""
    f = mavcraft / "app/src/lib/voice/messages.json"
    if not f.exists():
        return []
    out = []
    for p in json.loads(f.read_text())["patterns"]:
        if all(isinstance(x, str) for x in p):
            out.append(trim("".join(p)))
        else:
            out += [trim(x) for x in p if isinstance(x, str)]
    # Texts the source passes in as values ("SmartRTL deactivated: %s").
    out += [trim(w) for w in json.loads(f.read_text()).get("words", [])]
    # Numbers past 9999 and below zero, in messages only (English).
    return out + ["thousand", "minus"]


def render(tpl: str, vars: dict) -> str:
    return VAR.sub(lambda m: str(vars.get(m.group(1), "")), tpl)


def pieces(tpl: str):
    """A template's literal words, between its {{values}}."""
    return [p for p in VAR.split(tpl)[::2] if norm(p)]


def phrase_list(mavcraft: Path, lang: str, app_name: str):
    loc = mavcraft / "app/src/locales"
    en = json.loads((loc / "en/alerts.json").read_text())
    try:
        own = json.loads((loc / f"{lang}/alerts.json").read_text())
    except FileNotFoundError:
        own = {}
    al = {**en, **own}
    say = {**en["say"], **own.get("say", {})}
    words = {**en["unitWords"], **own.get("unitWords", {})}
    spec = json.loads((mavcraft / "app/src/lib/voice/phrases.json").read_text())
    out = []
    for k in spec["sentences"]["plain"]:
        out.append(say[k])
    for name in spec["modes"].values():
        out.append(render(say["mode"], {"mode": name}))
    for k, r in spec["sentences"]["range"].items():
        for n in range(r["from"], r["to"] + 1):
            out.append(render(say[k], {r["var"]: n}))
    out.append(render(al["testLine"], {"appName": app_name}))
    for tpl in say.values():
        out += pieces(tpl)
    out += [str(n) for n in range(spec["numbers"]["to"] + 1)]
    out += [str(n * 100) for n in range(1, spec["numbers"].get("hundreds", 0) + 1)]
    out += [str(n * 1000) for n in range(1, spec["numbers"]["thousands"] + 1)]
    out += list(words.values())
    if al.get("voicePoint"):
        out.append(al["voicePoint"])
    if lang == "en":
        out += spec["messages"]
        out += message_texts(mavcraft)
        # Bare mode names, for messages that name a mode ("Land mode not armable").
        out += list(spec["modes"].values())
    seen, uniq = set(), []
    for t in out:
        n = norm(t)
        if n and n not in seen:
            seen.add(n)
            uniq.append(t.strip())
    return uniq


class Azure:
    def __init__(self, key, region, voice, max_chars):
        self.key, self.region, self.voice = key, region, voice
        self.chars = 0  # characters reserved, counted before each line is sent
        self.max_chars = max_chars
        self.capped = 0  # lines skipped because the cap was reached
        self.lock = threading.Lock()

    def reserve(self, text) -> bool:
        """Claim the line's characters against the run's cap before sending it.
        A line that would go over is never sent, so a run can't exceed the cap."""
        with self.lock:
            if self.chars + len(text) > self.max_chars:
                self.capped += 1
                return False
            self.chars += len(text)
            return True

    def synth(self, text, locale, dst: Path):
        if not self.reserve(text):
            raise RuntimeError("character cap reached, not sent")
        ssml = (
            '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US">'
            f'<voice name="{self.voice}"><lang xml:lang="{locale}">{escape(text)}</lang></voice></speak>'
        )
        for attempt in range(8):
            req = urllib.request.Request(
                f"https://{self.region}.tts.speech.microsoft.com/cognitiveservices/v1",
                data=ssml.encode(),
                headers={
                    "Ocp-Apim-Subscription-Key": self.key,
                    "Content-Type": "application/ssml+xml",
                    "X-Microsoft-OutputFormat": "riff-24khz-16bit-mono-pcm",
                    "User-Agent": "mavcraft-voice-packs",
                },
            )
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    dst.write_bytes(r.read())
                return
            except urllib.error.HTTPError as e:
                if e.code not in (429, 500, 502, 503, 504):
                    raise RuntimeError(f"{e.code} {e.read()[:200]!r}") from e
                wait = float(e.headers.get("Retry-After") or 2 ** attempt)
            except (urllib.error.URLError, TimeoutError):
                wait = 2 ** attempt
            time.sleep(min(wait, 60))
        raise RuntimeError("gave up after retries")


KBPS = 32  # mono MP3; ~3-4 MB per language with silence trimmed


def reencode(f: Path):
    """Bring a clip made at another bitrate down to KBPS without asking Azure again."""
    tmp = f.with_suffix(".tmp.mp3")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(f), "-ac", "1", "-ar", "24000",
                    "-b:a", f"{KBPS}k", str(tmp)], check=True)
    tmp.replace(f)


def encode(src: Path, dst: Path):
    trim = (
        "silenceremove=start_periods=1:start_threshold=-50dB,areverse,"
        "silenceremove=start_periods=1:start_threshold=-50dB,areverse,"
        "afade=t=in:d=0.005,areverse,afade=t=in:d=0.01,areverse"
    )
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(src), "-af", trim,
                    "-ac", "1", "-ar", "24000", "-b:a", f"{KBPS}k", str(dst)], check=True)


def pack_dir(root: Path, lang: str) -> Path:
    if lang == "en":
        return root / "voices/packs/en"
    return root / "plugins" / f"com.uavmatrix.voice-{lang.lower()}" / "source/voice"


def build(az: Azure, mavcraft: Path, lang: str, out: Path, app_name: str, jobs: int):
    locale = LOCALES[lang]
    texts = phrase_list(mavcraft, lang, app_name)
    pack = pack_dir(out, lang)
    (pack / "clips").mkdir(parents=True, exist_ok=True)
    clips = {}
    todo = []
    old = pack / "voice.json"
    old_kbps = json.loads(old.read_text()).get("kbps", 40) if old.exists() else KBPS
    for t in texts:
        h = hashlib.sha1(f"{az.voice}|{locale}|{t}".encode()).hexdigest()[:16]
        f = f"clips/{h}.mp3"
        clips[norm(t)] = f
        if not (pack / f).exists():
            todo.append((t, pack / f))

    def one(item):
        t, dst = item
        with tempfile.TemporaryDirectory() as d:
            raw = Path(d) / "raw.wav"
            az.synth(t, locale, raw)
            encode(raw, dst)

    errors = []
    with ThreadPoolExecutor(jobs) as ex:
        for item, res in zip(todo, ex.map(lambda i: _safe(one, i), todo)):
            if res:
                errors.append(f"{item[0]!r}: {res}")
    # Clips no longer listed are removed, so a pack holds only what it maps.
    keep = set(clips.values())
    for f in (pack / "clips").glob("*.mp3"):
        if f"clips/{f.name}" not in keep:
            f.unlink()
    if old_kbps != KBPS:  # older clips: re-encode locally, never resend to Azure
        fresh = {str(d) for _, d in todo}
        olds = [f for f in (pack / "clips").glob("*.mp3") if str(f) not in fresh]
        with ThreadPoolExecutor(jobs) as ex:
            list(ex.map(reencode, olds))
        print(f"{lang}: re-encoded {len(olds)} clips at {KBPS} kbps")
    ok = {k: v for k, v in clips.items() if (pack / v).exists()}
    (pack / "voice.json").write_text(json.dumps(
        {"format": 1, "lang": lang, "voice": az.voice, "name": "Ava", "kbps": KBPS, "clips": dict(sorted(ok.items()))},
        ensure_ascii=False, indent=0) + "\n")
    print(f"{lang}: {len(texts)} lines, {len(todo)} new, {len(errors)} failed")
    for e in errors[:10]:
        print("  ", e, file=sys.stderr)
    return len(errors)


def _safe(fn, item):
    try:
        fn(item)
        return None
    except Exception as e:  # report and keep going
        return str(e)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mavcraft", required=True, type=Path)
    ap.add_argument("--root", type=Path, default=Path(__file__).resolve().parent.parent,
                    help="the registry checkout")
    ap.add_argument("--langs", default="en")
    ap.add_argument("--voice", default=VOICE)
    ap.add_argument("--app-name", default="MavCraft GCS")
    ap.add_argument("--jobs", type=int, default=16)
    ap.add_argument("--max-chars", type=int, default=400_000,
                    help="hard cap on characters sent to Azure in one run; lines past it are skipped")
    ap.add_argument("--list", action="store_true", help="print the lines and character count only")
    a = ap.parse_args()
    langs = list(LOCALES) if a.langs == "all" else a.langs.split(",")
    if a.list:
        for lang in langs:
            texts = phrase_list(a.mavcraft, lang, a.app_name)
            have = set()
            vj = pack_dir(a.root, lang) / "voice.json"
            if vj.exists():
                have = set(json.loads(vj.read_text())["clips"])
            new = [t for t in texts if norm(t) not in have]
            print(f"{lang}: {len(texts)} lines, {sum(map(len, texts))} characters; "
                  f"not recorded yet: {len(new)} lines, {sum(map(len, new))} characters")
        return
    key, region = os.environ.get("AZURE_SPEECH_KEY"), os.environ.get("AZURE_SPEECH_REGION")
    if not key or not region:
        sys.exit("AZURE_SPEECH_KEY and AZURE_SPEECH_REGION must be set")
    az = Azure(key, region, a.voice, a.max_chars)
    failed = sum(build(az, a.mavcraft, lang, a.root, a.app_name, a.jobs) for lang in langs)
    print(f"characters sent: {az.chars} (cap {a.max_chars})")
    if az.capped:
        print(f"CAP REACHED: {az.capped} lines not sent; run again next month or raise --max-chars")
    if failed:
        sys.exit(f"{failed} lines failed")


if __name__ == "__main__":
    main()

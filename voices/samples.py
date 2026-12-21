#!/usr/bin/env python3
"""Make English voice samples for MavCraft callouts with Azure neural voices.

Every callout is built the way MavCraft will build it: one clip per piece
(phrase, number, unit), silence trimmed, joined with a short gap. Writes one
MP3 per voice into the output folder, plus the single clips.

Needs AZURE_SPEECH_KEY and AZURE_SPEECH_REGION, ffmpeg on PATH.
Usage: samples.py OUTDIR
"""
import os
import subprocess
import sys
import urllib.request
from pathlib import Path
from xml.sax.saxutils import escape

# Voices to sample, one per line in voices/sample-voices.txt:
#   name | azure voice | xml:lang | prosody rate (blank = none)
# HD (Dragon) voices don't support <prosody>, so leave their rate blank.
def load_voices():
    out = []
    for line in (Path(__file__).parent / "sample-voices.txt").read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        name, voice, lang, rate = [x.strip() for x in (line + "|").split("|")[:4]]
        out.append((name, voice, lang, rate or None))
    return out


# Clip id -> text. Numbers are said one clip each, like the app will.
CLIPS = {
    "armed": "Armed",
    "mode_loiter": "Loiter flight mode",
    "battery_low": "Battery low",
    "n25": "25",
    "percent": "percent",
    "altitude": "Altitude",
    "n100": "100",
    "n20": "20",
    "meters": "meters",
    "poor_link": "Poor link",
    "packet_loss": "percent packet loss",
}

# The callouts in each sample, as clip lists.
CALLOUTS = [
    ["armed"],
    ["mode_loiter"],
    ["battery_low", "n25", "percent"],
    ["altitude", "n100", "n20", "meters"],
    ["poor_link", "n20", "packet_loss"],
]

# The same callouts said as whole sentences, for comparison.
SENTENCES = {
    "s1": "Armed.",
    "s2": "Loiter flight mode.",
    "s3": "Battery low, 25 percent.",
    "s4": "Altitude 120 meters.",
    "s5": "Poor link, 20 percent packet loss.",
}

GAP = 0.06    # between clips in one callout, seconds
PAUSE = 0.8   # between callouts


def synth(key, region, voice, lang, rate, text, out):
    inner = escape(text)
    if rate:
        inner = f'<prosody rate="{rate}">{inner}</prosody>'
    ssml = (
        f'<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="{lang}">'
        f'<voice name="{voice}">{inner}</voice></speak>'
    )
    req = urllib.request.Request(
        f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1",
        data=ssml.encode(),
        headers={
            "Ocp-Apim-Subscription-Key": key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "riff-24khz-16bit-mono-pcm",
            "User-Agent": "mavcraft-voice-samples",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as r:
        out.write_bytes(r.read())


def trim(src, dst):
    f = (
        "silenceremove=start_periods=1:start_threshold=-50dB,areverse,"
        "silenceremove=start_periods=1:start_threshold=-50dB,areverse"
    )
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(src), "-af", f, str(dst)], check=True)


def silence(sec, dst):
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i",
                    f"anullsrc=r=24000:cl=mono", "-t", str(sec), "-c:a", "pcm_s16le", str(dst)], check=True)


def main():
    out = Path(sys.argv[1])
    key = os.environ.get("AZURE_SPEECH_KEY", "")
    region = os.environ.get("AZURE_SPEECH_REGION", "")
    if not key or not region:
        sys.exit("AZURE_SPEECH_KEY and AZURE_SPEECH_REGION must be set")
    out.mkdir(parents=True, exist_ok=True)
    work = out / "work"
    work.mkdir(exist_ok=True)
    gap, pause = work / "gap.wav", work / "pause.wav"
    silence(GAP, gap)
    silence(PAUSE, pause)
    failed = []
    for name, voice, lang, rate in load_voices():
        try:
            for cid, text in {**CLIPS, **SENTENCES}.items():
                raw = work / f"{name}-{cid}-raw.wav"
                synth(key, region, voice, lang, rate, text, raw)
                trim(raw, work / f"{name}-{cid}.wav")
        except Exception as e:  # keep going with the other voices
            print(f"{voice}: {e}", file=sys.stderr)
            failed.append(voice)
            continue
        # Whole sentences first (most natural), then the same five built
        # clip by clip, the way the app joins them.
        parts = []
        for i, sid in enumerate(SENTENCES):
            if i:
                parts.append(pause)
            parts.append(work / f"{name}-{sid}.wav")
        parts += [pause, pause]
        for i, callout in enumerate(CALLOUTS):
            if i:
                parts.append(pause)
            for j, cid in enumerate(callout):
                if j:
                    parts.append(gap)
                parts.append(work / f"{name}-{cid}.wav")
        lst = work / f"{name}.txt"
        lst.write_text("".join(f"file '{p.resolve()}'\n" for p in parts))
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst),
                        "-ac", "1", "-b:a", "64k", str(out / f"{name}-{voice.replace(':', '-')}.mp3")], check=True)
        print(f"{voice}: ok")
    if failed:
        sys.exit(f"failed: {', '.join(failed)}")


if __name__ == "__main__":
    main()

"""Narrate the demo cut with Kokoro (open-source TTS), timed to the cut's subtitles.

    python demo/voice.py MODEL.onnx VOICES.bin [VOICE]

Reads the narration lines from demo/out/lines.json (`node demo/edit.js --lines`) and speaks each one at a natural pace,
with SPOKEN rewrites so numbers and dates are read the way a person would say them. Writes
demo/out/voice/NN.wav and voice/lines.json. demo/edit.js then fits the picture to the voice: it
holds frames where a line needs more room, so the voice is never sped up.
"""

import json
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

OUT = Path(__file__).parent / "out"
SR = 24000
BASE_SPEED = 0.96  # a touch slower than default reads as less synthetic

# How each caption should be said aloud.
SPOKEN = {
    "Sporting News on 7 October. The Roar on 12 November. So: yes.":
        "Sporting News on the seventh of October. The Roar on the twelfth of November. So: yes.",
    "With no answer to find, Clew says so 99% of the time, like RAG.":
        "With no answer to find, Clew says so ninety-nine percent of the time, like RAG.",
    "Same text, same model: 75.4% against 68.2%.":
        "Same text, same model: seventy-five point four percent, against sixty-eight point two.",
    "Priced per seat plus ingestion, starting with adverse-media screening for KYC and sanctions…":
        "Priced per seat plus ingestion, starting with adverse-media screening for K Y C and sanctions,",
    "…where a missed link is a fine.": "where a missed link is a fine.",
    "Every claim opens the passage it rests on…": "Every claim opens the passage it rests on,",
    "…and every passage opens the original article, at that exact sentence.":
        "and every passage opens the original article, at that exact sentence.",
}


def main():
    model, voices = sys.argv[1], sys.argv[2]
    voice = sys.argv[3] if len(sys.argv) > 3 else "af_heart"
    k = Kokoro(model, voices)
    vdir = OUT / "voice"
    vdir.mkdir(parents=True, exist_ok=True)
    lines = {}
    for i, text in enumerate(json.loads((OUT / "lines.json").read_text())):
        said = SPOKEN.get(text, text)
        audio, sr = k.create(said, voice=voice, speed=BASE_SPEED, lang="en-us")
        # Trim the model's leading/trailing near-silence so timings are tight.
        idx = np.flatnonzero(np.abs(audio) > 0.01)
        audio = audio[max(0, idx[0] - int(0.03 * sr)): idx[-1] + int(0.08 * sr)] if idx.size else audio
        f = vdir / f"{i:02d}.wav"
        sf.write(f, audio, sr)
        lines[text] = {"file": str(f), "dur": round(len(audio) / sr, 3)}
        print(f"{len(audio) / sr:4.1f}s  {said[:70]}")
    (vdir / "lines.json").write_text(json.dumps({"voice": voice, "lines": lines}, indent=1))
    print(f"-> {vdir / 'lines.json'} ({len(lines)} lines, voice {voice})")


if __name__ == "__main__":
    main()

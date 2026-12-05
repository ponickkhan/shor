"""Loopback-only editor server. Render requests are isolated, bounded subprocess jobs."""
import argparse
import json
import mimetypes
import subprocess
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

import audio_export
from engine import VOICES
from neural_voice import MODEL, PRESETS, STUDIO_PRESETS

import studio_narrators
import bangladesh_voice
import voice_designs

LEGACY = set(VOICES) - set(STUDIO_PRESETS) - set(studio_narrators.PRESETS) - set(bangladesh_voice.PRESETS)

BASE = Path(__file__).resolve().parent
STATIC = BASE / "web"
SLOTS = threading.BoundedSemaphore(2)
BANGLADESH_SLOT = threading.BoundedSemaphore(1)


def render_bangladesh(text, voice, regenerate, speed, volume, design=None):
    if not BANGLADESH_SLOT.acquire(blocking=False):
        raise BlockingIOError("The Bangladesh narrator is busy. Retry when the current take finishes.")
    try:
        return bangladesh_voice.render(text, voice, speed, volume, regenerate, design)
    finally:
        BANGLADESH_SLOT.release()


def render(text, voice, regenerate=False, speed=1, volume=1):
    if voice in bangladesh_voice.PRESETS:
        return render_bangladesh(text, voice, regenerate, speed, volume)
    return subprocess.run([sys.executable, str(BASE / "engine.py"), voice, str(speed), str(volume)],
                          input=text.encode("utf-8"), capture_output=True,
                          timeout=90 if voice in PRESETS or voice in studio_narrators.PRESETS else 25, check=True).stdout


def render_settings(request):
    speed, volume = request.get("speed", 1), request.get("volume", 1)
    if any(type(v) not in (float, int) for v in (speed, volume)) or not (0.7 <= speed <= 1.4 and 0 <= volume <= 1.5):
        raise ValueError("Choose a speed from 0.7× to 1.4× and volume from 0% to 150%.")
    return speed, volume


class EditorHandler(BaseHTTPRequestHandler):
    def answer(self, status, body, mime="application/json"):
        if isinstance(body, dict):
            body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def voice_ready(self, key):
        if key in bangladesh_voice.PRESETS:
            return bangladesh_voice.installed()
        if key in studio_narrators.PRESETS:
            return getattr(self.server, "has_studio_narrators", False)
        if key in PRESETS:
            return getattr(self.server, "has_neural", False)
        return self.server.has_speech

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/export/options":
            return self.answer(200, audio_export.capabilities())
        if path == "/api/voices":
            installed = [{"id": key, "name": item["name"], "detail": item["detail"]}
                      for key, item in VOICES.items() if self.voice_ready(key)]
            return self.answer(200, {
                "voices": [v for v in installed if v["id"] not in LEGACY] + (voice_designs.library() if bangladesh_voice.installed() else []),
                "voiceDesign": bangladesh_voice.installed(),
                "legacyVoices": [v for v in installed if v["id"] in LEGACY],
                "engine": "Piper" if getattr(self.server, "has_neural", False) else "Local studio",
            })
        path = "index.html" if path == "/" else path.lstrip("/")
        file = (STATIC / path).resolve()
        if STATIC not in file.parents or not file.is_file():
            return self.answer(404, {"error": "File unavailable."})
        self.answer(200, file.read_bytes(), mimetypes.guess_type(file.name)[0] or "application/octet-stream")

    def do_POST(self):
        if self.path not in ("/api/render", "/api/export", "/api/voice-designs"):
            return self.answer(404, {"error": "Unknown endpoint."})
        host = self.headers.get("Host", "")
        allowed = {f"{name}:{self.server.server_port}" for name in ("localhost", "127.0.0.1")}
        if host not in allowed or self.headers.get("Origin") not in (None, f"http://{host}"):
            return self.answer(403, {"error": "Open this editor on localhost."})
        if self.path == "/api/export":
            return audio_export.serve_export(self)
        if self.headers.get_content_type() != "application/json":
            return self.answer(415, {"error": "Send JSON."})
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 24000:
                return self.answer(413, {"error": "Request is too large or empty."})
            request = json.loads(self.rfile.read(length))
            if self.path == "/api/voice-designs":
                if not bangladesh_voice.installed():
                    return self.answer(503, {"error": "Install the Bangladesh voice pack to save a design."})
                return self.answer(201, voice_designs.save(request))
            text, voice = request["text"], request["voice"]
            design = None
            if isinstance(voice, str) and voice.startswith("bn-bd-design-"):
                design = voice_designs.lookup(voice)
                voice = design["base"]
            elif "design" in request:
                design = voice_designs.parameters(request["design"])
                if voice != design["base"]:
                    raise ValueError("The selected speaker changed.")
            if not isinstance(text, str) or not text.strip() or len(text) > 1600 or voice not in VOICES:
                raise ValueError()
            regenerate = request.get("regenerate", False)
            if not isinstance(regenerate, bool):
                raise ValueError()
            speed, volume = render_settings(request)
            text.encode("utf-8")
        except ValueError as error:
            return self.answer(400, {"error": str(error) or "Choose a preset and enter 1–1,600 characters."})
        except (KeyError, TypeError):
            return self.answer(400, {"error": "Choose a preset and enter 1–1,600 characters."})
        if not self.voice_ready(voice):
            return self.answer(503, {"error": "Install the local speech dependency and restart."})
        if not SLOTS.acquire(blocking=False):
            return self.answer(429, {"error": "Both workers are busy. Try again."})
        try:
            audio = (render_bangladesh(text, voice, regenerate, speed, volume, design) if design else
                     render(text, voice, regenerate=regenerate, speed=speed, volume=volume))
            self.answer(200, audio, "audio/wav")
        except BlockingIOError as error:
            self.answer(429, {"error": str(error)})
        except subprocess.TimeoutExpired as error:
            self.answer(503, {"error": f"The local worker timed out after {error.timeout} seconds. Retry this line."})
        except subprocess.SubprocessError:
            self.answer(503, {"error": "Speech worker failed. Retry this segment."})
        finally:
            SLOTS.release()


def serve(port):
    server = ThreadingHTTPServer(("127.0.0.1", port), EditorHandler)
    try:
        server.has_speech = render("বাংলা", "bn-steady")[:4] == b"RIFF"
    except subprocess.SubprocessError:
        server.has_speech = False
    try:
        server.has_neural = MODEL.is_file() and render("বাংলা", next(iter(STUDIO_PRESETS)))[:4] == b"RIFF"
    except subprocess.SubprocessError:
        server.has_neural = False
    try:
        server.has_studio_narrators = studio_narrators.installed() and render("বাংলা", next(iter(studio_narrators.PRESETS)))[:4] == b"RIFF"
    except subprocess.SubprocessError:
        server.has_studio_narrators = False
    print(f"Open http://127.0.0.1:{server.server_port}   "
          + ("Piper Bengali ready" if server.has_neural else "Install narrators with python3 studio.py --setup-voices"), flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    serve(parser.parse_args().port)

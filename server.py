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
from neural_voice import MODEL, VOICE_ID, PRESETS

BASE = Path(__file__).resolve().parent
STATIC = BASE / "web"
SLOTS = threading.BoundedSemaphore(2)


def render(text, voice, regenerate=False, speed=1, volume=1):
    return subprocess.run([sys.executable, str(BASE / "engine.py"), voice, str(speed), str(volume)],
                          input=text.encode("utf-8"), capture_output=True,
                          timeout=90 if voice in PRESETS else 25, check=True).stdout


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
        if key in PRESETS:
            return getattr(self.server, "has_neural", False)
        return self.server.has_speech

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/export/options":
            return self.answer(200, audio_export.capabilities())
        if path == "/api/voices":
            voices = [{"id": key, "name": item["name"], "detail": item["detail"]}
                      for key, item in VOICES.items() if self.voice_ready(key)]
            return self.answer(200, {"voices": voices, "engine": "Piper + eSpeak NG" if self.voice_ready(VOICE_ID) else "eSpeak NG"})
        path = "index.html" if path == "/" else path.lstrip("/")
        file = (STATIC / path).resolve()
        if STATIC not in file.parents or not file.is_file():
            return self.answer(404, {"error": "File unavailable."})
        self.answer(200, file.read_bytes(), mimetypes.guess_type(file.name)[0] or "application/octet-stream")

    def do_POST(self):
        if self.path not in ("/api/render", "/api/export"):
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
            text, voice = request["text"], request["voice"]
            if not isinstance(text, str) or not text.strip() or len(text) > 1600 or voice not in VOICES:
                raise ValueError()
            regenerate = request.get("regenerate", False)
            if not isinstance(regenerate, bool):
                raise ValueError()
            speed, volume = render_settings(request)
            text.encode("utf-8")
        except (KeyError, ValueError, TypeError):
            return self.answer(400, {"error": "Choose a preset and enter 1–1,600 characters."})
        if not self.voice_ready(voice):
            return self.answer(503, {"error": "Install the local speech dependency and restart."})
        if not SLOTS.acquire(blocking=False):
            return self.answer(429, {"error": "Both workers are busy. Try again."})
        try:
            self.answer(200, render(text, voice, regenerate=regenerate, speed=speed, volume=volume), "audio/wav")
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
        server.has_neural = MODEL.is_file() and render("বাংলা", VOICE_ID)[:4] == b"RIFF"
    except subprocess.SubprocessError:
        server.has_neural = False
    print(f"Open http://127.0.0.1:{server.server_port}   "
          + ("Piper Bengali ready" if server.has_neural else "eSpeak NG Bengali ready" if server.has_speech else "Demo tones only"), flush=True)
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

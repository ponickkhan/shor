"""Local audio export from the editor's final, already-mixed mono PCM."""
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import wave
import zipfile

RATE = 22050
_SLOT = threading.BoundedSemaphore(1)


def capabilities():
    return {"mp3": bool(shutil.which("lame")), "clips": True}


def write_take(source, frames, path):
    with wave.open(str(path), "wb") as wav:
        wav.setparams((1, 2, RATE, frames, "NONE", "not compressed"))
        left = frames * 2
        while left:
            chunk = source.read(min(left, 1024 * 1024))
            if not chunk:
                raise ValueError("Audio ended before the final line.")
            wav.writeframesraw(chunk)
            left -= len(chunk)


def serve_export(handler):
    if handler.headers.get_content_type() != "application/x-shor-pcm":
        return handler.answer(415, {"error": "Expected the editor’s PCM mix."})
    if not _SLOT.acquire(blocking=False):
        return handler.answer(429, {"error": "Another export is running. Try again when it finishes."})
    try:
        length = int(handler.headers.get("Content-Length", 0))
        if not 0 < length <= 1024 ** 3:
            return handler.answer(413, {"error": "Choose single WAV for mixes over 1 GiB."})
        header = handler.rfile.readline(min(length, 65536))
        if not header.endswith(b"\n"):
            raise ValueError("Invalid line manifest.")
        manifest = json.loads(header)
        if not isinstance(manifest, dict):
            raise ValueError("Invalid export settings.")
        frames, fmt, structure = (manifest.get(k) for k in ("frames", "format", "structure"))
        if (fmt not in ("wav", "mp3") or structure not in ("single", "clips") or
                not isinstance(frames, list) or not 1 <= len(frames) <= 2000 or
                not all(type(n) is int and n > 0 for n in frames) or
                2 * sum(frames) != length - len(header)):
            raise ValueError("The audio length and export settings do not match.")
        encoder = shutil.which("lame")
        if fmt == "mp3" and not encoder:
            return handler.answer(503, {"error": "MP3 needs the local LAME encoder. Choose WAV or install LAME."})
        with tempfile.TemporaryDirectory(prefix="shor-export-") as folder:
            root = Path(folder)
            wav, mp3, archive = (root / name for name in ("take.wav", "take.mp3", "lines.zip"))
            def encode(count):
                write_take(handler.rfile, count, wav)
                if fmt == "wav":
                    return wav
                subprocess.run([encoder, "--silent", "-m", "m", "-b", "96", str(wav), str(mp3)],
                               stdin=subprocess.DEVNULL, capture_output=True, check=True, timeout=900)
                return mp3
            if structure == "single":
                output = encode(sum(frames))
                mime = "audio/mpeg" if fmt == "mp3" else "audio/wav"
            else:
                with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_STORED) as z:
                    for number, count in enumerate(frames, 1):
                        z.write(encode(count), f"line-{number:04d}.{fmt}")
                output, mime = archive, "application/zip"
            with output.open("rb") as file:
                handler.send_response(200)
                handler.send_header("Content-Type", mime)
                handler.send_header("Content-Length", str(output.stat().st_size))
                handler.send_header("Cache-Control", "private, no-store")
                handler.end_headers()
                shutil.copyfileobj(file, handler.wfile)
    except (ValueError, UnicodeError):
        handler.answer(400, {"error": "The audio mix or its line manifest was incomplete."})
    except (BrokenPipeError, ConnectionResetError):
        pass
    except (OSError, subprocess.SubprocessError):
        handler.answer(503, {"error": "Local encoding failed. Check available disk space or choose WAV."})
    finally:
        _SLOT.release()

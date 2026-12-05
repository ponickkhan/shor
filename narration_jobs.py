"""Private, resumable downloads for whole-script narration on this Mac."""
from contextlib import contextmanager
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import wave

import episode_readings
import personal_voice as voice

MAX_CHARS = 100_000
MAX_SEGMENTS = 2000
GAP = bytes(2 * round(22050 * .15))
JOB_PATH = re.compile(r"/api/narrations/([0-9a-f]{32})(?:/(audio\.wav|segments/[0-9]+\.wav))?")
LOCK = threading.Lock()
PROCESS = None


def write_json(file, value):
    temp = file.with_suffix(".tmp")
    temp.write_text(json.dumps(value, ensure_ascii=False))
    os.replace(temp, file)


def split(script):
    if not isinstance(script, str) or len(script) > MAX_CHARS or not script.strip():
        raise ValueError("Enter a script of 1–100,000 characters.")
    js = "const split=require('./web/split.js');process.stdout.write(JSON.stringify(split(require('fs').readFileSync(0,'utf8'))))"
    run = subprocess.run(["node","-e",js], cwd=voice.BASE, input=script, text=True, capture_output=True, check=True, timeout=10)
    parts = json.loads(run.stdout)
    if not parts or len(parts)>MAX_SEGMENTS or any(len(p)>1600 for p in parts):
        raise ValueError("Use up to 2,000 sentences. Add a line break to any passage over 1,600 characters.")
    return parts


def root():
    # Namespace jobs to this enrollment, including after deleting and enrolling again.
    with voice.connection() as db:
        row = db.execute("SELECT access_hash FROM profile WHERE id=1").fetchone()
    if not row:
        raise ValueError("Enroll a voice first.")
    return voice.HOME / "narrations" / row[0]


def info(folder):
    state = json.loads((folder/"status.json").read_text())
    url = "/api/narrations/" + folder.name
    return dict(state,id=folder.name,status_url=url,download_url=url+"/audio.wav")


def cached_take(base, key, text, revision="", speed=1, volume=1):
    if (speed, volume) != (1, 1):
        revision += f"|speed={float(speed)!r}|volume={float(volume)!r}"

    reading = episode_readings.cache_input(text) if key == voice.EPISODE else text
    digest = hashlib.sha256((key + "-v1" + revision + "\n" + reading).encode()).hexdigest()
    return base / "cache" / (digest + ".wav")


def review(job_id, key, segments):
    if not isinstance(job_id, str) or not re.fullmatch(r"[0-9a-f]{32}", job_id):
        raise ValueError("Invalid narration.")
    if key not in (voice.VOICE, voice.EPISODE):
        raise ValueError("Choose a personal voice.")
    folder = root() / job_id
    state = info(folder)
    if (state["status"] != "completed" or not isinstance(segments, list)
            or len(segments) != state["total"] or len(segments) > MAX_SEGMENTS
            or any(not isinstance(s, str) or not 0 < len(s) <= 1600 for s in segments)):
        raise ValueError("The saved take list does not match this narration.")
    # Each job WAV is a hard link to its exact synthesis cache entry.
    meta = voice.reference_metadata() if key == voice.VOICE else None
    expected = [cached_take(folder.parent, key, text, meta[0] if meta else "", state.get("speed",1), state.get("volume",1)) for text in segments]
    stale = [i for i, take in enumerate(expected)
             if not take.exists() or not take.samefile(folder / (str(i) + ".wav"))]
    result = {"outdated": stale}
    if not stale or not all(path.is_file() for path in expected):
        return result
    # An audition or CLI render may already contain the exact current ordered takes.
    # Adopt only a complete, newer job in the same enrollment with every WAV verified.
    current_time = (folder / "status.json").stat().st_mtime
    candidates = sorted(folder.parent.glob("*/status.json"), key=lambda p: p.stat().st_mtime, reverse=True)
    for candidate in candidates:
        if candidate.stat().st_mtime <= current_time:
            break
        newer = info(candidate.parent)
        if newer["status"] != "completed" or newer["total"] != len(expected):
            continue
        if all(path.samefile(candidate.parent / (str(i) + ".wav")) for i, path in enumerate(expected)):
            result["replacement"] = dict(newer, voice=key)
            break
    return result


@contextmanager
def worker_slot(base):
    with (base / "worker.lock").open("ab") as guard:
        try:
            fcntl.flock(guard, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise BlockingIOError("Another local voice render is running. Retry when it finishes.") from None
        yield guard


def render_line(text, key, regenerate=False, speed=1, volume=1):
    base = root()
    base.mkdir(mode=0o700, parents=True, exist_ok=True)
    if key == voice.EPISODE and not regenerate:
        # Episode takes have a fixed seed and a key that includes the pronunciation cues.
        cached = cached_take(base, key, text, speed=speed, volume=volume)
        try:
            return cached.read_bytes()
        except FileNotFoundError:
            pass
    with worker_slot(base):
        if key != voice.EPISODE:
            return voice.run_worker("render", text.encode(), 300, speed, volume)
        if regenerate:
            return voice.run_worker("episode-retake", text.encode(), 300, speed, volume)
        if cached.is_file():
            return cached.read_bytes()
        take = voice.run_worker("episode", text.encode(), 300, speed, volume)
        cached.parent.mkdir(mode=0o700, exist_ok=True)
        temp = cached.with_suffix(".partial")
        try:
            temp.write_bytes(take)
            os.replace(temp, cached)
        finally:
            temp.unlink(missing_ok=True)
        return take


def start(script, key, speed=1, volume=1, readings=None):
    global PROCESS
    parts = split(script)
    if readings is not None:
        if (not isinstance(readings, list) or len(readings) != len(parts)
                or any(not isinstance(s, str) or not s.strip() or len(s) > 1600 for s in readings)
                or sum(map(len, readings)) > MAX_CHARS):
            raise ValueError("Provide one spoken reading per script line, up to 1,600 characters each and 100,000 in total.")
        parts = readings
    if key not in (voice.VOICE, voice.EPISODE) or key == voice.EPISODE and not voice.has_episode():
        raise ValueError("The selected personal reference is unavailable.")
    with LOCK:
        base = root()
        base.mkdir(mode=0o700,parents=True,exist_ok=True)
        if PROCESS is not None and PROCESS.poll() is None:
            previous = Path(PROCESS.args[-1])
            if info(previous)["status"] in ("queued", "rendering"):
                raise BlockingIOError("A narration is rendering. Try again when it finishes.")
            # The WAV is complete, but Python may still be releasing its models and worker lock.
            try:
                PROCESS.wait(timeout=10)
            except subprocess.TimeoutExpired:
                raise BlockingIOError("The previous worker is finishing. Try again shortly.")
        for old in base.iterdir():
            if old.is_dir() and not (old / "saved-project").exists() and time.time()-old.stat().st_mtime > 86400:
                shutil.rmtree(old)
        folder = base/secrets.token_hex(16)
        folder.mkdir(mode=0o700)
        write_json(folder/"input.json",{"voice":key,"segments":parts,"speed":speed,"volume":volume})
        write_json(folder/"status.json",{"status":"queued","done":0,"total":len(parts)})
        try:
            # The worker inherits this lock so a server restart cannot launch a second GPU job.
            with worker_slot(base) as guard:
                PROCESS = subprocess.Popen([str(voice.PYTHON),str(Path(__file__).resolve()),str(folder)],cwd=voice.BASE,
                            pass_fds=(guard.fileno(),),stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL,env=voice.private_env())
        except OSError:
            shutil.rmtree(folder)
            raise
        def watch(proc):
            if proc.wait() and folder.is_dir():
                state = info(folder)
                if state["status"] in ("queued","rendering"):
                    write_json(folder/"status.json",dict(status="failed",done=state["done"],total=len(parts),error="The local speech worker stopped."))
        threading.Thread(target=watch,args=(PROCESS,),daemon=True).start()
        return info(folder)


def revoke():
    with LOCK:
        if PROCESS is not None and PROCESS.poll() is None:
            PROCESS.terminate()
            PROCESS.wait()
        shutil.rmtree(voice.HOME/"narrations",ignore_errors=True)


def work(folder):
    payload=json.loads((folder/"input.json").read_text())
    key=payload["voice"]
    parts=payload["segments"]
    speed, volume = payload.get("speed",1), payload.get("volume",1)
    total=len(parts)
    done=0
    frames=[]
    try:
        if root()!=folder.parent:
            raise ValueError("Enrollment expired.")
        reference=voice.episode_reference() if key==voice.EPISODE else voice.narration_reference()
        if reference is None:
            raise ValueError("Voice reference unavailable.")
        renderer=None
        # Scope cached sentence WAVs to this private enrollment and the synthesis settings.
        cache=folder.parent/"cache"
        cache.mkdir(exist_ok=True)
        with wave.open(str(folder/"narration.partial"),"wb") as output:
            output.setparams((1,2,22050,0,"NONE",""))
            for i,text in enumerate(parts):
                write_json(folder/"status.json",dict(status="rendering",done=i,total=total))
                cached=cached_take(folder.parent,key,text,reference[2] if key==voice.VOICE else "",speed,volume)
                if not cached.is_file():
                    if renderer is None:
                        renderer=voice.prepare_renderer(reference[:2], episode=key==voice.EPISODE, speed=speed, volume=volume)
                    take=renderer(text)
                    temp=folder/"take.tmp"
                    temp.write_bytes(take)
                    os.replace(temp,cached)
                os.link(cached,folder/(str(i)+".wav"))
                with wave.open(str(cached)) as w:
                    if i:
                        output.writeframesraw(GAP)
                    frames.append(w.getnframes())
                    output.writeframesraw(w.readframes(w.getnframes()))
                done=i+1
        os.replace(folder/"narration.partial",folder/"narration.wav")
        (folder/"input.json").unlink()
        write_json(folder/"status.json",dict(status="completed",done=done,total=total,frames=frames,speed=speed,volume=volume))
    except Exception:
        if folder.exists():
            write_json(folder/"status.json",dict(status="failed",done=done,total=total,error=f"Could not render sentence {done+1}. Try shortening it and generate again."))
        raise


if __name__=="__main__":
    work(Path(sys.argv[1]))

"""Private trial instance of the existing editor. Owner-only narration reference preparation."""
import hashlib
import io
import array
import re
import base64
import binascii
import json
import os
import secrets
import sqlite3
import subprocess
import threading
import time
import wave
from http.cookies import CookieError, SimpleCookie

import personal_voice as voice
import server
import narration_jobs as jobs

LOCK = threading.Lock()
challenges = {}
approved_reference = None  # Short-lived receipt for the last checked excerpt.
ALIGN_SLOT = threading.BoundedSemaphore(1)


class PersonalEditor(server.EditorHandler):
    def owner(self):
        jar = SimpleCookie()
        try:
            jar.load(self.headers.get("Cookie", ""))
            item = jar.get("shor_personal_owner")
            return bool(item and voice.authorized(item.value))
        except CookieError:
            return False

    def end_headers(self):
        frame_policy = "SAMEORIGIN" if self.path == "/my-voice.html" else "DENY"
        self.send_header("X-Frame-Options", frame_policy)
        if getattr(self,"new_token",None):
            self.send_header("Set-Cookie", "shor_personal_owner="+self.new_token+"; HttpOnly; SameSite=Strict; Path=/api/; Max-Age=31536000")
        super().end_headers()

    def origin_ok(self):
        port = self.server.server_port
        host = self.headers.get("Host", "")
        return host in (f"127.0.0.1:{port}", f"localhost:{port}") and self.headers.get("Origin") in (None, f"http://{host}")

    def voice_ready(self, key):
        if key == voice.EPISODE:
            return voice.backend_ready() and self.owner() and voice.has_episode()
        if key == voice.VOICE:
            return voice.backend_ready() and self.owner()
        return super().voice_ready(key)

    def can_narrate(self):
        if self.owner():
            return True
        scheme, _, token = self.headers.get("Authorization","").partition(" ")
        if scheme.lower() != "bearer" or not token:
            return False
        digest=hashlib.sha256(token.encode()).hexdigest()
        with voice.connection() as db:
            return bool(db.execute("SELECT 1 FROM api_key JOIN profile ON owner=access_hash WHERE api_key.digest=?", (digest,)).fetchone())

    def job_get(self, match):
        if not self.can_narrate():
            return self.answer(401, {"error":"Use your enrolled browser or a Shor API key."})
        folder=jobs.root()/match[1]
        try:
            state=jobs.info(folder)
        except FileNotFoundError:
            return self.answer(404, {"error":"This render has expired. Generate the script again."})
        if not match[2]:
            return self.answer(200,state)
        if state["status"]!="completed":
            return self.answer(409, {"error":"The WAV is available after rendering finishes."})
        path=folder/("narration.wav" if match[2]=="audio.wav" else match[2].split("/")[1])
        if not path.is_file():
            return self.answer(404,{"error":"Segment unavailable."})
        with path.open("rb") as f:
            size=os.fstat(f.fileno()).st_size
            start,end=0,size-1
            header=self.headers.get("Range")
            if header:
                m=re.fullmatch(r"bytes=(\d*)-(\d*)",header)
                if not m or not any(m.groups()):
                    return self.answer(416,{"error":"Invalid byte range."})
                start=int(m[1]) if m[1] else max(0,size-int(m[2]))
                end=min(int(m[2]),size-1) if m[1] and m[2] else size-1
                if start>end:
                    return self.answer(416,{"error":"Invalid byte range."})
            self.send_response(206 if header else 200)
            self.send_header("Content-Type","audio/wav")
            self.send_header("Cache-Control","private, no-store")
            self.send_header("Accept-Ranges","bytes")
            self.send_header("Content-Length",str(end-start+1))
            if header:
                self.send_header("Content-Range",f"bytes {start}-{end}/{size}")
            if self.path.endswith("?download=1"):
                self.send_header("Content-Disposition",'attachment; filename="shor-narration.wav"')
            self.end_headers()
            f.seek(start)
            remaining=end-start+1
            while remaining:
                block=f.read(min(65536,remaining))
                if not block: break
                try: self.wfile.write(block)
                except (BrokenPipeError,ConnectionResetError): break
                remaining-=len(block)

    def start_job(self):
        if not self.can_narrate():
            return self.answer(401,{"error":"Open the app in your enrolled browser or supply a Shor API key."})
        try:
            size=int(self.headers.get("Content-Length","0"))
            if not 0<size<=1_300_000:
                return self.answer(413,{"error":"Send up to 100,000 characters."})
            body=self.rfile.read(size).decode("utf-8-sig")
            if self.headers.get_content_type()=="text/plain":
                body={"script":body}
            elif self.headers.get_content_type()=="application/json":
                body=json.loads(body)
            else:
                return self.answer(415,{"error":"Send UTF-8 text/plain or JSON with a script field."})
            if not isinstance(body,dict):
                raise ValueError("Send a script field.")
            key=body.get("voice",voice.EPISODE if voice.has_episode() else voice.VOICE)
            status=jobs.start(body.get("script"),key,*server.render_settings(body),readings=body.get("readings"))
            return self.answer(202,status)
        except BlockingIOError as error:
            return self.answer(429,{"error":str(error)})
        except (ValueError,TypeError) as error:
            return self.answer(400,{"error":str(error)})
        except (OSError,subprocess.SubprocessError):
            return self.answer(503,{"error":"Could not start the local worker. Check Node and the speech environment."})

    def prepare_reference(self, action, data):
        global approved_reference
        if not self.owner():
            return self.answer(403, {"error":"Use the browser where you verified your own voice."})
        with voice.connection() as db:
            owner = db.execute("SELECT access_hash FROM profile").fetchone()[0]
        if action == "reset":
            with voice.connection() as db:
                db.execute("DELETE FROM narration_ref WHERE owner=?", (owner,))
            approved_reference = None
            return self.answer(200, {"ok":True})
        if data.get("consent") is not True:
            raise ValueError("Confirm this is your own solo voice.")
        text = data.get("transcript")
        if not isinstance(text,str) or not 2 <= len(text.strip()) <= 500:
            raise ValueError("Enter the exact words from your selected passage (up to 500 characters).")
        text = text.strip()
        raw = base64.b64decode(data.get("audio",""),validate=True)
        with wave.open(io.BytesIO(raw)) as wav:
            n = wav.getnframes()
            if wav.getparams()[:3] != (1,2,24000) or not 6*24000 <= n <= 15*24000:
                raise ValueError("Select 6–15 seconds of mono speech.")
            frames = wav.readframes(n)
            pcm = array.array("h",frames)
            if len(pcm) != n or max(map(abs,pcm)) < 500:
                raise ValueError("The excerpt is incomplete or too quiet. Choose another passage.")
            if sum(abs(x)>=32760 for x in pcm) > n*.005:
                raise ValueError("The excerpt clips. Choose a cleaner passage or reduce your recording level.")
        clean = io.BytesIO()
        with wave.open(clean,"wb") as wav:
            wav.setparams((1,2,24000,0,"NONE",""))
            wav.writeframes(frames)
        audio = clean.getvalue()
        revision = hashlib.sha256(audio + text.encode()).hexdigest()
        if action == "use":
            if not approved_reference or approved_reference[:3] != (owner,revision,data.get("receipt")) or time.monotonic()>approved_reference[3]:
                raise ValueError("Preview this exact excerpt and transcript again before using it.")
            with voice.connection() as db:
                db.execute("INSERT OR REPLACE INTO narration_ref VALUES(?,?,?,?,CURRENT_TIMESTAMP)",(owner,audio,text,revision))
            approved_reference = None
            return self.answer(200, {"ok":True})
        proc = subprocess.run([str(voice.PYTHON), str(voice.BASE/"reference_worker.py")],
            input=json.dumps({"audio":base64.b64encode(audio).decode(),"transcript":text}).encode(),capture_output=True,
            timeout=300,check=True,env=voice.private_env())
        result=json.loads(proc.stdout)
        if "error" in result:
            return self.answer(400,result)
        receipt=secrets.token_urlsafe(24)
        approved_reference=(owner,revision,receipt,time.monotonic()+1200)
        return self.answer(200,dict(result,receipt=receipt))

    def do_GET(self):
        if not self.origin_ok():
            return self.answer(403, {"error":"Open Shor Studio on this Mac."})
        match = jobs.JOB_PATH.fullmatch(self.path.partition("?")[0])
        if match:
            return self.job_get(match)
        if self.path == "/api/personal/status":
            return self.answer(200, {"enrolled": self.owner(), "prepared": bool(self.owner() and voice.reference_metadata()), "occupied": bool(voice.profile()), "ready": voice.backend_ready()})
        return super().do_GET()

    def do_POST(self):
        if not self.origin_ok():
            return self.answer(403, {"error":"Open Shor Studio on this Mac."})
        if self.path == "/api/narrations/align":
            if not self.owner():
                return self.answer(401, {"error":"Open the enrolled local browser."})
            if not ALIGN_SLOT.acquire(blocking=False):
                return self.answer(429, {"error":"The timing worker is busy."})
            try:
                length = int(self.headers.get("Content-Length", 0))
                if self.headers.get_content_type() != "application/json" or not 0 < length <= 8_000_000:
                    return self.answer(400, {"error":"Invalid alignment batch."})
                data = json.loads(self.rfile.read(length))
                if not isinstance(data, list) or not 1 <= len(data) <= 8:
                    return self.answer(400, {"error":"Align up to eight takes."})
                payload = subprocess.run([str(voice.PYTHON), str(voice.BASE/"align_words.py")],
                                         input=json.dumps(data).encode(), capture_output=True, timeout=100,
                                         check=True, env=voice.private_env())
                return self.answer(200, {"times":json.loads(payload.stdout)})
            except (OSError, ValueError, subprocess.SubprocessError):
                return self.answer(503, {"error":"Local word alignment unavailable."})
            finally:
                ALIGN_SLOT.release()
        saved_job = re.fullmatch(r"/api/narrations/([0-9a-f]{32})/keep", self.path)
        if saved_job:
            if not self.owner() or self.headers.get("X-Shor-Local") != "1":
                return self.answer(403, {"error": "Open your enrolled local browser to keep this take."})
            try:
                with jobs.LOCK:
                    folder = jobs.root() / saved_job[1]
                    if jobs.info(folder)["status"] != "completed":
                        return self.answer(409, {"error": "Wait for this narration to finish."})
                    (folder / "saved-project").touch()
                return self.answer(200, {"saved": True})
            except FileNotFoundError:
                return self.answer(404, {"error": "This narration has expired."})
            except (OSError, ValueError):
                return self.answer(503, {"error": "Could not retain the project audio on this device."})
        if self.path == "/api/narrations/review":
            if not self.can_narrate():
                return self.answer(401, {"error":"Use the enrolled browser."})
            try:
                length = int(self.headers.get("Content-Length", 0))
                if not 0 < length <= 1_300_000:
                    return self.answer(413, {"error":"Invalid review size."})
                body = json.loads(self.rfile.read(length))
                if not isinstance(body, dict):
                    raise ValueError("Send the narration ID, voice and lines.")
                return self.answer(200, jobs.review(body.get("job"), body.get("voice"), body.get("segments")))
            except FileNotFoundError:
                return self.answer(404, {"error":"Saved narration unavailable."})
            except (TypeError, ValueError):
                return self.answer(400, {"error":"Invalid narration review."})
        if self.path == "/api/narrations":
            return self.start_job()
        reference_action = re.fullmatch(r"/api/personal/reference/(preview|use|reset)",self.path)
        if not reference_action and self.path not in ("/api/personal/api-key","/api/personal/challenge", "/api/personal/verify", "/api/personal/forget"):
            return super().do_POST()
        if self.headers.get_content_type() != "application/json" or self.headers.get("X-Shor-Local") != "1":
            return self.answer(403, {"error":"Use the local enrollment page."})
        try:
            n = int(self.headers.get("Content-Length","0"))
            if not 0 < n <= (1_000_000 if reference_action else 900000):
                raise ValueError("Invalid recording size.")
            payload = json.loads(self.rfile.read(n))
            if not isinstance(payload, dict):
                raise ValueError("Invalid request.")
            with LOCK:
                if reference_action:
                    return self.prepare_reference(reference_action[1],payload)
                if self.path.endswith("/api-key"):
                    if not self.owner():
                        return self.answer(403,{"error":"Create a key in the enrolled browser."})
                    token=secrets.token_urlsafe(32)
                    with voice.connection() as db:
                        db.execute("INSERT OR REPLACE INTO api_key SELECT access_hash,? FROM profile WHERE id=1",(hashlib.sha256(token.encode()).hexdigest(),))
                    return self.answer(200,{"key":token})
                if self.path.endswith("/forget"):
                    if not self.owner():
                        return self.answer(403, {"error":"Use the browser where you enrolled."})
                    jobs.revoke()
                    voice.forget()
                    challenges.clear()
                    return self.answer(200, {"ok":True})
                if voice.profile():
                    raise ValueError("A voice is already enrolled.")
                if not voice.backend_ready():
                    raise ValueError("Local speech model is not ready.")
                if self.path.endswith("/challenge"):
                    nonce = secrets.token_hex(20)
                    digits = [str(secrets.randbelow(10)) for _ in range(6)]
                    challenges.clear()
                    challenges[nonce] = (time.monotonic()+300, digits, 3)
                    return self.answer(200, {"id":nonce, "code":" ".join(digits), "line":voice.INTRO})
                nonce = payload.get("id","")
                attempt = challenges.get(nonce)
                if not attempt or attempt[0] < time.monotonic():
                    return self.answer(400, {"error":"This code expired. Choose Show my line for a new one.", "expired":True})
                if payload.get("consent") is not True:
                    raise ValueError("Confirm consent before recording.")
                expires, digits, remaining = attempt
                if remaining == 1:
                    challenges.pop(nonce)
                else:
                    challenges[nonce] = (expires, digits, remaining - 1)
                audio = base64.b64decode(payload.get("audio",""),validate=True)
                voice.validate_audio(audio)
                sample = voice.code_audio(audio, payload.get("boundary"))
                heard = voice.heard_digits(voice.run_worker("verify", sample, 120).decode())
                if heard != "".join(digits):
                    observed = " ".join(heard[:16]) if heard else "no digits"
                    action = "Choose Show my line for a fresh code." if remaining == 1 else "Tap Record to try the same code again."
                    return self.answer(400, {"error":"The microphone check heard " + observed + ". " + action, "expired":remaining == 1})
                challenges.clear()
                self.new_token = secrets.token_urlsafe(32)
                voice.save(audio, digits, self.new_token)
                return self.answer(200, {"ok":True})
        except (ValueError, TypeError, binascii.Error, wave.Error, EOFError):
            import sys
            return self.answer(400, {"error":str(sys.exc_info()[1])[:160]})
        except (OSError, sqlite3.Error, subprocess.SubprocessError):
            message = "Reference preview unavailable. Check the personal worker dependencies in docs/voices.md and retry." if reference_action else "Local verification could not finish. Please try again."
            return self.answer(503, {"error":message})


preset_render = server.render


def render(text, key, regenerate=False, speed=1, volume=1):
    if key not in (voice.VOICE, voice.EPISODE):
        return preset_render(text, key, regenerate=regenerate, speed=speed, volume=volume)
    if not LOCK.acquire(blocking=False):
        raise BlockingIOError("The personal voice worker is busy. Retry when it finishes.")
    try:
        return jobs.render_line(text, key, regenerate=regenerate, speed=speed, volume=volume)
    finally:
        LOCK.release()


if __name__ == "__main__":
    os.umask(0o077)
    server.VOICES[voice.VOICE] = {"name":"আমার কণ্ঠ · My voice", "detail":"Private synthetic narration"}
    server.VOICES[voice.EPISODE] = {"name":"Rafi","detail":"Private · Episode 6 reference"}
    server.render = render
    server.EditorHandler = PersonalEditor
    server.serve(int(os.environ.get("SHOR_PERSONAL_PORT","8766")))

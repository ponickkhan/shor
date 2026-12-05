"""Single-user loopback trial. Only a fresh, locally verified enrollment can render."""
import episode_readings
import hashlib
import io
import os
import re
import audioop
from pathlib import Path
import secrets
import sqlite3
import subprocess
import sys
import wave

BASE = Path(__file__).resolve().parent
MODEL = BASE / "models/own-omnivoice"
PYTHON = BASE / ".own-venv/bin/python"
HOME = Path(os.environ.get("SHOR_PERSONAL_DATA_DIR", Path.home() / "Library/Application Support/Shor Studio/Personal Voice"))
VOICE = "bn-personal"
EPISODE = "bn-personal-episode"
INTRO = "আমি আমার নিজের কণ্ঠে রিল বানাতে চাই।"
DIGITS = "zero one two three four five six seven eight nine".split()
DIGIT_READINGS = dict(zip(DIGITS, "0123456789"))
DIGIT_READINGS.update({"oh":"0", "o":"0", "won":"1", "to":"2", "too":"2", "tree":"3",
                       "for":"4", "fore":"4", "ate":"8"})



def backend_ready():
    required = ("config.json","model.safetensors","tokenizer.json","audio_tokenizer/model.safetensors","audio_tokenizer/preprocessor_config.json","audio_tokenizer/config.json")
    return PYTHON.is_file() and all((MODEL / name).is_file() for name in required)


def connection():
    HOME.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(HOME / "enrollment.sqlite3")
    os.chmod(HOME / "enrollment.sqlite3", 0o600)
    db.execute("PRAGMA secure_delete=ON")
    db.execute("CREATE TABLE IF NOT EXISTS profile (id INTEGER PRIMARY KEY CHECK(id=1), audio BLOB, transcript TEXT, created TEXT, digest TEXT, access_hash TEXT)")
    db.execute("CREATE TABLE IF NOT EXISTS episode_ref (owner TEXT PRIMARY KEY, audio BLOB NOT NULL, transcript TEXT NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS api_key (owner TEXT PRIMARY KEY, digest TEXT NOT NULL)")
    db.execute("CREATE TABLE IF NOT EXISTS narration_ref (owner TEXT PRIMARY KEY, audio BLOB NOT NULL, transcript TEXT NOT NULL, revision TEXT NOT NULL, created TEXT NOT NULL)")
    return db


def profile():
    if not (HOME / "enrollment.sqlite3").is_file():
        return None
    with connection() as db:
        return db.execute("SELECT audio,transcript FROM profile WHERE id=1").fetchone()


def narration_reference():
    with connection() as db:
        return db.execute("""SELECT COALESCE(r.audio,p.audio),COALESCE(r.transcript,p.transcript),
            COALESCE(r.revision,'') FROM profile p LEFT JOIN narration_ref r ON r.owner=p.access_hash""").fetchone()


def reference_metadata():
    with connection() as db:
        return db.execute("SELECT revision,narration_ref.created FROM narration_ref JOIN profile ON owner=access_hash").fetchone()


def has_episode():
    with connection() as db:
        return bool(db.execute("SELECT 1 FROM episode_ref JOIN profile ON owner=access_hash").fetchone())


def episode_reference():
    with connection() as db:
        return db.execute("SELECT e.audio,e.transcript FROM episode_ref e JOIN profile p ON e.owner=p.access_hash").fetchone()


def authorized(token):
    if not token or not (HOME / "enrollment.sqlite3").is_file():
        return False
    with connection() as db:
        return bool(db.execute("SELECT 1 FROM profile WHERE access_hash=?", (hashlib.sha256(token.encode()).hexdigest(),)).fetchone())


def prompt(digits):
    return " ".join(DIGITS[int(d)] for d in digits) + ". " + INTRO


def heard_digits(transcript):
    # Whisper alternates between spelling out numbers and formatting them as a single numeral.
    pieces = re.findall(r"[0-9]+|[a-z]+", transcript.lower())
    return "".join(DIGIT_READINGS.get(piece, piece if piece.isdecimal() else "") for piece in pieces)


def code_audio(recording, boundary):
    with wave.open(io.BytesIO(recording)) as w:
        if type(boundary) is not int or not 12000 <= boundary <= w.getnframes() - 16000:
            raise ValueError("Read the code, tap Continue, then record the Bangla sentence.")
        code = w.readframes(boundary)
        narration = w.readframes(w.getnframes() - boundary)
    for part, label in ((code,"code"), (narration,"Bangla sentence")):
        blocks = (part[i:i+640] for i in range(0,len(part),640))
        if sum(audioop.rms(block, 2) > 75 for block in blocks) < 15:
            raise ValueError("The " + label + " sounded silent. Check the microphone input and record again.")
    out = io.BytesIO()
    with wave.open(out,"wb") as w:
        w.setparams((1,2,16000,0,"NONE",""))
        w.writeframes(code)
    return out.getvalue()


def save(audio, words, token):
    with connection() as db:
        db.execute("INSERT INTO profile VALUES(1,?,?,CURRENT_TIMESTAMP,?,?)", (audio, prompt(words), hashlib.sha256(audio).hexdigest(), hashlib.sha256(token.encode()).hexdigest()))


def forget():
    with connection() as db:
        db.execute("DELETE FROM narration_ref")
        db.execute("DELETE FROM episode_ref")
        db.execute("DELETE FROM api_key")
        db.execute("DELETE FROM profile")


def private_env():
    return dict(os.environ, HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1", PYTORCH_ENABLE_MPS_FALLBACK="1", TOKENIZERS_PARALLELISM="false")


def run_worker(mode, data, timeout, *settings):
    return subprocess.run([str(PYTHON), str(Path(__file__).resolve()), mode, *map(str,settings)], input=data, capture_output=True, check=True, timeout=timeout, env=private_env()).stdout


def validate_audio(data):
    with wave.open(io.BytesIO(data)) as w:
        if (w.getnchannels(), w.getsampwidth(), w.getframerate()) != (1, 2, 16000) or not 3*16000 <= w.getnframes() <= 20*16000:
            raise ValueError("Record between 3 and 20 seconds.")
        if len(w.readframes(w.getnframes())) != 2*w.getnframes():
            raise ValueError("Incomplete recording.")


def recognize(data):
    import numpy as np
    from transformers import pipeline
    with wave.open(io.BytesIO(data)) as w:
        samples = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype("float32") / 32768
    recognizer = pipeline("automatic-speech-recognition", model="openai/whisper-base", device="cpu")
    return recognizer(samples, generate_kwargs={"language":"en","task":"transcribe","max_new_tokens":100})["text"]


def prepare_renderer(reference, episode=False, seed=621, speed=1, volume=1):
    import numpy as np
    import torch
    from scipy.signal import resample_poly
    from omnivoice import OmniVoice
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    model = OmniVoice.from_pretrained(str(MODEL), device_map=device, dtype=torch.float16 if device=="mps" else torch.float32)
    blob, transcript = reference
    with wave.open(io.BytesIO(blob)) as w:
        samples = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype("float32") / 32768
        prompt = model.create_voice_clone_prompt(ref_audio=(torch.from_numpy(samples),w.getframerate()),ref_text=transcript)

    def render(text):
        options = {"speed":0.8} if episode else {}
        if episode and text.strip() in ("তোমার অর্ডারে বলল বারো মিনিট।","তোমার অর্ডারে বলল, বারো মিনিট।"):
            text="তোমার অর্ডারে বললো, বারো মিনিট।"
            options={"duration":2.15}
        if episode:
            torch.manual_seed(seed)
            if device=="mps":
                torch.mps.manual_seed(seed)
        with torch.inference_mode():
            parts = episode_readings.phrases(text) if episode else [text]
            chunks = []
            exclamation = episode and episode_readings.is_cork_exclamation(text)
            shots_line = episode and episode_readings.is_shots_line(text)
            decimal_change = episode and episode_readings.is_decimal_change(text)
            len_line = episode and episode_readings.is_len_line(text)
            for index, part in enumerate(parts):
                language = "bn"
                if shots_line:
                    # Render everything before the comma together so the model can connect the words.
                    options = {"duration":(1.38,1.25)[index]}
                    torch.manual_seed(seed)
                if len_line:
                    options = {"duration":0.94} if index == 0 else {"speed":0.8}
                if exclamation:
                    # A quick opening reaction and a separate, more deliberate landing.
                    options = {"duration":0.92 if index==0 else 1.55}
                timing = options.copy()
                if speed != 1:
                    if "duration" in timing:
                        timing["duration"] /= speed
                    else:
                        timing["speed"] = timing.get("speed",1) * speed
                audio = model.generate(text=part, language=language, num_step=24, voice_clone_prompt=prompt, **timing)[0]
                chunk = resample_poly(np.asarray(audio).flatten(),147,160)
                if not chunk.size or not np.isfinite(chunk).all() or np.max(np.abs(chunk)) < .001:
                    raise ValueError("Empty synthesis")
                if shots_line or decimal_change or len_line:
                    # Time the join from the spoken edges of the two clauses.
                    speech = np.flatnonzero(np.abs(chunk) > 0.009)
                    if speech.size:
                        padding = 220
                        chunk=chunk[max(0,speech[0]-padding):speech[-1]+padding+1].copy()
                        edge=min(100,len(chunk)//2)
                        if edge:
                            chunk[:edge]*=np.linspace(0,1,edge)
                            chunk[-edge:]*=np.linspace(1,0,edge)
                if exclamation and index == 0:
                    # Lift the opening by about one semitone, with a slight acceleration.
                    chunk = resample_poly(chunk, 17, 18)
                if chunks:
                    pause_ms = 120 if exclamation else episode_readings.PAUSE_MS
                    if shots_line:
                        pause_ms = 220
                    if decimal_change:
                        pause_ms = 85
                    if len_line:
                        pause_ms = 45
                    chunks.append(np.zeros(round(22050*pause_ms/(1000*speed))))
                chunks.append(chunk)
        samples = np.concatenate(chunks)
        output = io.BytesIO()
        with wave.open(output,"wb") as w:
            w.setparams((1,2,22050,0,"NONE",""))
            w.writeframes((np.clip(samples*volume,-1,1)*32767).astype("<i2").tobytes())
        return output.getvalue()
    return render


def make_take(text, reference):
    return prepare_renderer(reference)(text)


if __name__ == "__main__":
    mode = sys.argv[1]
    if mode == "verify":
        print(recognize(sys.stdin.buffer.read()))
    elif mode in ("render","episode","episode-retake"):
        episode = mode in ("episode", "episode-retake")
        current = episode_reference() if episode else narration_reference()
        if current is None:
            raise SystemExit("Enrollment required")
        seed = secrets.randbits(32) if mode == "episode-retake" else 621
        speed, volume = map(float, sys.argv[2:]) if len(sys.argv) > 2 else (1, 1)
        render = prepare_renderer(current[:2], episode=episode, seed=seed, speed=speed, volume=volume)
        sys.stdout.buffer.write(render(sys.stdin.buffer.read().decode()))

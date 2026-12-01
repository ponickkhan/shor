"""Exercise the installed Bengali voice on every evaluation prompt and check API failures."""
import csv
import io
import json
from pathlib import Path
import sys
import threading
import urllib.error
import urllib.request
import wave
from http.server import ThreadingHTTPServer

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from server import EditorHandler, render


def verify():
    with (ROOT / "evaluation.tsv").open(encoding="utf8", newline="") as f:
        prompts = list(csv.DictReader(f, delimiter="\t"))
    assert len(prompts) == 30 and len({r["id"] for r in prompts}) == 30
    total = 0
    for prompt in prompts:
        data = render(prompt["script"], "bn-steady")
        with wave.open(io.BytesIO(data)) as wav:
            assert (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) == (1, 2, 22050)
            assert wav.getnframes() > 1000 and any(wav.readframes(wav.getnframes()))
            total += wav.getnframes()
    print(f"PASS 30 original prompts · {total/22050:.1f} seconds of nonempty PCM", flush=True)
    with ThreadingHTTPServer(("127.0.0.1",0),EditorHandler) as server:
        server.has_speech = False
        threading.Thread(target=server.serve_forever,daemon=True).start()
        base = f"http://127.0.0.1:{server.server_port}"
        try:
            assert json.load(urllib.request.urlopen(base + "/api/voices"))["voices"] == []
            for text, voice, code in [("","bn-steady",400),("বাংলা","unknown",400),
                                      ("ক"*1601,"bn-steady",400),("বাংলা","bn-steady",503)]:
                req = urllib.request.Request(base+"/api/render",json.dumps({"text":text,"voice":voice}).encode(),
                                             headers={"Content-Type":"application/json"})
                try:
                    urllib.request.urlopen(req)
                except urllib.error.HTTPError as error:
                    assert error.code == code, error.code
                else:
                    raise AssertionError("Unexpected success")
            print("PASS missing engine, empty text, oversized segment, unknown preset")
        finally:
            server.shutdown()


if __name__ == "__main__":
    verify()

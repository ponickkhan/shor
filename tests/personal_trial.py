"""Exercise the private editor in Chrome with an artificial formant-voice mic fixture."""
import itertools
import base64
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import wave

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import personal_server as trial
import personal_voice as voice
import server
from http.server import ThreadingHTTPServer

def mic_file(path):
    # eSpeak formant fixture. No human voice or episode audio enters this test.
    maker = r"""
import engine, inspect, io, sys, wave, audioop
fn = inspect.getsource(engine.synthesize).replace('b"bn"', 'language')
scope = dict(engine.__dict__)
exec(fn,scope)
parts=[]
for language,text in [(b"en","One. Five. Two. Eight. Three. Nine."),(b"bn","আমি আমার নিজের কণ্ঠে রিল বানাতে চাই।")]:
    scope['language']=language
    with wave.open(io.BytesIO(scope['synthesize'](text,"bn-steady"))) as wav:
        parts.append(wav.readframes(wav.getnframes()))
pcm=b'\0\0'*11025+parts[0]+b'\0\0'*22050+parts[1]+b'\0\0'*4410
print((11025+len(parts[0])/2+11025)/22050)
with wave.open(sys.argv[1],"wb") as w:
    w.setparams((1,2,44100,0,'NONE',''))
    w.writeframes(audioop.ratecv(pcm,2,1,22050,44100,None)[0])
"""
    boundary = float(subprocess.check_output([str(ROOT/".venv/bin/python"),"-c",maker,str(path)],cwd=ROOT,text=True))
    with wave.open(str(path)) as w:
        return boundary, w.getnframes()/w.getframerate()

def main():
    with tempfile.TemporaryDirectory() as directory:
        tmp = Path(directory)
        voice.HOME = tmp/"profile"
        original_worker = voice.run_worker
        def isolated_worker(mode, data, timeout, *settings):
            if mode != "render":
                return original_worker(mode,data,timeout,*settings)
            # Fresh, isolated profile across the worker boundary.
            code = "import personal_voice as v,sys;from pathlib import Path;v.HOME=Path(sys.argv[1]);sys.stdout.buffer.write(v.prepare_renderer(v.profile(),speed=float(sys.argv[2]),volume=float(sys.argv[3]))(sys.stdin.buffer.read().decode()))"
            p=subprocess.run([str(voice.PYTHON),"-c",code,str(voice.HOME),*map(str,settings or (1,1))],cwd=ROOT,input=data,stdout=subprocess.PIPE,env=voice.private_env(),timeout=timeout,check=True)
            return p.stdout
        voice.run_worker = isolated_worker
        digits = itertools.cycle((1,5,2,8,3,9))
        trial.secrets.randbelow = lambda _:next(digits)
        server.render = trial.render
        server.VOICES[voice.VOICE]={"name":"My voice","detail":"Test"}
        http = ThreadingHTTPServer(("127.0.0.1",0),trial.PersonalEditor)
        http.has_neural = True
        http.has_speech = True
        threading.Thread(target=http.serve_forever,daemon=True).start()
        url = "http://127.0.0.1:"+str(http.server_port)
        path = tmp/"microphone.wav"
        boundary, duration = mic_file(path)
        with sync_playwright() as p:
            browser=p.chromium.launch(executable_path="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",args=["--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream","--use-file-for-fake-audio-capture="+str(path)+"%noloop"])
            page=browser.new_page(accept_downloads=True)
            page.goto(url+"/my-voice.html");page.wait_for_selector("iframe[name=voice-booth]")
            booth=page.frame(name="voice-booth");booth.click("#personalRow")
            assert voice.heard_digits("1, five, two, 8-3-9.") == "152839"
            # Feed a genuinely incorrect spoken code to the isolated endpoint first.
            headers={"X-Shor-Local":"1"}
            bad=page.request.post(url+"/api/personal/challenge",headers=headers,data={}).json()
            expiry, _, count=trial.challenges[bad["id"]]
            trial.challenges[bad["id"]] = (expiry, list("666666"), count)
            wav = subprocess.check_output(["ffmpeg","-v","error","-i",str(path),"-ar","16000","-f","s16le","-"])
            buf=io.BytesIO()
            with wave.open(buf,"wb") as w:
                w.setparams((1,2,16000,0,"NONE","")); w.writeframes(wav)
            mismatch=page.request.post(url+"/api/personal/verify",headers=headers,data={"id":bad["id"],"consent":True,"audio":base64.b64encode(buf.getvalue()).decode(),"boundary":int(boundary*16000)})
            assert mismatch.status == 400 and "1 5 2 8 3 9" in mismatch.json()["error"], mismatch.text()
            assert not voice.profile() and not mismatch.json()["expired"]
            print("Wrong code rejected; locally heard digits reported; retry available",flush=True)
            booth.check("#consent")
            booth.click("#start"); booth.click("#record")
            booth.wait_for_selector("#next")
            booth.wait_for_timeout(int(boundary*1000))
            booth.click("#next")
            booth.wait_for_timeout(int((duration-boundary+.35)*1000))
            booth.click("#stop")
            try:
                expect(booth.locator("#active")).to_be_visible(timeout=180000)
            except Exception:
                print("Enrollment result:",booth.locator("#status").inner_text(),flush=True)
                raise
            print("Recorded challenge accepted by offline recognizer",flush=True)
            outsider=browser.new_context()
            response=outsider.request.post(url+"/api/render",data={"voice":voice.VOICE,"text":"বাংলা"})
            assert response.status==503
            page.goto(url.rstrip("/")+"/editor.html"); page.select_option("#voice",voice.VOICE)
            page.fill("#source","আজকের রিলে দেখাই। আবার শুনি।"); page.click("#split")
            page.click("#renderAll")
            expect(page.locator("#playAll")).to_be_enabled(timeout=600000)
            page.click("#openExport")
            with page.expect_download() as saved:
                page.click("#export")
            with wave.open(str(saved.value.path())) as w:
                assert (w.getframerate(),w.getsampwidth(),w.getnchannels())==(22050,2,1)
                assert w.getnframes()>22050
                print("Exported two rendered Bengali segments:",round(w.getnframes()/22050,2),"seconds",flush=True)
            page.click("#voiceRoomLink");page.wait_for_selector("iframe[name=voice-booth]")
            booth=page.frame(name="voice-booth");booth.get_by_text("Voice settings",exact=True).click();page.once("dialog",lambda dialog:dialog.accept());booth.click("#forget")
            expect(booth.locator("#setup")).to_be_visible()
            assert voice.profile() is None
            print("Reference deletion verified",flush=True)
            browser.close()
        http.shutdown()

if __name__=="__main__":
    main()

"""Exercise private reference preparation with generated speech and an isolated enrollment."""
import base64
import io
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import time
import wave

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import personal_voice as voice

WORDS = "আজ আমরা একটা ছোট গল্প শুনব। কেউ প্রশ্ন করলে আমি একটু থামি। তারপর আবার কথা বলি।"
HEADERS = {"X-Shor-Local":"1"}


def fixture(variant):
    maker = """import sys,engine,inspect
scope=dict(engine.__dict__)
code=inspect.getsource(engine.synthesize).replace('b"bn"','language')
scope['language']=sys.argv[1].encode()
exec(code,scope)
sys.stdout.buffer.write(scope['synthesize'](sys.stdin.read(),'bn-steady'))"""
    return subprocess.check_output([str(ROOT/".venv/bin/python"),"-c",maker,variant],input=WORDS.encode(),cwd=ROOT)


def convert(blob,rate):
    return subprocess.check_output(["ffmpeg","-loglevel","error","-i","pipe:0","-ar",str(rate),"-ac","1","-f","s16le","pipe:1"],input=blob)


def wav(pcm, rate):
    file=io.BytesIO()
    with wave.open(file,"wb") as w:
        w.setparams((1,2,rate,0,"NONE",""));w.writeframes(pcm)
    return file.getvalue()


def main():
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as p:
        base=Path(tmp);voice.HOME=base/"profile"
        audio=fixture("bn"); anchor=wav(convert(audio,16000),16000)
        cookie=secrets.token_urlsafe(24)
        voice.save(anchor,list("123456"),cookie)
        path=base/"original.wav";path.write_bytes(audio)
        mic=base/"mic.wav";mic.write_bytes(wav(convert(audio,44100),44100))
        with socket.socket() as s:
            s.bind(("127.0.0.1",0));port=s.getsockname()[1]
        env=dict(os.environ,SHOR_PERSONAL_DATA_DIR=str(voice.HOME),SHOR_PERSONAL_PORT=str(port))
        proc=subprocess.Popen([str(ROOT/".venv/bin/python"),"-u","personal_server.py"],env=env,cwd=ROOT,stdout=subprocess.PIPE,text=True)
        try:
            url=f"http://127.0.0.1:{port}"
            assert url in proc.stdout.readline()
            browser=p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH","/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),args=["--use-fake-ui-for-media-stream","--use-fake-device-for-media-stream","--use-file-for-fake-audio-capture="+str(mic)])
            ctx=browser.new_context(permissions=["microphone"])
            outside=browser.new_context()
            def post(ctx,action,data):
                return ctx.request.post(url+"/api/personal/reference/"+action,headers=HEADERS,data=data,timeout=300000)
            assert post(outside,"reset",{}).status==403
            ctx.add_cookies([dict(name="shor_personal_owner",value=cookie,domain="127.0.0.1",path="/api/")])
            page=ctx.new_page();page.goto(url.rstrip("/")+"/editor.html")
            page.click("#voiceRoomLink")
            page.wait_for_selector("iframe[name=voice-booth]")
            booth = page.frame(name="voice-booth")
            booth.click("#personalRow")
            expect(booth.locator("#active")).to_be_visible()
            expect(booth.locator("#setup")).to_be_hidden()
            expect(page.locator("#scriptWorkspace")).to_be_visible()
            if os.environ.get("SHOR_VOICE_SCREENSHOT"):
                page.screenshot(path=os.environ["SHOR_VOICE_SCREENSHOT"])
            page.set_viewport_size({"width":390,"height":844})
            expect(booth.locator("#library")).to_be_hidden()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            booth.click("#libraryToggle");booth.fill("#voiceSearch","no such voice")
            expect(booth.locator("#noVoices")).to_be_visible()
            booth.fill("#voiceSearch","");preset=booth.locator('.catalog button[data-voice="bn-arko"]')
            preset.click()
            expect(booth.locator("#voiceSettings")).to_be_visible()
            booth.fill("#voiceAlias","Studio narrator")
            booth.locator("#voiceSpeed").fill("120")
            booth.locator("#voiceLevel").fill("80")
            expect(booth.locator("#sampleText")).to_have_text(page.locator("#source").input_value().splitlines()[0])
            with page.expect_request("**/api/render") as preview:
                booth.click("#voicePlay")
            assert preview.value.post_data_json == {"voice":"bn-arko","text":booth.locator("#sampleText").text_content(),"speed":1.2,"volume":0.8}
            booth.wait_for_function("document.querySelector('#voiceAudio').currentTime > 0")
            booth.locator("#pronunciationSettings summary").click()
            booth.click("#addReading")
            booth.locator('[data-field="written"]').fill("API")
            booth.locator('[data-field="spoken"]').fill("এ পি আই")
            booth.fill("#practiceLine","API ও APIs।")
            for action, expected in [("hearOriginal","API ও APIs।"),("hearReading","এ পি আই ও APIs।")]:
                with page.expect_request("**/api/render") as reading:
                    booth.click("#"+action)
                assert reading.value.post_data_json["text"] == expected
                booth.wait_for_function("document.querySelector('#voiceAudio').currentTime > 0")
            booth.click("#useVoice")
            expect(page.locator("#voice")).to_have_value("bn-arko")
            page.click("#voiceRoomLink")
            page.set_viewport_size({"width":1280,"height":800})
            page.click("#editorRoomLink")
            page.click("#lineView")
            line=page.locator(".words").nth(1)
            line.fill("দ্বিতীয় লাইন।")
            page.click("#voiceRoomLink")
            booth.locator('#usedVoices button[data-voice="bn-arko"]').click()
            expect(booth.locator("#voiceAlias")).to_have_value("Studio narrator")
            expect(booth.locator("#voiceSpeed")).to_have_value("120")
            expect(booth.locator('[data-field="spoken"]')).to_have_value("এ পি আই")
            expect(booth.locator("#useVoice")).to_have_text("Use for line 02")
            expect(booth.locator("#sampleText")).to_have_text("দ্বিতীয় লাইন।")
            booth.click("#useVoice")
            expect(line).to_have_value("দ্বিতীয় লাইন।")
            expect(page.locator("#lineVoice")).to_have_value("bn-arko")
            expect(page.locator(".take[data-active=true] .words")).to_have_value("দ্বিতীয় লাইন।")
            page.go_back()
            expect(page.locator("#voiceWorkspace")).to_be_visible()
            booth.click("#personalRow")
            booth.click("#refRecord");expect(booth.locator("#refRecord")).to_have_text("Finish recording")
            expect(booth.locator("#monitorLabel")).to_have_text("Recording")
            booth.wait_for_function("parseFloat(document.querySelector('#refRecord').style.getPropertyValue('--mic-level'))>0")
            page.wait_for_timeout(6800)
            assert booth.evaluate("document.querySelector('#elapsed').textContent!=='00:00' && document.querySelector('#refRecord').dataset.micTime===document.querySelector('#elapsed').textContent")
            booth.click("#refRecord")
            expect(booth.locator("#excerptFields")).to_be_visible(timeout=10000)
            assert booth.locator("#refRecord").get_attribute("data-mic-time") is None
            assert booth.locator("#refEnd").input_value() and booth.locator("#refText").input_value()
            booth.locator("#refFile").set_input_files(str(path));expect(booth.locator("#refText")).to_have_value("")
            expect(booth.locator("#monitorLabel")).to_have_text("Selected excerpt")
            booth.fill("#refText",WORDS)
            expect(page.locator("#editorHistory")).to_be_visible()
            expect(booth.get_by_role("button",name="Undo",exact=True)).to_have_count(0)
            page.click("#editorRoomLink")
            expect(page.locator("#lineView")).to_have_attribute("aria-pressed","true")
            page.click("#voiceRoomLink");expect(booth.locator("#refText")).to_have_value(WORDS)
            booth.check("#refConsent")
            booth.click("#hearExcerpt");booth.wait_for_function("!document.querySelector('#sourcePlayer').paused")
            with page.expect_request("**/api/personal/reference/preview") as sent:
                booth.click("#refPreview")
            expect(booth.locator("#refUse")).to_be_visible(timeout=300000)
            booth.locator("#refResultPlayer").evaluate("a=>a.play()")
            booth.wait_for_function("document.querySelector('#refResultPlayer').currentTime>0")
            assert not voice.reference_metadata()
            data=sent.value.post_data_json
            assert post(ctx,"use",dict(data,receipt="invalid")).status==400
            booth.click("#refUse");expect(booth.locator("#referenceState")).to_contain_text("prepared narration")
            original=voice.narration_reference()
            assert original[1]==WORDS and original[2] and voice.profile()[0]==anchor
            assert post(ctx,"preview",dict(data,consent=False)).status==400
            assert post(ctx,"preview",dict(data,audio=base64.b64encode(wav(bytes(24000*2*7),24000)).decode())).status==400
            other=wav(convert(fixture("bn+whisper"),24000)[:15*24000*2],24000)
            mismatch=post(ctx,"preview",dict(data,audio=base64.b64encode(other).decode()))
            assert mismatch.status==400, mismatch.status
            assert voice.narration_reference()==original
            res=ctx.request.post(url+"/api/narrations",data={"voice":voice.VOICE,"script":"আজ আবার শুনি।","speed":1.2,"volume":0})
            assert res.status==202, res.text()
            for _ in range(150):
                state=ctx.request.get(url+res.json()["status_url"]).json()
                if state["status"] in ("completed","failed"):break
                time.sleep(2)
            assert state["status"]=="completed",state
            assert state["speed"] == 1.2 and state["volume"] == 0
            with wave.open(io.BytesIO(ctx.request.get(url+state["download_url"]).body())) as rendered:
                assert rendered.getnframes() > 0 and not any(rendered.readframes(rendered.getnframes()))
            page.reload();page.wait_for_selector("iframe[name=voice-booth]")
            booth=page.frame(name="voice-booth");booth.click("#personalRow");booth.get_by_text("Voice settings",exact=True).click();expect(booth.locator("#refReset")).to_be_visible()
            page.once("dialog",lambda dialog:dialog.accept());booth.click("#refReset")
            expect(booth.locator("#refReset")).to_be_hidden()
            assert voice.narration_reference()==(*voice.profile(),"")
            browser.close()
            print("PASS record, import, speaker/consent checks, audible preview, approval, full render, persistence and restore",flush=True)
        finally:
            proc.terminate();proc.wait()


if __name__=="__main__":
    main()

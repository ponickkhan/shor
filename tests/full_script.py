"""End-to-end browser, API and long WAV checks using an isolated synthetic voice."""
import hashlib
import io
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import wave

from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import personal_voice as voice


def pcm(raw):
    with wave.open(io.BytesIO(raw)) as w:
        assert (w.getnchannels(),w.getsampwidth(),w.getframerate())==(1,2,22050)
        return w.readframes(w.getnframes())


def run():
    with tempfile.TemporaryDirectory() as tmp:
        sandbox=Path(tmp)
        port_socket=socket.socket();port_socket.bind(("127.0.0.1",0))
        port=port_socket.getsockname()[1];port_socket.close()
        voice.HOME=sandbox/"voice"
        env=dict(os.environ,SHOR_PERSONAL_DATA_DIR=str(voice.HOME),SHOR_PERSONAL_PORT=str(port))
        cookie=secrets.token_urlsafe(24)
        artificial=subprocess.check_output([str(ROOT/".venv/bin/python"),"engine.py","bn-steady"],input="আমার নিজের একটি ছোট বাক্য।".encode(),cwd=ROOT)
        voice.save(artificial,["1","2","3","4","5","6"],cookie)
        with voice.connection() as db:
            db.execute("INSERT INTO episode_ref SELECT access_hash,?,? FROM profile",(artificial,"আমার নিজের একটি ছোট বাক্য।"))
        url=f"http://127.0.0.1:{port}"
        proc=subprocess.Popen([str(ROOT/".venv/bin/python"),"personal_server.py"],env=env,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
        try:
            assert url in proc.stdout.readline()
            with sync_playwright() as p:
                browser=p.chromium.launch(executable_path="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
                ctx=browser.new_context(accept_downloads=True)
                ctx.add_cookies([dict(name="shor_personal_owner",value=cookie,domain="127.0.0.1",path="/api/",httpOnly=True)])
                page=ctx.new_page()
                page.goto(url+"/local-api.html")
                page.click("#issue");expect(page.locator("#key")).to_be_visible()
                key=page.locator("#key").input_value()
                api=p.request.new_context(base_url=url,extra_http_headers={"Authorization":"Bearer "+key})
                unauth=p.request.new_context(base_url=url)
                assert unauth.post("/api/narrations",data={"script":"আজ।"}).status==401
                assert api.post("/api/narrations",data={"script":" "}).status==400
                page.goto(url.rstrip("/")+"/editor.html")
                page.click("#voiceButton")
                page.locator("#voiceMenu").get_by_role("menuitemradio", name="Rafi", exact=False).click()
                expect(page.locator("#voice")).to_have_value(voice.EPISODE)
                original=["আজ শুরু করি।","এবার শুনি।"]
                page.evaluate("""text=>{
                  const dt=new DataTransfer();
                  dt.items.add(new File([text],"script.txt",{type:"text/plain"}));
                  document.querySelector(".scriptbox").dispatchEvent(new DragEvent("drop",{bubbles:true,cancelable:true,dataTransfer:dt}));
                }""","\n".join(original))
                expect(page.locator("#source")).to_have_value("\n".join(original))
                page.click("#generate");page.wait_for_function("!!project.pendingJob")
                conflict=api.post("/api/narrations",data={"script":"আরেকটা কাজ।"})
                assert conflict.status==429
                page.reload()
                expect(page.locator("#playAll")).to_be_enabled(timeout=300000)
                expect(page.locator(".take")).to_have_count(2)
                assert unauth.post("/api/narrations/align",data=[]).status==401
                page.click("#alignWords")
                page.wait_for_function("project.rows.every(r=>r.wordTimes?.length===r.text.trim().split(/\\s+/u).length)",timeout=150000)
                page.click("#playAll")
                page.wait_for_function("document.querySelector('#player').currentTime>0.05")
                page.click("#openExport")
                with page.expect_download() as download:page.click("#export")
                first=pcm(download.value.path().read_bytes())
                rows=page.evaluate("project.rows.map(r=>r.remote)")
                first_segment=pcm(api.get(rows[0]).body())
                second_segment=pcm(api.get(rows[1]).body())
                gap=bytes(2*round(22050*.15))
                assert first==first_segment+gap+second_segment
                # A trim on server-backed audio must bypass the original untrimmed download.
                if page.locator("audio").evaluate("a=>!a.paused"):page.click("#toggle")
                page.locator(".slice").first.click()
                page.locator("#fadeOut").fill("2000")
                page.click("#openExport")
                with page.expect_download() as faded:page.click("#export")
                mixed=pcm(faded.value.path().read_bytes())
                assert len(mixed)==len(first) and mixed[:len(first_segment)]!=first_segment
                assert mixed[len(first_segment):]==first[len(first_segment):]
                page.click("#playAll")
                page.wait_for_function("playingFull && !document.querySelector('audio').paused")
                assert page.locator("audio").evaluate("a=>a.currentSrc.startsWith('blob:')")
                page.click("#toggle");page.click("#undoMix")
                page.locator("#lineActions summary").click();page.click("#trimOpen")
                page.locator("#trimHead").fill("80");page.locator("#trimHead").press("Tab")
                page.click("#trimDone")
                page.click("#openExport")
                with page.expect_download() as trimmed:page.click("#export")
                assert pcm(trimmed.value.path().read_bytes())==first[2*round(22050*.08):]
                page.click("#undoMix")
                page.click("#openExport")
                with page.expect_download() as restored:page.click("#export")
                assert pcm(restored.value.path().read_bytes())==first
                # Simulate an upgraded cached reading while retaining the browser's old job.
                old_url=page.evaluate("project.download")
                old_id=old_url.split("/")[3]
                review={"job":old_id,"voice":voice.EPISODE,"segments":original}
                assert unauth.post("/api/narrations/review",data=review).status==401
                assert api.post("/api/narrations/review",data=review).json()=={"outdated":[]}
                folder=next((voice.HOME/"narrations").glob("*/"+old_id))
                cached=next(f for f in (folder.parent/"cache").glob("*.wav") if f.samefile(folder/"1.wav"))
                replacement=cached.with_suffix(".tmp")
                shutil.copyfile(cached,replacement)
                os.replace(replacement,cached)
                page.reload()
                expect(page.locator("#refreshTakes")).to_be_visible()
                expect(page.locator("#reviewText")).to_contain_text("1 saved line")
                # A separate API client generates the updated, otherwise identical episode.
                latest=api.post("/api/narrations",data={"script":"\n".join(original),"voice":voice.EPISODE}).json()
                for _ in range(60):
                    if api.get(latest["status_url"]).json()["status"]=="completed":break
                    time.sleep(1)
                page.reload()
                page.wait_for_function("url=>project.download===url",arg=latest["download_url"])
                expect(page.locator("#review")).to_be_hidden()
                print("Earlier take detected and matching external render restored through a page reload.",flush=True)
                edited="আবার শুনি।"
                page.locator(".words").nth(1).fill(edited)
                page.click("#fullView")
                page.click("#generate");page.wait_for_function("!!project.pendingJob")
                expect(page.locator("#playAll")).to_be_enabled(timeout=300000)
                rows=page.evaluate("project.rows.map(r=>r.remote)")
                changed=pcm(api.get(rows[1]).body())
                assert changed!=second_segment and pcm(api.get(rows[0]).body())==first_segment
                cache_dir=next((voice.HOME/"narrations").glob("*/cache"))
                assert len(list(cache_dir.glob("*.wav")))==3
                print("Drop, reload during generation, playback, WAV export, sentence correction and cache reuse passed.",flush=True)
                # Alternate two different sentences to detect wrong ordering or gaps in a long file.
                repetitions=450
                script="\n".join([original[0],edited]*repetitions)
                resp=api.post("/api/narrations",data=script.encode(),headers={"Content-Type":"text/plain; charset=utf-8"})
                assert resp.status==202,resp.text()
                job=resp.json();assert job["total"]==2*repetitions
                for _ in range(180):
                    job=api.get(job["status_url"]).json()
                    if job["status"] not in ("rendering","queued"):break
                    time.sleep(1)
                assert job["status"]=="completed",job
                assert unauth.get(job["download_url"]).status==401
                result=api.get(job["download_url"]);assert result.ok
                long_pcm=pcm(result.body())
                assert long_pcm==((first_segment+gap+changed+gap)*repetitions)[:-len(gap)]
                assert api.get(job["download_url"],headers={"Range":"bytes=0-43"}).status==206
                print("Long API export:",len(long_pcm)/44100,"seconds,",job["total"],"ordered sentences.",flush=True)
                file=sandbox/"script.txt"
                file.write_text(original[0]+"\n"+edited)
                exported=sandbox/"export.wav"
                subprocess.run([sys.executable,str(ROOT/"narrate.py"),str(file),"-o",str(exported),"--port",str(port)],
                            check=True,env=dict(os.environ,SHOR_API_KEY=key),stdout=subprocess.DEVNULL)
                assert pcm(exported.read_bytes())==first_segment+gap+changed
                print("One-command API client exported the expected WAV.",flush=True)
                # Render the original script using an alternate reading. Reuse the exact
                # known WAV for the corrected line and resume the metadata after reload.
                page.click("#fullView")
                page.click("#voiceRoomLink")
                booth = page.frame_locator("iframe[name=voice-booth]")
                booth.locator(f".row[data-name][data-voice='{voice.EPISODE}']").click()
                booth.locator("#pronunciationSettings summary").click()
                booth.locator("#addReading").click()
                booth.locator('[data-field="written"]').fill(edited)
                booth.locator('[data-field="spoken"]').fill(original[1])
                booth.locator("#useVoice").click()
                with page.expect_request("**/api/narrations") as render:
                    page.click("#generate")
                assert render.value.post_data_json["readings"] == original
                expect(page.locator("#playAll")).to_be_enabled(timeout=300000)
                page.evaluate("saving")
                page.reload()
                expect(page.locator("#playAll")).to_be_enabled()
                assert page.locator(".words").nth(1).input_value() == edited
                assert page.evaluate("takeReading(project.rows[1])") == original[1]
                corrected_url = page.evaluate("project.rows[1].remote")
                assert pcm(api.get(corrected_url).body()) == second_segment
                print("Pronunciation correction preserved the script and reproduced the intended audio.",flush=True)
                browser.close()
        finally:
            proc.terminate();proc.wait()


if __name__=="__main__":run()

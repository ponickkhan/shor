"""End-to-end regression through Chromium and an ephemeral, loopback-only editor."""
import base64
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import wave

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
SCRIPT = "ডা. নীলার বাজেট ৳১২.৫০।\r\nSave clip.mp4! “এবার শুনুন।”"
EDIT = "বাজেট পঞ্চাশ টাকা।"


def waveform(raw):
    with wave.open(io.BytesIO(raw)) as wav:
        assert (wav.getnchannels(), wav.getsampwidth(), wav.getframerate()) == (1, 2, 22050)
        return wav.readframes(wav.getnframes())


def listen_and_capture(page, card):
    card.locator(".words").click()
    previous = page.locator("audio").get_attribute("src")
    if page.locator("#lineListen").get_attribute("aria-label")=="Pause selected line":page.click("#lineListen")
    page.click("#lineListen")
    page.wait_for_function("""previous => {
      const a = document.querySelector('audio');
      return a.src.startsWith('blob:') && a.src !== previous && a.currentSrc === a.src && a.readyState >= 2;
    }""", arg=previous)
    data = page.locator("audio").evaluate("""async player => {
      const bytes = new Uint8Array(await (await fetch(player.src)).arrayBuffer());
      let binary = '';
      for (let i=0; i<bytes.length; i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
      return btoa(binary);
    }""")
    return waveform(base64.b64decode(data))


def run():
    with tempfile.TemporaryDirectory() as tmp:
        server = subprocess.Popen([os.getenv("SHOR_TEST_PYTHON",sys.executable), "-u", "studio.py", "--preset", "--port", "0"], cwd=ROOT,
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env, text=True)
        try:
            line = server.stdout.readline()
            assert "Bengali ready" in line, line
            url = line.split()[1]
            with sync_playwright() as p:
                browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"),
                                            args=["--disable-dev-shm-usage"])
                page = browser.new_page(viewport={"width":1280,"height":900}, accept_downloads=True)
                errors = []
                page.on("pageerror",lambda error: errors.append(str(error)))
                page.goto(url.rstrip("/")+"/editor.html")
                cards = page.locator(".take")
                expect(cards).to_have_count(3)
                source = page.get_by_role("textbox",name="Source script")
                apply = page.get_by_role("button",name="Edit lines")
                export = page.locator("#export")
                ready_to_play = page.locator("#playAll")
                expect(page.locator("#voice")).to_have_value("bn-nira")
                options = page.locator("#voice option").evaluate_all("options => options.map(o => o.value)")
                expected = ["bn-nira","bn-arko","bn-tuli","bn-meghla","bn-anirban"]
                assert options in (expected, expected + ["bn-bd-mrittika","bn-bd-sajid"])
                page.click("#voiceButton")
                page.locator('#voiceMenu [data-value="bn-arko"]').click()
                expect(page.locator("#voiceButton")).to_be_focused()
                source.fill(SCRIPT)
                apply.click()
                assert cards.locator(".words").evaluate_all("xs=>xs.map(x=>x.value)") == [
                    "ডা. নীলার বাজেট ৳১২.৫০।","Save clip.mp4!","“এবার শুনুন।”"]
                expect(ready_to_play).to_be_disabled()
                page.get_by_role("button",name="Render pending").click()
                expect(ready_to_play).to_be_enabled(timeout=30000)
                expect(page.locator("#generationHistory")).to_be_visible()
                expect(page.locator("#historyList li:visible")).to_have_count(1)
                page.locator("#playAll").click()
                page.wait_for_function("document.querySelector('audio').currentTime>0")
                page.locator("#toggle").click()
                assert page.locator("audio").evaluate("a=>a.paused")
                page.locator("#seek").fill("500")
                page.locator("#speedButton").press("ArrowDown")
                page.locator('#speedMenu [data-value="1.5"]').click()
                assert page.locator("audio").evaluate("a=>Math.abs(a.currentTime/a.duration-.5)<.02 && a.playbackRate===1.5")
                expect(page.locator("#locate")).to_be_visible()
                page.locator("#locate").click()
                expect(page.locator(".take[data-speaking=true] .words")).to_be_focused()
                page.click("#findLine")
                page.locator("#jump").fill("2")
                page.locator("#jump").press("Enter")
                expect(cards.nth(1).locator(".words")).to_be_focused()
                page.locator("#next").click()
                expect(page.locator("#now")).to_contain_text("Line 03")
                page.locator("#previous").click()
                expect(page.locator("#now")).to_contain_text("Line 02")
                before = [listen_and_capture(page,card) for card in cards.all()]
                assert len(set(before)) == 3 and all(any(take) for take in before)
                requests = []
                page.on("request",lambda request: requests.append(request.post_data) if request.url.endswith("/api/render") else None)
                cards.first.locator(".words").fill(EDIT)
                expect(ready_to_play).to_be_disabled()
                expect(cards.first.locator(".words")).to_have_accessible_description("Audio out of date · Regenerate line")
                stale_clips = page.locator("#strip .slice[data-stale]")
                expect(stale_clips).to_have_count(1)
                expect(cards.nth(1).locator(".words")).to_have_accessible_description("Converted")
                pending = cards.first.locator(".renderMark")
                converted = cards.nth(1).locator(".renderMark")
                pipe_color = "el=>getComputedStyle(el,'::before').backgroundColor"
                assert pending.evaluate(pipe_color) != converted.evaluate(pipe_color)
                color = converted.evaluate(pipe_color)
                pending.hover()
                expect(pending.locator(".renderTip")).to_be_visible()
                page.keyboard.press("Escape")
                expect(pending.locator(".renderTip")).to_be_hidden()
                cards.nth(1).locator(".words").click()
                assert converted.evaluate(pipe_color) == color
                assert pending.evaluate(pipe_color) != color
                render_button=page.locator("#renderClip")
                width=render_button.bounding_box()["width"]
                def reject_render(route):
                    expect(render_button).to_have_attribute("aria-busy","true")
                    expect(page.locator("#lineRenderLabel")).to_have_text("Generating…")
                    assert abs(render_button.bounding_box()["width"]-width)<1
                    route.fulfill(status=503,content_type="application/json",body='{"error":"Worker test failure"}')
                page.route("**/api/render",reject_render)
                cards.first.locator(".words").press("Control+Enter")
                expect(page.locator("#notice")).to_contain_text("Worker test failure")
                expect(stale_clips).to_have_count(1)
                expect(ready_to_play).to_be_disabled()
                page.unroute("**/api/render")
                page.locator("#lineVoice").select_option("bn-tuli")
                page.locator("#renderClip").click()
                expect(ready_to_play).to_be_enabled()
                expect(stale_clips).to_have_count(0)
                replacement = listen_and_capture(page,cards.first)
                assert replacement != before[0]
                assert len(requests) == 2 and all(EDIT in req for req in requests), requests
                # Second rerender of a ready take, with an actual engine request.
                page.locator("#renderClip").click()
                expect(ready_to_play).to_be_enabled()
                versions = page.locator("#historyList li")
                expect(versions).to_have_count(3)
                expect(page.locator("#historyList li:visible")).to_have_count(1)
                page.click("#historyExpand")
                expect(versions.first).to_contain_text("Take 3")
                expect(page.locator("#currentTakeLabel")).to_have_text("Current take · 3")
                # The first version was recorded before the wording changed.
                expect(versions.last).to_contain_text("Earlier text")
                versions.last.locator(".historyPlay").click()
                expect(versions.last.locator(".historyPlay")).to_have_attribute("aria-pressed","true")
                versions.last.locator(".historyPlay").click()
                expect(versions.last.locator(".historyPlay")).to_have_attribute("aria-pressed","false")
                versions.last.locator(".historyText").click()
                expect(versions.last.locator(".historyPopup:popover-open p")).to_have_text(SCRIPT.splitlines()[0])
                page.keyboard.press("Escape")
                versions.last.locator(".historyMore").click()
                with page.expect_download() as old_take:
                    versions.last.get_by_role("button",name="Download WAV").click()
                assert waveform(old_take.value.path().read_bytes()) == before[0]
                expect(versions.last.locator(".historyPlay")).to_be_enabled()
                assert len(requests)==3
                expect(page.locator("#lineListen")).to_have_accessible_name("Play new take")
                replacement = listen_and_capture(page,cards.first)
                expect(page.locator("#saved")).to_have_text("Saved on this device")
                page.reload()
                expect(ready_to_play).to_be_enabled()
                assert cards.first.locator(".words").input_value() == EDIT
                assert page.locator("#lineVoice").input_value() == "bn-tuli"
                page.click("#historyExpand")
                versions.last.locator(".historyMore").click()
                versions.last.get_by_role("button",name="Restore text and Take 1").click()
                expect(cards.first.locator(".words")).to_have_value(SCRIPT.splitlines()[0])
                versions.nth(1).locator(".historyMore").click()
                versions.nth(1).get_by_role("button",name="Restore text and Take 2").click()
                expect(cards.first.locator(".words")).to_have_value(EDIT)
                expect(page.locator("#currentTakeLabel")).to_have_text("Current take · 2")
                expect(versions.first).to_contain_text("Take 3")
                versions.first.locator(".historyMore").click()
                versions.first.get_by_role("button",name="Use Take 3").click()
                expect(page.locator("#currentTakeLabel")).to_have_text("Current take · 3")
                # Empty source failure preserves all existing takes; a reorder reuses them.
                page.locator("#fullView").click()
                source.fill("   ")
                apply.click()
                expect(page.locator("#notice")).to_contain_text("2,000")
                expect(ready_to_play).to_be_disabled()
                page.get_by_role("button",name="Discard source edits").click()
                source.fill("“এবার শুনুন।”"+"\n"+EDIT+"\nSave clip.mp4!")
                apply.click()
                expect(ready_to_play).to_be_enabled()
                page.click("#openExport")
                with page.expect_download() as dl:
                    export.click()
                download=dl.value
                assert download.suggested_filename=="shor-voice-over.wav"
                path=Path(tmp)/"reel.wav"
                download.save_as(path)
                pcm=waveform(path.read_bytes())
                pause=b"\0\0"*round(22050*.15)
                assert pcm == pause.join([before[2],replacement,before[1]])
                assert len(requests)==3
                print(f"PASS speech · 3 takes, worker failure/retry, selective rerender, reload, reorder, exact WAV ({len(pcm)//2} frames)")
                # Accept the exact audition, retain the spelling and previous take.
                line = cards.nth(1).locator(".words")
                line.click()
                line.evaluate("f=>f.setSelectionRange(0,f.value.indexOf(' '))")
                page.click("#fixReading")
                booth=page.frame_locator("iframe[name=voice-booth]")
                expect(booth.locator('[data-field="written"]')).to_have_value(EDIT.split()[0])
                booth.locator('[data-field="spoken"]').fill("হিসাব")
                expect(booth.locator("#practiceLine")).to_have_value(EDIT)
                with page.expect_response("**/api/render") as response:
                    booth.locator("#hearReading").click()
                corrected = waveform(response.value.body())
                booth.locator("#keepReading").click()
                expect(line).to_be_visible()
                expect(line).to_have_value(EDIT)
                assert listen_and_capture(page,cards.nth(1)) == corrected
                assert page.evaluate("takeReading(currentLine())") == EDIT.replace(EDIT.split()[0],"হিসাব",1)
                expect(page.locator("#historyList li")).to_have_count(4)
                # Check narrow layout and interact with every part of the single-column flow.
                page.set_viewport_size({"width":390,"height":844})
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                page.click("#openRail")
                expect(page.locator("#engineNote")).to_be_visible()
                page.keyboard.press("Escape")
                cards.first.locator(".words").click()
                expect(page.locator("#generate")).to_be_hidden()
                page.click("#lineVoiceButton")
                menu=page.locator("#lineVoiceMenu")
                expect(menu.get_by_role("menuitemradio",checked=True)).to_be_focused()
                menu.locator('[data-value="bn-nira"]').click()
                expect(page.locator("#lineVoice")).to_have_value("bn-nira")
                page.locator("#renderClip").click()
                expect(ready_to_play).to_be_enabled()
                page.click("#openExport")
                with page.expect_download() as dl:
                    export.click()
                assert dl.value.suggested_filename=="shor-voice-over.wav"
                print("PASS mobile viewport · change preset, render studio narrator, export mixed WAV")
                assert not errors, errors
                # Direct-file preview with no server, network, or speech dependency.
                offline = browser.new_context(offline=True)
                tab = offline.new_page()
                tab.goto((ROOT/"web/editor.html").as_uri())
                expect(tab.locator("#voice")).to_have_value("tone")
                tab.locator("#renderAll").click()
                tab.click("#openExport")
                expect(tab.locator("#mp3Format")).to_be_disabled()
                expect(tab.locator("#export")).to_have_text("Download WAV")
                assert tab.locator("#engineNote").inner_text().startswith("Demo tones")
                tab.click("#closeExport")
                tab.click("#lineView")
                tab.locator(".words").first.fill("নতুন লাইন।")
                tab.click("#openExport")
                expect(tab.locator("#export")).to_have_text("Generate & export")
                with tab.expect_download() as offline_dl:tab.click("#export")
                assert offline_dl.value.suggested_filename.endswith("includes-demo-tones.wav")
                # Download starts before the export history transaction commits.
                expect(tab.locator("#exportPanel")).to_be_hidden()
                tab.evaluate("saving")
                tab.reload();tab.click("#openExport");tab.click("#recentTab")
                expect(tab.locator("#exportHistory")).to_contain_text("includes-demo-tones.wav")
                print("PASS offline file entry · explicit non-speech mode")
                browser.close()
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    run()

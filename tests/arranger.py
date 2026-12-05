"""Exercise word seeking, clip editing and PCM export in a separate local browser profile."""
import array
import base64
import math
import io
import os
from pathlib import Path
import subprocess
import sys
import wave
import zipfile
import shutil
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def audio(page):
    page.click("#openExport")
    with page.expect_download() as event:
        page.click("#export")
    with wave.open(str(event.value.path())) as w:
        return array.array("h", w.readframes(w.getnframes()))


def playing_pcm(page):
    data = page.locator("audio").evaluate("""async player => {
      const blob = await (await fetch(player.currentSrc)).blob();
      return await new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.readAsDataURL(blob);
      });
    }""")
    with wave.open(io.BytesIO(base64.b64decode(data))) as wav:
        return array.array("h", wav.readframes(wav.getnframes()))


def main():
    server = subprocess.Popen([os.getenv("SHOR_TEST_PYTHON",sys.executable), "studio.py", "--preset", "--port", "0"],
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, cwd=ROOT, text=True)
    try:
        url = server.stdout.readline().split()[1]
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            page = browser.new_page(viewport={"width":1280,"height":800},device_scale_factor=2)
            errors=[]
            page.on("pageerror",lambda exc:errors.append(str(exc)))
            page.goto(url.rstrip("/")+"/editor.html")
            page.select_option("#voice","bn-tuli")
            page.fill("#source","আজ আমরা শুরু করি।\nআবার শুনি।\nএবার শেষ করি।")
            page.click("#generate")
            expect(page.locator("#playAll")).to_be_enabled(timeout=30000)
            expect(page.locator(".slice")).to_have_count(3)
            # Timeline joins occupy the exact silence interval, including a butt join at zero.
            baseline=audio(page)
            joins=page.locator(".timelineJoin")
            expect(joins).to_have_count(2)
            marker = "el => getComputedStyle(el, '::before').opacity"
            assert joins.first.evaluate(marker) == "0"
            joins.first.hover()
            assert joins.first.evaluate(marker) == "1" and joins.nth(1).evaluate(marker) == "0"
            joins.first.click()
            expect(joins.first).to_have_attribute("aria-expanded", "true")
            page.get_by_role("button",name="None",exact=True).click()
            assert len(baseline)-len(audio(page))==3308
            assert joins.first.bounding_box()["width"]==0
            # A zero-duration join still has a pointer target at the top of the clip seam.
            seam = joins.first.bounding_box()
            page.mouse.click(seam["x"] - 3, seam["y"] + 6)
            expect(page.locator("#breakEditor")).to_be_visible()
            page.keyboard.press("Escape")
            joins.first.focus();joins.first.press("Enter")
            page.locator('#breakPresets button[value="300"]').click()
            assert len(audio(page))-len(baseline)==6615-3308
            page.click("#undoMix");page.click("#undoMix")
            assert audio(page)==baseline
            # A saved project from the old renderer can still have coarse 96-bar previews.
            page.wait_for_function("project.rows.every(r=>r.peaks instanceof Int8Array)")
            initial=audio(page)
            page.evaluate("""async ()=>{
              for(const r of project.rows)r.peaks=Array(96).fill(1);
              save();await saving;
            }""")
            page.reload()
            await_path="document.querySelector('.clipWave path')?.getAttribute('d')"
            page.wait_for_function("project.rows.every(r=>r.peaks instanceof Int8Array) && "+await_path)
            assert page.locator(".clipWave").first.evaluate(
                "el=>Math.abs(el.viewBox.baseVal.width-el.getBoundingClientRect().width*devicePixelRatio)<=1")
            # The audio clock can change the editing target without rewinding the mix.
            page.click("#followScript")
            page.click("#playAll")
            page.wait_for_function("playingFull && !document.querySelector('audio').paused")
            page.evaluate("document.querySelector('audio').currentTime=arranger.spans[1].start+.15")
            page.wait_for_function("audibleLine===project.rows[1].id")
            expect(page.locator("#toolbarLine")).to_have_text("Line 01 / 3")
            page.click("#followScript")
            expect(page.locator("#toolbarLine")).to_have_text("Line 02 / 3")
            expect(page.locator("#clipIndex")).to_have_text("Line 02")
            assert page.evaluate("document.querySelector('audio').currentTime>=arranger.spans[1].start+.14")
            page.locator(".words").first.click()
            assert page.locator("audio").evaluate("a=>a.paused")
            expect(page.locator(".words").first).to_be_focused()
            expect(page.locator("#clipIndex")).to_have_text("Line 01")
            page.wait_for_function("document.querySelector('#takeWave path').hasAttribute('d')")
            expect(page.locator("#clipExcerpt")).to_have_text(page.locator(".words").first.input_value())
            first_path=page.evaluate(await_path)
            page.click("#zoomIn")
            page.wait_for_function("old=>document.querySelector('.clipWave path').getAttribute('d')!==old",arg=first_path)
            page.click("#zoomOut")
            assert audio(page)==initial
            first_clip=page.locator(".slice").first
            first_clip.click()
            page.locator("#lineActions summary").click();page.click("#trimOpen")
            page.locator("#trimHead").fill("100")
            page.locator("#trimHead").press("Tab")
            page.locator("#trimTail").fill("150")
            page.locator("#trimTail").press("Tab")
            page.click("#trimDone")
            original_frames=page.evaluate("ClipTrim.frames(project.rows[0])")
            # 150 ms is 3307.5 samples, rounded up by the editor.
            expected=initial[2205:original_frames-3308]+initial[original_frames:]
            assert audio(page)==expected
            page.click("#playAll")
            page.wait_for_function("document.querySelector('audio').currentTime>0")
            assert abs(page.locator("audio").evaluate("a=>a.duration")-len(expected)/22050)<.02
            page.click("#toggle")
            page.reload()
            first_clip.click()
            page.locator("#lineActions summary").click();page.click("#trimOpen")
            expect(page.locator("#trimHead")).to_have_value("100")
            page.click("#trimReset");page.click("#trimDone")
            assert audio(page)==initial
            # Drag the edge itself, independently of the numeric controls.
            grip=first_clip.locator(".trimHandle.tail").bounding_box()
            x=grip["x"]+grip["width"]/2;y=grip["y"]+grip["height"]/2
            hint=page.locator("#timelineHint")
            ruler=page.locator("#ruler")
            before_hover=page.evaluate("[arranger.position,activeLine]")
            bounds=ruler.bounding_box()
            hover_x=math.ceil(bounds["x"])+32
            page.mouse.move(hover_x,math.ceil(bounds["y"])+8)
            # The ruler can start on a fractional CSS pixel; the mouse lands on a whole pixel.
            centiseconds=math.floor((hover_x-bounds["x"])*100/64)
            expect(hint).to_have_text(f"0:00.{centiseconds:02d}")
            assert page.evaluate("[arranger.position,activeLine]")==before_hover
            page.mouse.move(x,y)
            expect(hint).to_be_hidden()
            page.mouse.down();page.mouse.move(x-16,y,steps=5)
            expect(hint).to_contain_text("End trim 0.25s · Clip ")
            page.keyboard.press("Escape");page.mouse.up()
            expect(hint).to_be_hidden()
            assert audio(page)==initial
            page.mouse.move(x,y);page.mouse.down();page.mouse.move(x-16,y,steps=5);page.mouse.up()
            expect(hint).to_be_hidden()
            trimmed=audio(page)
            assert len(trimmed)<len(initial)
            page.click("#undoMix");assert audio(page)==initial
            page.click("#redoEdit");assert audio(page)==trimmed
            page.click("#undoMix");assert audio(page)==initial
            # Leave a nonzero scroll position before fitting. A second click restores both values.
            for _ in range(4):
                page.click("#zoomIn")
            viewport=page.locator("#stripView")
            viewport.evaluate("v=>v.scrollLeft=121")
            before_fit=page.evaluate("[arranger.scale,document.querySelector('#stripView').scrollLeft]")
            if before_fit[1]==0:
                page.set_viewport_size({"width":600,"height":800})
                viewport.evaluate("v=>v.scrollLeft=121")
                before_fit=page.evaluate("[arranger.scale,document.querySelector('#stripView').scrollLeft]")
            assert before_fit[1]>0
            page.click("#fitTrack")
            expect(page.locator("#fitTrack")).to_have_text("Unfit")
            page.locator("#fitTrack").press("Enter")
            expect(page.locator("#fitTrack")).to_have_text("Fit")
            assert page.evaluate("[arranger.scale,document.querySelector('#stripView').scrollLeft]")==before_fit
            page.set_viewport_size({"width":1280,"height":800})
            page.click("#fitTrack")
            assert page.evaluate("document.querySelector('#stripView').scrollWidth<=document.querySelector('#stripView').clientWidth+2")
            height=page.locator("#stripView").bounding_box()["height"]
            page.click("#compactLane")
            assert page.locator("#stripView").bounding_box()["height"]<height
            page.click("#compactLane")
            expect(page.locator("h1 [lang=bn]")).to_have_text("স্ক্রিপ্ট")
            page.click("#fullView")
            page.click("#playAll")
            full=page.locator("#scriptReader .lit")
            expect(full).to_be_visible()
            first=full.inner_text()
            page.wait_for_function("first=>document.querySelector('#scriptReader .lit')?.textContent!==first && document.querySelector('#scriptReader .lit')",arg=first)
            page.click("#editSource")
            expect(page.locator("#source")).to_be_focused()
            assert page.locator("#source").input_value().startswith("আজ আমরা")
            page.click("#lineView")
            line=page.locator(".take").first
            line.locator(".words").click();page.click("#lineListen")
            line.locator(".words").focus()
            lit=line.locator(".wordOverlay .lit")
            expect(lit).to_be_visible()
            first=lit.inner_text()
            page.wait_for_function("first=>{const w=document.querySelector('.wordOverlay .lit');return w && w.textContent!==first && getComputedStyle(w).visibility==='visible'}",arg=first)
            assert page.locator("#barVoiceName").inner_text().strip()
            page.click("#toggle")
            # Clip selection and word seeking use actual UI controls.
            page.locator(".slice").first.click()
            page.locator("#readAlong button").nth(1).click()
            page.wait_for_function("!document.querySelector('audio').paused")
            page.click("#toggle")
            expect(page.locator("#readAlong [aria-current=true]")).to_have_count(1)
            page.locator("#lineActions summary").click();page.click("#splitClip")
            expect(page.locator(".slice")).to_have_count(4)
            assert audio(page)==initial
            page.click("#undoMix");expect(page.locator(".slice")).to_have_count(3)
            assert audio(page)==initial
            page.locator(".slice").nth(1).click()
            page.locator("#lineActions summary").click();page.click("#moveLeft")
            assert page.locator(".words").first.input_value()=="আবার শুনি।"
            page.locator(".slice").first.drag_to(page.locator(".slice").nth(1))
            assert audio(page)==initial
            page.locator(".slice").first.click()
            gaps=page.locator(".gapHandle:visible")
            expect(gaps).to_have_count(2)
            expect(page.locator(".take .lineDuration")).to_have_count(0)
            expect(page.locator(".take button:not(.gapHandle)")).to_have_count(0)
            expect(gaps.first).to_have_css("opacity", "0")
            gaps.first.hover()
            expect(gaps.first).to_have_css("opacity", "1")
            expect(gaps.first.locator(".gapHint")).to_have_text("Drag to insert gap")
            expect(gaps.nth(1)).to_have_css("opacity", "0")
            page.locator(".words").first.hover()
            expect(gaps.first).to_have_css("opacity", "0")
            page.locator(".words").first.focus()
            page.keyboard.press("Tab")
            expect(gaps.first).to_be_focused()
            expect(gaps.first).to_have_css("opacity", "1")
            page.locator("#insertBreak").drag_to(gaps.nth(1))
            expect(gaps.nth(1).locator(".gapLabel")).to_have_text("0.5s gap")
            page.locator(".words").nth(1).click()
            expect(gaps.nth(1)).to_have_css("opacity", "1")
            expect(gaps.nth(1).locator(".gapHint")).to_be_hidden()
            expect(gaps.first.locator(".gapLabel")).to_have_text("+ Insert gap")
            page.click("#undoMix");assert audio(page)==initial
            # Drag a boundary directly; the edit commits once at pointer release.
            b=gaps.first.bounding_box();x=b["x"]+b["width"]/2;y=b["y"]+b["height"]/2
            page.mouse.move(x,y);page.mouse.down();page.mouse.move(x,y+28,steps=4);page.mouse.up()
            expect(gaps.first.locator(".gapLabel")).to_have_text("0.85s gap")
            assert len(audio(page))-len(initial)==18743-3308
            page.click("#undoMix");assert audio(page)==initial
            page.click("#insertBreak");expect(gaps.first.locator(".gapLabel")).to_have_text("0.5s gap")
            gaps.first.focus();gaps.first.press("Enter")
            expect(page.locator("#clipGap")).to_have_value("0.5")
            page.locator("#clipGap").fill("2.5");page.locator("#clipGap").press("Enter")
            assert audio(page)==initial[:original_frames]+array.array("h",[0])*55125+initial[original_frames+3308:]
            page.click("#undoMix");expect(gaps.first.locator(".gapLabel")).to_have_text("0.5s gap")
            assert len(audio(page))-len(initial)==round(22050*.5)-round(22050*.15)
            page.locator("#clipGain").fill("-6")
            assert abs(max(audio(page)[:10000])-max(initial[:10000])*(10**(-6/20)))<=1
            page.locator("#fadeIn").fill("330")
            page.locator("#fadeOut").fill("710")
            source=initial[:original_frames]
            rise=math.floor(.330*22050+.5); fall=math.floor(.710*22050+.5)
            assert rise+fall < len(source)
            expected_take=array.array("h",(
                math.floor(s*((10**(-6/20))*min(1,i/rise,(len(source)-1-i)/fall))+.5)
                for i,s in enumerate(source)))
            whole=expected_take+array.array("h",[0])*11025+initial[original_frames+3308:]
            page.click("#openExport")
            page.click("#fileStructureButton")
            page.locator('#fileStructureMenu [data-value="clips"]').click()
            expect(page.locator("#exportPanel")).to_be_visible()
            page.route("**/api/export", lambda route: route.fulfill(status=503,content_type="application/json",body='{"error":"Encoder unavailable. Retry."}'))
            page.click("#export")
            expect(page.locator("#exportStatus")).to_have_text("Encoder unavailable. Retry.")
            expect(page.locator("#export")).to_be_enabled()
            page.unroute("**/api/export")
            with page.expect_download() as files:page.click("#export")
            with zipfile.ZipFile(files.value.path()) as archive:
                assert archive.namelist()==["line-0001.wav","line-0002.wav","line-0003.wav"]
                pieces=array.array("h")
                for name in archive.namelist():
                    with wave.open(io.BytesIO(archive.read(name))) as w:
                        pieces.frombytes(w.readframes(w.getnframes()))
                assert pieces==whole
            page.click("#openExport")
            if page.locator("#mp3Format").is_enabled():
                page.click("#mp3Format")
                for mode in ["clips","single"]:
                    page.select_option("#fileStructure",mode)
                    with page.expect_download() as mp3:page.click("#export")
                    raw=mp3.value.path().read_bytes()
                    if mode=="clips":
                        with zipfile.ZipFile(io.BytesIO(raw)) as z:
                            assert len(z.namelist())==3 and z.namelist()[0]=="line-0001.mp3"
                            raw=z.read(z.namelist()[0])
                    if shutil.which("ffmpeg"):
                        decoded=subprocess.run(["ffmpeg","-v","error","-f","mp3","-i","pipe:0","-f","s16le","pipe:1"],input=raw,capture_output=True,check=True).stdout
                        expected_length=len(whole) if mode=="single" else original_frames+11025
                        assert abs(len(decoded)//2-expected_length)<2304
                    page.click("#openExport")
                page.click("#wavFormat")
            page.select_option("#fileStructure","single")
            page.click("#recentTab");expect(page.locator("#exportHistory")).to_contain_text("lines.zip")
            page.click("#closeExport")
            assert audio(page)==whole
            page.locator(".take").first.locator(".words").click();page.click("#lineListen")
            page.wait_for_function("!document.querySelector('audio').paused")
            page.locator("#fadeIn").fill("340")
            page.wait_for_function("!document.querySelector('audio').paused && project.rows[0].fadeInMs===340")
            page.locator("#fadeIn").fill("330")
            page.wait_for_function("!document.querySelector('audio').paused && project.rows[0].fadeInMs===330")
            assert playing_pcm(page)==expected_take
            page.click("#playAll");page.wait_for_function("playingFull && !document.querySelector('audio').paused")
            assert playing_pcm(page)==whole
            page.click("#toggle")
            page.locator("#readAlong button").nth(1).click()
            page.wait_for_function("!document.querySelector('audio').paused")
            page.click("#toggle");page.locator("#lineActions summary").click();page.click("#splitClip")
            expect(page.locator(".slice")).to_have_count(4)
            assert audio(page)==whole
            page.click("#undoMix")
            expect(page.locator(".slice")).to_have_count(3)
            assert audio(page)==whole
            page.reload()
            page.locator(".slice").first.click()
            expect(page.locator("#clipGain")).to_have_value("-6");expect(page.locator(".gapLabel").first).to_have_text("0.5s gap")
            expect(page.locator("#fadeIn")).to_have_value("330")
            expect(page.locator("#fadeOut")).to_have_value("710")
            assert audio(page)==whole
            page.locator("#zoomSlider").fill("30")
            assert abs(float(page.locator("#zoomSlider").input_value())-30)<=1
            loop = page.locator("#loopClip")
            full = page.locator("#playAll")
            player = page.locator("audio")
            loop.click()
            page.wait_for_function("document.querySelector('audio').loop")
            expect(loop).to_have_attribute("aria-pressed","true")
            expect(loop).to_have_attribute("data-tip","Stop looping this line")
            expect(page.locator("#now")).to_have_text("Looping line 01")
            page.set_viewport_size({"width":360,"height":780})
            expect(loop).to_be_in_viewport()
            expect(full).to_be_in_viewport()
            full.click()
            page.wait_for_function("playingFull && !document.querySelector('audio').paused")
            assert not player.evaluate("a=>a.loop")
            expect(loop).to_have_attribute("aria-pressed","false")
            expect(full).to_have_accessible_name("Restart full script")
            expect(page.locator("#now")).to_have_text("Full script")
            page.wait_for_function("audibleLine===project.rows[1].id",timeout=15000)
            expect(full).to_be_visible()
            expect(page.locator("#toolbarLine")).to_have_text("Line 02 / 3")
            expect(page.locator(".take[data-active=true] .words")).to_have_value(page.locator(".words").nth(1).input_value())
            loop.click()
            page.wait_for_function("document.querySelector('audio').loop")
            loop.click()
            assert player.evaluate("a=>a.paused && !a.loop && !a.hasAttribute('src')")
            page.click("#lineListen")
            page.wait_for_function("!document.querySelector('audio').paused")
            assert not player.evaluate("a=>a.loop")
            player.evaluate("a=>a.currentTime=a.duration-.04")
            page.wait_for_function("document.querySelector('audio').ended")
            page.click("#toggle")
            page.wait_for_function("playingFull && !document.querySelector('audio').paused")
            loop.click()
            page.wait_for_function("document.querySelector('audio').loop")
            loop.click()
            page.click("#zoomIn")
            assert page.evaluate("document.querySelector('#strip').scrollWidth>0")
            page.set_viewport_size({"width":360,"height":780})
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
            trigger=page.locator("#toolsToggle")
            trigger.click()
            expect(page.locator("#clipDesk")).to_be_visible()
            expect(page.locator("#speed")).to_be_visible()
            page.select_option("#speed","1.25")
            assert page.locator("audio").evaluate("a=>a.playbackRate")==1.25
            page.locator("#lineActions summary").click();page.click("#trimOpen");expect(page.locator("#trimPanel")).to_be_visible()
            page.click("#trimDone")
            expect(page.locator("#clipDesk")).to_be_visible()
            page.click("#showScript")
            expect(page.locator("#clipDesk")).to_be_hidden()
            trigger.click();page.keyboard.press("Escape")
            expect(page.locator("#clipDesk")).to_be_visible()
            assert page.locator("#clipDesk").get_attribute("popover") is None
            page.set_viewport_size({"width":1080,"height":720})
            expect(page.locator("#clipDesk")).to_be_visible()
            if page.locator("audio").evaluate("a=>!a.paused"):page.click("#toggle")
            page.locator(".slice").nth(1).click()
            assert page.locator("audio").get_attribute("src") is None
            assert page.locator("#duration").inner_text()!="0:00"
            page.locator("#seek").fill("120")
            assert page.locator("#elapsed").inner_text()==page.evaluate(
                "Math.floor(arranger.position/60)+':'+String(Math.floor(arranger.position%60)).padStart(2,'0')")
            expect(trigger).to_be_hidden()
            expect(page.locator("#clipDesk")).to_be_visible()
            page.click("#fullView")
            if page.locator("#editSource").is_visible():page.click("#editSource")
            page.select_option("#voice","bn-arko")
            page.fill("#source","\n".join(f"লাইন {n} আবার শুনি।" for n in range(1,25)))
            page.click("#generate")
            expect(page.locator("#playAll")).to_be_enabled(timeout=90000)
            page.click("#playAll")
            expect(page.locator("#lineFinder")).to_be_hidden()
            page.wait_for_function("!document.querySelector('audio').paused && document.querySelector('.wordOverlay .lit')")
            page.click("#toggle")
            page.keyboard.press("Control+k")
            expect(page.locator("#cueSearch")).to_be_focused()
            page.fill("#cueSearch","লাইন 3 ")
            expect(page.locator("#cueList button:visible")).to_have_count(1)
            page.locator("#cueSearch").press("Enter")
            expect(page.locator("#lineFinder")).to_be_hidden()
            expect(page.locator("#clipIndex")).to_have_text("Line 03")
            expect(page.locator(".take[data-active=true] .words")).to_be_focused()
            # Direct entry uses the same automation as the sliders and survives export.
            page.locator("#fadeInValue").fill("0.42");page.locator("#fadeInValue").press("Enter")
            expect(page.locator("#fadeIn")).to_have_value("420")
            page.locator("#clipGainValue").fill("-4");page.locator("#clipGainValue").press("Enter")
            expect(page.locator("#clipGain")).to_have_value("-4")
            expect(page.locator(".take[data-active=true] .words")).to_have_value("লাইন 3 আবার শুনি।")
            unmuted=audio(page)
            page.click("#mutePlayback")
            expect(page.locator("#mutePlayback")).to_have_attribute("aria-pressed","true")
            assert player.evaluate("a=>a.muted") and audio(page)==unmuted
            page.click("#mutePlayback")
            page.click("#muteLine")
            page.click("#lineListen")
            expect(page.locator("#lineListen")).to_have_accessible_name("Pause selected line")
            assert not any(playing_pcm(page))
            page.click("#lineListen")
            bounds=page.evaluate("arranger.spans.slice(2,3).map(s=>[Math.round(s.start*22050),ClipTrim.frames(s.row)])[0]")
            start,length=bounds;muted=audio(page)
            assert unmuted[start:start+length]!=muted[start:start+length]
            assert muted==unmuted[:start]+array.array("h",[0])*length+unmuted[start+length:]
            page.click("#muteLine");assert audio(page)==unmuted
            page.locator("#lineVoice").select_option("bn-tuli")
            expect(page.locator("#lineVoice")).to_have_value("bn-tuli")
            expect(page.locator("#voice")).to_have_value("bn-arko")
            expect(page.locator("#playAll")).to_be_enabled()
            with page.expect_request("**/api/render") as pending_voice:
                page.click("#lineListen")
            assert pending_voice.value.post_data_json["voice"] == "bn-tuli"
            page.wait_for_function("!document.querySelector('#player').paused && selected === activeLine")
            expect(page.locator("#playAll")).to_be_enabled()
            assert not errors,errors
            print("PASS word seek, split/undo with exact PCM, drag ordering, per-line fades and volume, identical preview/export PCM, line mute, exact fields, voice override, search, pause, reload, loop, zoom and mobile layout")
            phone = browser.new_page(viewport={"width":390,"height":844}, is_mobile=True, has_touch=True)
            phone.goto(url.rstrip("/")+"/editor.html")
            phone.select_option("#voice","bn-arko")
            phone.fill("#source","এক। দুই। তিন।")
            phone.click("#generate")
            expect(phone.locator("#playAll")).to_be_enabled()
            for target in [phone.locator(".gapHandle").first, phone.locator(".timelineJoin").nth(1)]:
                assert phone.evaluate("matchMedia('(hover:none)').matches")
                assert phone.locator(".timelineJoin").first.evaluate(marker) == "0"
                expect(phone.locator(".gapHandle").nth(1)).to_have_css("opacity","0")
                target.tap()
                expect(phone.locator("#breakEditor")).to_be_visible()
                expect(target).to_have_attribute("aria-expanded","true")
                phone.locator('#breakPresets button[value="500"]').tap()
                expect(target).to_have_attribute("aria-expanded","false")
            assert phone.locator(".timelineJoin").nth(1).evaluate(marker) == "0"
            expect(phone.locator(".gapHandle").nth(1)).to_have_css("opacity","1")
            browser.close()
    finally:
        server.terminate();server.wait(timeout=10)


if __name__=="__main__":
    main()

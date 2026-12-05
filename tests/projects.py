"""Exercise legacy project discovery, switching, library search, and independent takes."""
import os
from pathlib import Path
import subprocess
import sys

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def run():
    server = subprocess.Popen([sys.executable, "studio.py", "--preset", "--port", "0"],
                              cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    try:
        url = server.stdout.readline().split()[1]
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            ctx = browser.new_context()
            page = ctx.new_page()
            page.goto(url)
            expect(page.get_by_role("heading",name="Studio home")).to_be_visible()
            page.get_by_role("navigation").get_by_role("link",name="Projects").click()
            expect(page.get_by_role("heading",name="Projects",exact=True)).to_be_visible()
            expect(page.locator("#list .project")).to_have_count(0)
            page.goto(url.rstrip("/")+"/editor.html")
            expect(page.locator("#split")).to_be_enabled()
            page.select_option("#voice", "bn-arko")
            page.fill("#title", "Episode 6")
            page.fill("#source", "আগের পর্ব। আবার শুনি।")
            page.click("#generate")
            expect(page.locator("#playAll")).to_be_enabled()
            # Emulate an earlier build by removing only the new catalogue entry.
            page.evaluate("""async()=>{await saving;await new Promise(resolve=>{
                const tx=db.transaction('projects','readwrite');
                tx.objectStore('projects').delete(['summary','current']);tx.oncomplete=resolve;
            });}""")
            # Discovering a personal reference must preserve the saved narration voice.
            def with_reference(route):
                response = route.fetch()
                payload = response.json()
                payload["voices"].append({"id":"bn-personal-episode","name":"Reference","detail":"Personal"})
                route.fulfill(response=response,json=payload)
            page.route("**/api/voices", with_reference)
            page.reload()
            expect(page.locator("#split")).to_be_enabled()
            expect(page.locator("#voice")).to_have_value("bn-arko")
            page.unroute("**/api/voices", with_reference)
            original = page.evaluate("project.rows.map(r=>r.clip.size)")
            page.click("#projectsLink")
            expect(page.locator(".project")).to_have_count(1)
            expect(page.locator(".project")).to_contain_text("Episode 6")
            page.click("#newProject")
            page.locator("#file").set_input_files({"name":"Episode 7.txt","mimeType":"text/plain",
                                                   "buffer":"নতুন পর্ব।".encode()})
            expect(page.locator("#name")).to_have_value("Episode 7")
            page.fill("#series", "AI reels")
            page.click("#submit")
            expect(page.locator("#title")).to_have_value("Episode 7")
            expect(page.locator("#source")).to_have_value("নতুন পর্ব।")
            second = page.url
            page.click("#voiceRoomLink")
            expect(page.frame_locator("#voiceWorkspace iframe").locator("#voiceSearch")).to_be_visible()
            page.click("#projectsLink")
            expect(page.locator("#list .project")).to_have_count(2)
            page.get_by_role("link",name="Episode 7",exact=False).click()
            expect(page.locator("#title")).to_have_value("Episode 7")
            page.select_option("#voice", "bn-arko")
            page.click("#generate")
            expect(page.locator("#playAll")).to_be_enabled()
            page.locator(".words").first.fill("নতুন লেখা।")
            page.click("#openRail")
            page.click("#railPending")
            expect(page.locator("#cueList button:visible")).to_have_count(1)
            page.locator("#cueList button:visible").click()
            expect(page.locator(".words").first).to_be_focused()
            page.click("#renderClip")
            expect(page.locator("#railPending")).to_be_disabled()
            page.click("#foldTimeline")
            expect(page.locator("#voiceTimeline")).to_be_hidden()
            page.click("#toggle")
            page.wait_for_function("document.querySelector('audio').currentTime>0")
            page.click("#toggle")
            page.click("#foldTimeline")
            expect(page.locator("#voiceTimeline")).to_be_visible()
            page.set_viewport_size({"width":390,"height":844})
            page.click("#openRail")
            page.click("#closeRail")
            page.click("#openExport")
            page.click("#recentTab")
            expect(page.locator("#exportRecent")).to_be_visible()
            page.keyboard.press("Escape")
            page.set_viewport_size({"width":1280,"height":800})
            page.click("#projectsLink")
            expect(page.locator(".project")).to_have_count(2)
            page.fill("#search", "আগের")
            expect(page.locator(".project")).to_have_count(1)
            page.click(".project")
            expect(page.locator("#title")).to_have_value("Episode 6")
            expect(page.locator("#playAll")).to_be_enabled()
            assert page.evaluate("project.rows.map(r=>r.clip.size)") == original
            tab = ctx.new_page()
            tab.goto(second)
            expect(tab.locator("#title")).to_have_value("Episode 7")
            tab.fill("#title", "Episode 7 revision")
            tab.locator("#title").press("Tab")
            tab.click("#projectsLink")
            tab.select_option("#seriesFilter","AI reels")
            expect(tab.locator(".project")).to_have_count(1)
            expect(tab.locator(".project")).to_contain_text("Episode 7 revision")
            page.reload()
            expect(page.locator("#title")).to_have_value("Episode 6")
            tab.get_by_role("button",name="Edit details for Episode 7 revision").click()
            tab.fill("#series","Tutorials")
            tab.check("#archived");tab.click("#submit")
            expect(tab.locator("#composer")).not_to_be_visible()
            tab.check("#collectionArchived")
            tab.select_option("#seriesFilter","Tutorials")
            expect(tab.locator(".project")).to_have_count(1)
            tab.get_by_role("button",name="Edit details for Episode 7 revision").click()
            tab.uncheck("#archived");tab.click("#submit")
            tab.check("#collectionActive")
            expect(tab.locator(".project")).to_have_count(1)
            tab.set_viewport_size({"width":360,"height":780})
            assert tab.evaluate("document.documentElement.scrollWidth<=innerWidth")
            tab.click("#newProject")
            tab.fill("#name","Blank episode")
            tab.click("#submit")
            expect(tab.locator("#source")).to_have_value("")
            expect(tab.locator("#generate")).to_be_disabled()
            tab.goto(url+"/?project=missing")
            expect(tab.locator("h1")).to_have_text("Projects")
            browser.close()
        print("PASS legacy episode with audio, new and blank projects, file import, search, series, separate tabs, mobile, missing project.")
    finally:
        server.terminate()
        server.wait()


if __name__ == "__main__":
    run()

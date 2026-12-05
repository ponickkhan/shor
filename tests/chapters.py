"""Exercise chapters through the editor, sidebar, project library and downloads."""
import json
import os
from pathlib import Path
import subprocess
import sys

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def drag(page, start, end, touch=False, cancel=False):
    selector = ".chapterGrip" if touch else ".chapterChoice"
    rows = page.locator("#chapterList " + selector)
    a, b = rows.nth(start).bounding_box(), rows.nth(end).bounding_box()
    x, y = a["x"] + a["width"]/2, a["y"] + a["height"]/2
    target = b["y"] + b["height"] * (.8 if end > start else .2)
    if touch:
        cdp = page.context.new_cdp_session(page)
        def contact(event, points):
            cdp.send("Input.dispatchTouchEvent", {"type": event, "touchPoints": points})
        contact("touchStart", [{"x":x, "y":y}])
        for i in range(1,9):
            contact("touchMove", [{"x":x, "y":y+(target-y)*i/8}])
        expect(page.locator("#chapterList .lifted")).to_have_count(1)
        contact("touchCancel" if cancel else "touchEnd", [])
        cdp.detach()
    else:
        page.mouse.move(x,y)
        page.mouse.down()
        page.mouse.move(x,target,steps=12)
        expect(page.locator("#chapterList .lifted")).to_have_count(1)
        page.mouse.up()


def main():
    server = subprocess.Popen([sys.executable, "studio.py", "--preset", "--port", "0"],
                              cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    try:
        url = server.stdout.readline().split()[1].rstrip("/")
        with sync_playwright() as driver:
            browser = driver.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            page = browser.new_page(has_touch=True,viewport={"width": 1440, "height": 900})
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(url + "/editor.html")
            expect(page.locator("#source")).to_be_editable()
            page.fill("#title","Chapter test")
            page.select_option("#voice","bn-arko")
            page.fill("#source","First chapter.")
            page.click("#generate")
            expect(page.locator("#playAll")).to_be_enabled()
            audio = page.evaluate("project.rows[0].takeId")
            assert audio
            paper = page.locator("#scriptWorkspace")
            bounds = paper.bounding_box()
            page.click("#chaptersLink")
            expect(page.locator("#chapterDesk")).to_be_visible()
            assert paper.bounding_box() == bounds
            page.click("#addChapter")
            expect(page.locator("#chapterTrigger")).to_contain_text("Chapter 2")
            expect(page.locator("#source")).to_have_value("")
            expect(page.locator("#playAll")).to_be_disabled()
            page.fill("#source","Draft for the finale")
            page.locator(".chapterGrip").nth(1).click()
            name = page.get_by_role("textbox", name="Chapter name")
            name.fill("Finale")
            name.press("Enter")
            page.locator(".chapterGrip").nth(1).press("ArrowUp")
            expect(page.locator(".chapterChoice").first).to_have_text("Finale")
            drag(page,0,1)
            expect(page.locator("#chapterList .chapterChoice").last).to_have_text("Finale")
            expect(page.locator("#chapterTrigger")).to_contain_text("Finale")
            drag(page,1,0)
            page.click("#chapterMore")
            with page.expect_download() as download:
                page.click("#chapterMetadata")
            metadata = json.loads(download.value.path().read_text())
            assert [c["name"] for c in metadata["chapters"]] == ["Finale","Chapter 1"]
            assert metadata["chapters"][1]["durationSeconds"] > 0
            page.click("#chapterTrigger")
            page.fill("#chapterSearch","1")
            page.locator("#chapterMatches button").click()
            expect(page.locator("#playAll")).to_be_enabled()
            assert page.evaluate("project.rows[0].takeId") == audio
            page.click("#voiceRoomLink")
            expect(page.frame_locator("iframe").locator("#voiceSearch")).to_be_visible()
            assert paper.bounding_box() == bounds
            page.click("#projectsLink")
            page.fill("#search","finale")
            page.locator("#list .project").click()
            page.click("#chaptersLink")
            page.locator("#chapterList .chapterChoice").first.click()
            expect(page.locator("#source")).to_have_value("Draft for the finale")
            page.wait_for_function("document.getElementById('saved').textContent === 'Saved on this device'")
            page.reload()
            expect(page.locator("#chapterTrigger")).to_contain_text("Finale")
            expect(page.locator("#source")).to_have_value("Draft for the finale")
            page.set_viewport_size({"width":390,"height":844})
            page.click("#showScript")
            expect(paper).to_be_visible()
            page.click("#chaptersLink")
            expect(page.locator("#chapterDesk")).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            drag(page,0,1,touch=True,cancel=True)
            expect(page.locator("#chapterList .chapterChoice").first).to_have_text("Finale")
            drag(page,0,1,touch=True)
            expect(page.locator("#chapterList .chapterChoice").last).to_have_text("Finale")
            page.evaluate("saving")
            page.reload()
            expect(page.locator("#chapterList .chapterChoice").last).to_have_text("Finale")
            expect(page.locator("#chapterTrigger")).to_contain_text("Finale")
            assert not errors, errors
            browser.close()
    finally:
        server.terminate()
        server.wait()
    print("PASS chapter editing, takes, search, reorder, metadata, persistence and sidebar navigation")


if __name__ == "__main__":
    main()

"""Inline startup status, direct entry, recovery, and saved drafts."""
import asyncio
import os
import subprocess
import sys
from pathlib import Path

from playwright.async_api import async_playwright, expect

ROOT=Path(__file__).resolve().parents[1]


async def check_placeholders(browser, url, width):
    page = await browser.new_page(viewport={"width": width, "height": 830}, reduced_motion="reduce")
    base = url.rstrip("/")
    await page.goto(base + "/projects.html")
    await expect(page.locator("#newProject")).to_be_enabled()
    project_id = await page.evaluate("""async () => {
        const db = await ProjectStore.connect();
        return ProjectStore.create(db, "Opening test", "", "A saved script.");
    }""")
    # Hold the actual data boundary, leaving CSS and JavaScript free to paint.
    await page.add_init_script("""document.addEventListener("DOMContentLoaded", () => {
        if (!document.querySelector(".projectTable")) return;
        const list = ProjectStore.list;
        ProjectStore.list = async db => {
            await new Promise(resolve => { window.releaseLibrary = resolve; });
            return list(db);
        };
    });""")
    await page.reload()
    placeholder = page.locator(".projectSkeleton .document-icon").first
    await expect(placeholder).to_be_visible()
    assert await placeholder.evaluate("el => getComputedStyle(el).animationName") == "none"
    box = await placeholder.bounding_box()
    await page.wait_for_function("typeof window.releaseLibrary === 'function'")
    await page.evaluate("releaseLibrary()")
    icon = page.locator("#list .document-icon").first
    await expect(icon).to_be_visible()
    actual = await icon.bounding_box()
    for axis in ("x", "y", "width", "height"):
        assert abs(actual[axis] - box[axis]) <= 1, (width, axis, box, actual)
    await page.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow'))")
    await expect(page.locator(".projectTable")).to_have_attribute("aria-busy", "true")
    await expect(icon).to_be_visible()
    await expect(placeholder).to_have_count(0)
    await page.evaluate("releaseLibrary()")
    await expect(page.locator(".projectTable")).to_have_attribute("aria-busy", "false")

    script_gate, booth_gate = asyncio.Event(), asyncio.Event()
    async def script(route):
        await script_gate.wait()
        await route.continue_()
    async def booth(route):
        await booth_gate.wait()
        await route.continue_()
    await page.route("**/editor.js", script)
    await page.route("**/my-voice.html", booth)
    project_url = f"{base}/editor.html?project={project_id}"
    await page.goto(project_url, wait_until="commit")
    await expect(page.locator(".scriptPlaceholder .sk").first).to_be_visible()
    paper = page.locator(".paper")
    left = (await paper.bounding_box())["x"]
    script_gate.set()
    await expect(page.locator("#source")).to_have_value("A saved script.")
    await expect(page.locator(".scriptPlaceholder")).to_be_hidden()
    assert (await paper.bounding_box())["x"] == left
    await expect(page.locator("#voiceRoomLink")).to_be_visible()
    script_gate.clear()
    await page.goto(project_url + "#voices", wait_until="commit")
    stub = page.locator(".libraryStub")
    await expect(stub).to_be_visible()
    assert await paper.is_visible() == (width > 840)
    assert await page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    script_gate.set()
    await expect(page.locator("#voiceWorkspace iframe")).to_have_count(1)
    await expect(stub).to_be_visible()
    await page.click("#editorRoomLink")
    await expect(paper).to_be_visible()
    booth_gate.set()
    await expect(page.locator("#voiceLoading")).to_have_attribute("hidden", "")
    await page.click("#voiceRoomLink")
    await expect(page.frame_locator("#voiceWorkspace iframe").locator("#voiceSearch")).to_be_visible()
    await expect(stub).to_be_hidden()
    await page.close()


async def main():
    server=subprocess.Popen([os.getenv("SHOR_TEST_PYTHON",sys.executable),"studio.py","--preset","--port","0"],
                            cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True)
    try:
        url=server.stdout.readline().split()[1]
        async with async_playwright() as driver:
            browser=await driver.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            page=await browser.new_page()
            gate=asyncio.Event()
            async def voices(route):
                await gate.wait()
                await route.continue_()
            await page.route("**/api/voices",voices)
            await page.goto(url.rstrip("/")+"/editor.html")
            panel=page.locator("#opening")
            await expect(panel).to_be_visible()
            assert await panel.evaluate("el=>!!el.closest('header')")
            await expect(page.locator(".openingInstrument")).to_have_count(0)
            await expect(page.locator("#openingStatus")).to_have_text("Finding local voices")
            await expect(page.locator("main")).to_have_attribute("inert","")
            gate.set()
            await expect(panel).to_be_hidden()
            await expect(page.locator("#source")).to_be_editable()
            await page.fill("#source","এখন কাজ শুরু করি।")
            await expect(page.locator("#saved")).to_have_text("Saved on this device")
            gate.clear()
            await page.reload()
            await expect(panel).to_be_visible()
            await expect(page.locator("#source")).to_have_value("এখন কাজ শুরু করি।")
            assert await page.locator("h1:has(#title)").evaluate("h=>getComputedStyle(h,'::after').height==='2px'")
            gate.set()
            await expect(panel).to_be_hidden()
            await page.goto(url+"?intro=1")
            await expect(page.locator(".openingInstrument")).to_have_count(0)
            await expect(panel).to_be_hidden(timeout=4000)
            await page.emulate_media(reduced_motion="reduce")
            await page.set_viewport_size({"width":360,"height":740})
            await page.reload()
            await expect(panel).to_be_hidden()
            await page.route("**/arranger.js",lambda route:route.abort())
            await page.reload()
            await expect(page.locator("#retryOpening")).to_be_visible()
            await expect(page.locator("#openingStatus")).to_contain_text("could not load")
            await page.unroute("**/arranger.js")
            await page.click("#retryOpening")
            await expect(panel).to_be_hidden()
            await expect(page.locator("#source")).to_have_value("এখন কাজ শুরু করি।")
            for width in (1440, 390):
                await check_placeholders(browser, url, width)
            await browser.close()
            print("PASS direct entry, slow-load header, old intro link, retry and preserved draft")
    finally:
        server.terminate()
        server.wait(timeout=10)


if __name__=="__main__":
    asyncio.run(main())

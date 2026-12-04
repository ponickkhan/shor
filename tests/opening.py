"""Inline startup status, direct entry, recovery, and saved drafts."""
import asyncio
import os
import subprocess
import sys
from pathlib import Path

from playwright.async_api import async_playwright, expect

ROOT=Path(__file__).resolve().parents[1]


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
            await browser.close()
            print("PASS direct entry, slow-load header, old intro link, retry and preserved draft")
    finally:
        server.terminate()
        server.wait(timeout=10)


if __name__=="__main__":
    asyncio.run(main())

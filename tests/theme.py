"""Check system appearance and explicit overrides in an isolated browser profile."""
import os
from pathlib import Path
import subprocess
import sys
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def main():
    server = subprocess.Popen(
        [os.getenv("SHOR_TEST_PYTHON", sys.executable), "studio.py", "--preset", "--port", "0"],
        cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
    )
    try:
        url = server.stdout.readline().split()[1]
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
            context = browser.new_context(color_scheme="light")
            page = context.new_page()
            page.goto(url.rstrip("/")+"/editor.html")
            root = page.locator("html")
            picker = page.get_by_role("button", name="Theme", exact=True)
            expect(root).to_have_attribute("data-theme", "light")
            picker.click()
            system = page.get_by_role("radio", name="System", exact=True)
            expect(system).to_be_checked()
            expect(system).to_be_focused()
            page.emulate_media(color_scheme="dark")
            expect(root).to_have_attribute("data-theme", "dark")
            for glyph in ("play", "pause"):
                expect(page.locator(f"#toggle .{glyph} path")).to_have_css("fill", "rgb(248, 248, 250)")
            page.get_by_role("radio", name="Light", exact=True).check()
            page.keyboard.press("Escape")
            expect(picker).to_be_focused()
            page.reload()
            expect(root).to_have_attribute("data-theme", "light")
            expect(page.locator(".paper")).to_have_css("background-color", "rgb(247, 247, 247)")
            tab = context.new_page()
            tab.goto(url.rstrip("/") + "/local-api.html")
            expect(tab.locator("html")).to_have_attribute("data-theme", "light")
            page.set_viewport_size({"width": 390, "height": 844})
            picker.click()
            expect(page.get_by_role("radio", name="Light", exact=True)).to_be_checked()
            menu = page.locator("#appearance").bounding_box()
            assert 0 <= menu["x"] and menu["x"] + menu["width"] <= 390
            page.get_by_role("radio", name="Dark", exact=True).check()
            expect(tab.locator("html")).to_have_attribute("data-theme", "dark")
            page.emulate_media(color_scheme="light")
            expect(root).to_have_attribute("data-theme", "dark")
            system.check()
            expect(root).to_have_attribute("data-theme", "light")
            expect(tab.locator("html")).to_have_attribute("data-theme", "light")
            page.keyboard.press("Escape")
            page.click("#openExport")
            expect(page.locator("#exportPanel")).to_have_css("background-color", "rgb(255, 255, 255)")
            browser.close()
    finally:
        server.terminate()
        server.wait()
    print("System changes, overrides, reload, tab sync, keyboard, mobile menu and export passed.")


if __name__ == "__main__":
    main()

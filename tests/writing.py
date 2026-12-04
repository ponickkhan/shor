"""Native mixed-script editing, IME, word handoff and responsive text layout."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

ENTRY = (Path(__file__).resolve().parents[1] / "web/editor.html").as_uri()
FIRST = "শুরু করি এবার।"
SECOND = "একই shot আবার shot দেখি।"


def check():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
        page = browser.new_page(viewport={"width":390, "height":844})
        page.goto(ENTRY)
        source = page.locator("#source")
        draft = "\n\n".join([FIRST, SECOND] + ["এই reel-এ পাঁচটা shot লিখেছি।"] * 30)
        source.fill(draft)
        source.evaluate("e=>e.setSelectionRange(3,3)")
        expect(page.locator("#draftInk span")).to_have_text(FIRST)
        assert source.evaluate("e=>e.clientHeight>innerHeight && e.scrollHeight<=e.clientHeight+1")
        expect(page.locator("#draftInk")).to_have_text(draft, use_inner_text=False)

        source.fill(FIRST + "\n\n" + SECOND)
        page.click("#split")
        fields = page.locator(".words")
        first, second = fields.nth(0), fields.nth(1)
        first.focus()
        first.evaluate("e=>e.setSelectionRange(e.value.length,e.value.length)")
        first.press("ArrowDown")
        expect(second).to_be_focused()
        assert second.evaluate("e=>e.selectionStart===0")
        second.press("ArrowUp")
        expect(first).to_be_focused()
        assert first.evaluate("e=>e.selectionEnd===e.value.length")

        # Browser IME preedit and commit exercise combining marks and conjuncts.
        cdp=page.context.new_cdp_session(page)
        original=first.input_value()
        first.evaluate("e=>e.setSelectionRange(0,e.value.indexOf(' '))")
        cdp.send("Input.imeSetComposition",{"text":"লিখে","selectionStart":4,"selectionEnd":4})
        cdp.send("Input.insertText",{"text":"লিখেছি"})
        changed="লিখেছি"+original[original.index(" "):]
        expect(first).to_have_value(changed)
        expect(page.locator(".lineInk span").first).to_have_text(changed)
        first.press("Meta+z" if page.evaluate("navigator.platform.startsWith('Mac')") else "Control+z")
        expect(first).to_have_value(original)
        page.click("#redoEdit")
        expect(first).to_have_value(changed)
        page.click("#undoMix")
        expect(first).to_have_value(original)
        first.fill(original+"\n"+("পাঁচটা shot লিখেছি। " * 12)+"\n")
        expect(page.locator("#redoEdit")).to_be_disabled()
        assert first.evaluate("e=>e.scrollHeight<=e.clientHeight+1 && e.clientHeight>100")
        first.fill(original)
        page.click("#renderAll")
        page.click("#fullView")
        page.click("#playAll")
        page.wait_for_function("!document.querySelector('audio').paused")
        page.click("#toggle")

        # Double-click the second occurrence on a different line from the playhead.
        reader=page.locator(".readerLine").nth(1)
        point=reader.evaluate("""el=>{
            const text=el.firstChild;const range=document.createRange();
            const start=text.textContent.lastIndexOf("shot");range.setStart(text,start);range.setEnd(text,start+4);
            const r=range.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2];
        }""")
        page.mouse.dblclick(*point)
        expect(source).to_be_focused()
        assert source.evaluate("e=>e.value.slice(e.selectionStart,e.selectionEnd).trim()")== "shot"
        assert source.evaluate("e=>e.selectionStart===e.value.lastIndexOf('shot')")
        page.keyboard.insert_text("ক্লিপ")
        assert source.input_value()==FIRST+"\n\n"+SECOND.replace("আবার shot","আবার ক্লিপ")
        print("PASS wrapped draft, native selection and undo, Bengali IME, adjacent lines and exact repeated-word correction")
        browser.close()


if __name__=="__main__":
    check()

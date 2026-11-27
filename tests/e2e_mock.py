"""End-to-end test in headless Chrome using the MOCK on-device model (?mock=1).

The mock replaces window.LanguageModel only; every call still goes through Firebase AI Logic
(getGenerativeModel + generateContent, ChromeAdapter, inferenceSource). Run after `npm run build`:
    npx vite preview --port 4173 &   then   python3 tests/e2e_mock.py
"""
import json, os, re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

BASE = os.environ.get("BASE", "http://localhost:4173")
ART = Path(__file__).parent / "artifacts"
ART.mkdir(exist_ok=True)
meta = json.loads((Path(__file__).parent.parent / "public/samples/samples.json").read_text())
expected = {s["file"].rsplit(".", 1)[0]: s["expected"] for s in meta["scripts"]}

def run():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", headless=True)
        ctx = b.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=1)
        page = ctx.new_page()
        external = []
        page.on("request", lambda r: external.append(r.url) if not r.url.startswith(BASE) and not r.url.startswith(("data:", "blob:")) else None)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))

        # 1. Without Nano: the privacy lock must refuse to mark (no silent cloud fallback).
        page.goto(BASE + "/")
        expect(page.locator(".chip.bad")).to_contain_text("No Gemini Nano")
        page.get_by_role("button", name="Try the demo class (8 synthetic scripts)").click()
        expect(page.locator("#toast")).to_contain_text("Demo loaded")
        page.get_by_role("button", name=re.compile("Scripts")).click()
        expect(page.locator(".thumb")).to_have_count(8)
        page.get_by_role("button", name=re.compile(r"^Mark 8 scripts")).click()
        expect(page.locator(".alert")).to_contain_text("not available in this browser")
        page.screenshot(path=str(ART / "0-no-nano-guard.png"))
        print("ok  privacy guard: refused to mark without an on-device model")

        # 2. Mock on-device model.
        page.goto(BASE + "/?mock=1")
        expect(page.locator("#mockBanner")).to_be_visible()
        page.once("dialog", lambda d: d.accept())
        page.get_by_role("button", name="Delete test").click()
        page.get_by_role("button", name="Try the demo class (8 synthetic scripts)").first.click()
        expect(page.locator("#toast")).to_contain_text("Demo loaded")
        expect(page.locator(".checks-edit li")).to_have_count(6)
        page.locator(".checks-edit li").first.locator("input.desc").fill("")
        page.get_by_role("button", name="✨ Build checks with Gemini").click()
        expect(page.locator(".card h2 .badge.dev")).to_be_visible(timeout=15000)
        expect(page.locator("#sumLine")).to_contain_text("6 of 6 marks")
        page.screenshot(path=str(ART / "1-rubric.png"))
        print("ok  rubric built via Firebase AI Logic (on-device mock), 6 checks summing to 6")

        page.get_by_role("button", name="Next: add scripts →").click()
        page.get_by_role("button", name=re.compile(r"^Mark 8 scripts")).click()
        page.wait_for_timeout(1200)
        page.screenshot(path=str(ART / "2-marking.png"))
        expect(page.locator(".thumb .st.ok")).to_have_count(8, timeout=60000)
        totals = {}
        for t in page.locator(".thumb").all():
            label = t.locator("input").input_value()
            totals[label] = int(t.locator(".st.ok").inner_text().split("/")[0])
        exact = sum(1 for k, v in totals.items() if expected.get(k) == v)
        print(f"ok  marked 8 scripts with mock; mock agrees with expected on {exact}/8: {totals}")
        assert page.locator(".thumb .badge.dev").count() == 8, "every script should be badged On this laptop"

        page.get_by_role("button", name=re.compile("Review")).click()
        card = page.locator("article.review").first
        before = int(card.locator(".total").inner_text().split("/")[0])
        was_met = "met" in card.locator(".tickbtn").last.get_attribute("class").split()
        card.locator(".tickbtn").last.click()
        after = before - 1 if was_met else before + 1
        card = page.locator("article.review").first
        expect(card.locator(".total")).to_have_text(f"{after}/6")
        expect(card.locator(".badge.you")).to_be_visible()
        page.screenshot(path=str(ART / "3-review.png"), full_page=False)
        print(f"ok  teacher override changed total {before} -> {after}")

        page.get_by_role("button", name=re.compile("Class report")).click()
        payload = page.locator("pre.payload").inner_text()
        for s in meta["scripts"]:
            name = s["text"].split("\n")[0].split(":")[1].split("(")[0].strip()
            assert name.lower() not in payload.lower(), f"name {name} leaked into payload"
            assert s["file"].split(".")[0] not in payload
        page.get_by_role("button", name=re.compile("Write re-teach report")).click()
        expect(page.locator(".report .headline")).to_contain_text("Mock report", timeout=15000)
        page.screenshot(path=str(ART / "4-report.png"), full_page=True)
        print("ok  anonymised payload has no names/labels; report generated")

        # 3. Persistence: reload keeps marks (IndexedDB).
        page.reload()
        page.get_by_role("button", name=re.compile("Scripts")).click()
        expect(page.locator(".thumb .st.ok")).to_have_count(8)
        print("ok  marks persisted across reload (IndexedDB)")

        assert not errors, errors
        assert not external, f"unexpected network requests: {external[:5]}"
        print("ok  no page errors; zero requests left the origin")
        b.close()

if __name__ == "__main__":
    try:
        run()
    except Exception as e:
        print("FAIL", e)
        sys.exit(1)

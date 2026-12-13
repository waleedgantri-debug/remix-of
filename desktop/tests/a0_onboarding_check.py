# Desktop onboarding check: trial screen, wrong and right activation code, logo step, then the system opens.
import asyncio, os
from pathlib import Path
from playwright.async_api import async_playwright, expect

expect.set_options(timeout=20_000)
BASE = "http://127.0.0.1:47821"
LOGO = Path(__file__).resolve().parents[1] / "mirror" / "l5e"

async def main():
    logo = next(p for p in LOGO.rglob("*.png"))
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        page = await browser.new_page(viewport={"width": 1280, "height": 1800})
        await page.goto(BASE + "/")
        await expect(page.get_by_text("7 أيام")).to_be_visible()
        await page.get_by_placeholder("كود التفعيل").fill("WRONG-CODE")
        await page.get_by_role("button", name="تفعيل الترخيص").click()
        await expect(page.get_by_text("الكود غلط")).to_be_visible()
        await page.get_by_placeholder("كود التفعيل").fill("MTQ-POS-2026-LY-7781")
        await page.get_by_role("button", name="تفعيل الترخيص").click()
        await expect(page.get_by_role("heading", name="حط شعار نشاطك")).to_be_visible()
        await page.locator("input[type=file]").set_input_files(str(logo))
        await page.get_by_role("button", name="حفظ الشعار والدخول").click()
        await expect(page.get_by_role("heading", name="حط شعار نشاطك")).to_have_count(0)
        await expect(page).to_have_url(BASE + "/login")
        print("onboarding OK")
        await browser.close()

asyncio.run(main())

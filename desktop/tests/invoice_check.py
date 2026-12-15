# Desktop build check: cashier signs in with the PIN, saves an invoice and prints it on A5.
# Run against a staged app served by desktop/scripts/serve-local.mjs (see desktop/scripts/check-local.sh).
import asyncio, os, re
from pathlib import Path
from playwright.async_api import async_playwright, expect

SHOTS = Path(os.environ.get("SHOTS", "/tmp/desktop-shots")); SHOTS.mkdir(parents=True, exist_ok=True)
expect.set_options(timeout=20_000)
BASE = "http://127.0.0.1:47821"
LEN = "الطول (م)"
WID = "العرض (م)"

async def login(page, role_label, pin):
    await page.goto(BASE + "/login", wait_until="domcontentloaded")
    await page.get_by_role("button").filter(has=page.get_by_text(role_label, exact=True)).first.click()
    for k in pin:
        await page.get_by_role("button", name=k, exact=True).click()
    await page.wait_for_url(re.compile(r"127\.0\.0\.1:47821/$"), timeout=30_000)

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(viewport={"width": 1280, "height": 1800})
        external = []
        context.on("request", lambda r: (not r.url.startswith(BASE) and not r.url.startswith(("data:", "blob:"))) and external.append(r.url))
        await context.add_init_script("window.__printCount=0;window.print=()=>{window.__printCount++}")
        page = await context.new_page()
        page.on("pageerror", lambda e: print("PAGEERROR:", e))
        page.on("console", lambda m: m.type == "error" and print("CONSOLE ERROR:", m.text[:300]))
        page.on("response", lambda r: r.status >= 400 and print("HTTP", r.status, r.request.method, r.url[:250]))
        try:
            await login(page, "كاشير", "222222")
            print("check 1 ok: cashier signed in with six digits")
            await page.get_by_placeholder("09XXXXXXXX").fill("0912345678")
            await page.get_by_placeholder("اسم الزبون").fill("محمد علي")
            sel = page.locator("table select").first
            await expect(sel.locator("option", has_text="سجاد عادي")).to_be_attached()
            await sel.select_option(index=1)
            await page.get_by_placeholder(LEN).first.fill("3")
            await page.get_by_placeholder(WID).first.fill("2")
            await page.screenshot(path=str(SHOTS / "cashier-filled.png"))
            await page.get_by_role("button", name="حفظ وتأكيد الفاتورة").click()
            await page.wait_for_url(re.compile(r"/invoice/"), timeout=30_000)
            print("check 2 ok: invoice saved, at", page.url)
            await expect(page.get_by_text("الكاشير: الكاشير", exact=True)).to_be_visible()
            await expect(page.get_by_text("محمد علي").first).to_be_visible()
            await page.screenshot(path=str(SHOTS / "invoice.png"))
            await page.wait_for_function("window.__printCount === 1")
            await page.wait_for_url(re.compile(r"/invoice/[^?]+$"))
            await page.get_by_role("button",name="طباعة الفاتورة",exact=True).click()
            await page.wait_for_function("window.__printCount === 2")
            pdf = await page.pdf(prefer_css_page_size=True)
            (SHOTS / "invoice.pdf").write_bytes(pdf)
            sizes = re.findall(rb"/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]", pdf)
            print("check 3: printed pages", len(sizes), "size in points", sizes[:1], "(A5 = 419.5 x 595.3)")
            await page.goto(BASE + "/orders", wait_until="domcontentloaded")
            await expect(page.get_by_text("محمد علي").first).to_be_visible()
            print("check 4 ok: invoice listed in orders")
            print("external requests:", sorted(set(external))[:10])
        except Exception:
            print("URL:", page.url)
            print(await page.locator("body").aria_snapshot())
            await page.screenshot(path=str(SHOTS / "failure.png"))
            raise
        finally:
            await browser.close()

asyncio.run(main())

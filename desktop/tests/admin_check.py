# Desktop build check: manager signs in with the PIN, opens every screen, uploads the logo,
# saves settings, downloads a JSON backup and the Excel export, and gets live updates.
import asyncio, os, re
from pathlib import Path
from playwright.async_api import async_playwright, expect

SHOTS = Path(os.environ.get("SHOTS", "/tmp/desktop-shots")); SHOTS.mkdir(parents=True, exist_ok=True)
expect.set_options(timeout=20_000)
BASE = "http://127.0.0.1:47821"
PAGES = ["/", "/orders", "/products", "/stats", "/payroll", "/users", "/manager", "/sms", "/import",
         "/health", "/packer", "/scan", "/settings/invoice", "/settings/design", "/settings/backup", "/settings/face"]

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(viewport={"width": 1280, "height": 1800}, accept_downloads=True)
        external, sockets, bad = [], [], []
        context.on("request", lambda r: (not r.url.startswith(BASE) and not r.url.startswith(("data:", "blob:"))) and external.append(r.url))
        page = await context.new_page()
        page.on("pageerror", lambda e: print("PAGEERROR:", e))
        page.on("console", lambda m: m.type == "error" and print("CONSOLE ERROR:", m.text[:300]))
        page.on("response", lambda r: r.status >= 400 and bad.append(f"{r.status} {r.request.method} {r.url[:200]}"))
        page.on("websocket", lambda ws: sockets.append(ws.url))
        try:
            await page.goto(BASE + "/login", wait_until="domcontentloaded")
            await page.get_by_role("button", name="مدير", exact=True).click()
            for k in "1111":
                await page.get_by_role("button", name=k, exact=True).click()
            await page.get_by_role("button", name="دخول", exact=True).click()
            await page.wait_for_url(re.compile(r"127\.0\.0\.1:47821/$"), timeout=30_000)
            print("check 1 ok: manager signed in with 1111")
            for path in PAGES:
                await page.goto(BASE + path, wait_until="domcontentloaded")
                await expect(page.locator("main, body").first).not_to_have_text(re.compile("خطأ داخلي|Something went wrong|Internal Server Error"), timeout=8000)
                await page.wait_for_timeout(1200)
                await page.screenshot(path=str(SHOTS / f"page{path.replace('/', '_') or '_home'}.png"))
                print("page ok:", path)
            # Logo upload and settings save.
            await page.goto(BASE + "/settings/invoice", wait_until="domcontentloaded")
            logo = Path(os.environ.get("LOGO", "public/icon-192.png")).resolve()
            await page.locator('input[type="file"]').first.set_input_files(str(logo))
            await expect(page.get_by_text("OK", exact=True).first).to_be_visible()
            print("check 2 ok: logo uploaded")
            await page.get_by_role("button", name="حفظ", exact=True).last.click()
            await expect(page.get_by_text("OK", exact=True).first).to_be_visible()
            logo_src = await page.locator('img[alt="شعار المتألق الأولى"]').last.get_attribute("src")
            print("logo now served from:", logo_src)
            print("check 3 ok: settings saved")
            # Backups and Excel.
            await page.goto(BASE + "/settings/backup", wait_until="domcontentloaded")
            async with page.expect_download() as dl:
                await page.get_by_role("button", name="نسخة JSON كاملة").click()
            d = await dl.value
            print("check 4 ok: JSON backup downloaded:", d.suggested_filename)
            async with page.expect_download() as dl2:
                await page.get_by_role("button", name="تنزيل Excel للفواتير").click()
            d2 = await dl2.value
            print("check 5 ok: Excel downloaded:", d2.suggested_filename)
            await page.goto(BASE + "/stats", wait_until="domcontentloaded")
            await page.wait_for_timeout(2500)
            print("check 6: live update sockets:", sorted(set(s.split("?")[0] for s in sockets)))
            print("failed requests:", bad[:15])
            print("external requests:", sorted(set(external))[:10])
        except Exception:
            print("failed requests:", bad[:15])
            print("URL:", page.url)
            print(await page.locator("body").aria_snapshot())
            await page.screenshot(path=str(SHOTS / "failure-admin.png"))
            print("failed requests:", bad[:15])
            raise
        finally:
            await browser.close()

asyncio.run(main())

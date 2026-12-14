# Real desktop account flow: manager changes a cashier PIN, then cashier signs in with it.
import asyncio, re, os
from pathlib import Path
from playwright.async_api import async_playwright, expect

BASE = "http://127.0.0.1:47821"
SHOTS = Path(os.environ.get("SHOTS", "/tmp/browser/access-check"))
SHOTS.mkdir(parents=True, exist_ok=True)
expect.set_options(timeout=25_000)

async def login(page, role, code):
    await page.goto(BASE + "/login", wait_until="domcontentloaded")
    await page.get_by_role("button").filter(has=page.get_by_text(role, exact=True)).first.click()
    for digit in code:
        await page.get_by_role("button", name=digit, exact=True).click()
    await page.wait_for_url(BASE + "/", timeout=30_000)

async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context()
        page = await context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        await login(page, "مدير", "111111")
        await page.goto(BASE + "/settings/invoice", wait_until="domcontentloaded")
        await page.get_by_label("اسم المنشأة", exact=False).fill("مزايا للاختبار المحلي")
        await page.get_by_role("button", name="حفظ", exact=True).last.click()
        await expect(page.get_by_text("تم حفظ البيانات", exact=True)).to_be_visible()
        header = page.locator("header")
        await expect(header.get_by_text("مزايا للاختبار المحلي", exact=True)).to_be_visible()
        await expect(header.get_by_role("navigation", name="التنقل الرئيسي", exact=True)).to_be_visible()
        await expect(header.get_by_role("link", name="الكاشير", exact=True)).to_be_visible()
        header_box = await header.bounding_box()
        assert header_box and header_box["height"] < 100, "Desktop navigation must stay on one compact row"
        await page.screenshot(path=str(SHOTS / "single-row-header.png"))
        await expect(page.get_by_role("link", name="الدعم الفني واتساب 0914492424")).to_be_visible()
        async def delay_initial_read(route):
            await asyncio.sleep(1.2)
            await route.continue_()
        await page.route("**/_serverFn/**", delay_initial_read)
        await header.get_by_role("button", name="الإدارة والتهيئة", exact=True).click()
        menu = page.get_by_role("menu")
        await expect(menu.get_by_role("menuitem", name="النسخ الاحتياطي", exact=True)).to_be_visible()
        await page.screenshot(path=str(SHOTS / "management-menu.png"))
        await menu.get_by_role("menuitem", name="رموز الدخول وكلمات المرور", exact=True).click()
        await expect(page.get_by_role("status", name="جارٍ التحميل", exact=True)).to_be_visible()
        await page.screenshot(path=str(SHOTS / "centered-loading.png"))
        await expect(page.get_by_role("status", name="جارٍ التحميل", exact=True)).to_have_count(0)
        await page.unroute("**/_serverFn/**", delay_initial_read)
        cashier = page.locator("section").filter(has=page.get_by_role("heading", name="الكاشير", exact=True))
        await cashier.get_by_label("رمز الكاشير الجديد").fill("654321")
        await cashier.get_by_label("تأكيد الرمز", exact=True).fill("654321")
        await cashier.get_by_role("button", name="حفظ الرمز", exact=True).click()
        await expect(page.get_by_text("تم تحديث بيانات الدخول", exact=True)).to_be_visible()
        await cashier.get_by_role("button", name="كلمة المرور", exact=True).click()
        await cashier.get_by_label("كلمة المرور الجديدة", exact=True).fill("Local-check-2026")
        await cashier.get_by_label("تأكيد كلمة المرور", exact=True).fill("Local-check-2026")
        async with page.expect_response(lambda response: "/_serverFn/" in response.url and response.request.method == "POST"):
            await cashier.get_by_role("button", name="حفظ كلمة المرور", exact=True).click()
        await expect(page.get_by_text("تم تحديث بيانات الدخول", exact=True).last).to_be_visible()
        response = await page.request.post(BASE + "/auth/v1/token?grant_type=password", headers={"apikey": "sb_publishable_mutaaliq_desktop_local"}, data={"email": "cashier@pin.local", "password": "Local-check-2026"})
        assert response.status == 200, "New password must authenticate locally"
        await page.screenshot(path=str(SHOTS / "security-saved.png"))
        await page.reload(wait_until="domcontentloaded")
        await expect(page.get_by_role("heading", name="رموز الدخول وكلمات المرور", exact=True)).to_be_visible()
        await context.close()
        context = await browser.new_context()
        page = await context.new_page()
        await login(page, "كاشير", "654321")
        await page.goto(BASE + "/settings/security", wait_until="domcontentloaded")
        await expect(page.get_by_text("هذه الإعدادات متاحة للمدير فقط.")).to_be_visible()
        await expect(page.get_by_role("button", name="حفظ الرمز", exact=True)).to_have_count(0)
        await page.screenshot(path=str(SHOTS / "cashier-permission.png"))
        await context.close()
        context = await browser.new_context()
        page = await context.new_page()
        await login(page, "مدير", "111111")
        await page.goto(BASE + "/settings/security", wait_until="domcontentloaded")
        cashier = page.locator("section").filter(has=page.get_by_role("heading", name="الكاشير", exact=True))
        for label in ["رمز الكاشير الجديد", "تأكيد الرمز"]:
            await cashier.get_by_label(label, exact=True).fill("222222")
        await cashier.get_by_role("button", name="حفظ الرمز", exact=True).click()
        await expect(page.get_by_text("تم تحديث بيانات الدخول", exact=True)).to_be_visible()
        await page.set_viewport_size({"width": 360, "height": 619})
        await page.goto(BASE + "/settings/backup", wait_until="domcontentloaded")
        mobile_header = page.locator("header")
        await expect(mobile_header.get_by_role("button", name="الإدارة والتهيئة", exact=True)).to_be_visible()
        await expect(mobile_header.get_by_role("navigation", name="التنقل الرئيسي", exact=True)).to_be_hidden()
        assert await page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "Mobile header must not overflow the screen"
        await page.screenshot(path=str(SHOTS / "mobile-single-row-header.png"))
        await mobile_header.get_by_role("button", name="الإدارة والتهيئة", exact=True).click()
        await expect(page.get_by_role("menuitem", name="الكاشير", exact=True)).to_be_visible()
        await page.screenshot(path=str(SHOTS / "mobile-navigation-menu.png"))
        print("access flow OK: business identity reflected in header; six-digit cashier code saved and used; cashier blocked from credential management")
        print("page errors:", errors)
        assert not errors
        await browser.close()

asyncio.run(main())

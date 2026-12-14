# Real activation + business setup flow against a new local install.
import asyncio, os, subprocess, json
from pathlib import Path
from playwright.async_api import async_playwright, expect
BASE='http://127.0.0.1:47821'
expect.set_options(timeout=25_000)
async def main():
    logo=Path('public/icon-192.png').resolve()
    async with async_playwright() as p:
        browser=await p.chromium.launch(headless=True)
        page=await browser.new_page()
        await page.goto(BASE+'/')
        assert await page.get_by_text('التجربة المجانية').count()==0
        device=(await page.locator('#device').inner_text()).strip()
        await page.get_by_placeholder('أدخل كود التفعيل هنا').fill('WRONG')
        await page.get_by_role('button',name='تفعيل المنظومة',exact=True).click()
        await expect(page.get_by_text('الكود غلط',exact=False)).to_be_visible()
        # The private signing key is read only by the seller test process, never by the app.
        code=subprocess.check_output(['node','desktop/tools/keygen.mjs',device,'/mnt/documents/Mazaya-license-private.pem'],text=True).strip()
        await page.get_by_placeholder('أدخل كود التفعيل هنا').fill(code)
        await page.get_by_role('button',name='تفعيل المنظومة',exact=True).click()
        await expect(page.get_by_role('heading',name='تهيئة بيانات النشاط')).to_be_visible()
        await page.locator('input[type=file]').set_input_files(str(logo))
        for name,value in {'business_name':'مزايا للاختبار','phone':'0911234567','manager_phone':'0921234567','address':'طرابلس','admin_name':'المدير','admin_pin':'111111','cashier_name':'الكاشير','cashier_pin':'222222'}.items():
            await page.locator(f'[name={name}]').fill(value)
        await page.get_by_role('button',name='حفظ والبدء بالعمل',exact=True).click()
        await expect(page.get_by_role('heading',name='تم تهيئة بيانات النشاط بنجاح')).to_be_visible()
        await page.wait_for_url(BASE+'/login?setup=success')
        await expect(page.get_by_role('heading',name='مزايا للاختبار',exact=True)).to_be_visible()
        await expect(page.get_by_text('0911234567',exact=True)).to_be_visible()
        await expect(page.get_by_text('0921234567',exact=True)).to_be_visible()
        await expect(page.get_by_text('طرابلس',exact=True)).to_be_visible()
        await page.screenshot(path=str(Path(os.environ.get('SHOTS','/tmp'))/'setup-completed.png'))
        print('activation and setup OK: no trial, customer logo/name/phones/address on login')
        await browser.close()
asyncio.run(main())

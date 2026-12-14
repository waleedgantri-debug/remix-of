# Signed-in manager exports, validates and stages a complete local restore.
import asyncio,os
from pathlib import Path
from playwright.async_api import async_playwright,expect
BASE='http://127.0.0.1:47821'
expect.set_options(timeout=30_000)
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True)
  context=await browser.new_context(accept_downloads=True)
  page=await context.new_page()
  denied=await page.request.get(BASE+'/__desktop/status')
  assert denied.status==401
  await page.goto(BASE+'/login')
  await page.get_by_role('button').filter(has=page.get_by_text('مدير',exact=True)).first.click()
  for digit in '111111':await page.get_by_role('button',name=digit,exact=True).click()
  await page.wait_for_url(BASE+'/')
  await page.goto(BASE+'/settings/backup')
  await expect(page.get_by_role('heading',name='Google Drive الأسبوعي')).to_be_visible()
  async with page.expect_download() as d:await page.get_by_role('button',name='تصدير نسخة كاملة').click()
  download=await d.value
  target=Path('/tmp/browser/local-backup-roundtrip.mzy');target.parent.mkdir(parents=True,exist_ok=True);await download.save_as(str(target))
  assert target.stat().st_size>0
  bad=Path('/tmp/browser/bad-backup.mzy');bad.write_bytes(b'invalid')
  page.on('dialog',lambda dialog:dialog.accept())
  await page.locator('input[type=file]').set_input_files(str(bad))
  await expect(page.get_by_text('ملف النسخة غير صالح',exact=False).first).to_be_visible()
  await page.locator('input[type=file]').set_input_files(str(target))
  await expect(page.get_by_role('button',name='إعادة التشغيل وإكمال الاسترجاع')).to_be_visible()
  shots=Path(os.environ.get('SHOTS','/tmp/browser'));await page.screenshot(path=str(shots/'backup-restore-ready.png'))
  # Current database is still operational until restart; the check-local script restarts next.
  await page.goto(BASE+'/orders')
  await expect(page.get_by_text('فاتورة محمد',exact=False).first).to_be_visible()
  print('backup OK: full export, corrupted import rejected, valid restore staged, current invoice still visible')
  await browser.close()
asyncio.run(main())

# Manager creates named accounts; selected user cannot use a different person's PIN.
import asyncio,os
from pathlib import Path
from playwright.async_api import async_playwright,expect
BASE='http://127.0.0.1:47821'
expect.set_options(timeout=25_000)
async def login(page,label,pin):
 await page.goto(BASE+'/login')
 await page.get_by_role('button').filter(has=page.get_by_text(label,exact=True)).first.click()
 for digit in pin:await page.get_by_role('button',name=digit,exact=True).click()
 await page.wait_for_url(BASE+'/')
async def main():
 async with async_playwright() as p:
  browser=await p.chromium.launch(headless=True)
  context=await browser.new_context()
  page=await context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
  await login(page,'مدير','111111')
  await page.goto(BASE+'/users')
  for name,role,pin in [('وليد','admin','123456'),('محمد','cashier','234567')]:
   await page.get_by_placeholder('الاسم الكامل').fill(name)
   await page.get_by_label('رمز المستخدم الجديد').fill(pin)
   await page.locator('form select').select_option(role)
   await page.locator('form').get_by_role('button',name='إضافة',exact=True).click()
   await expect(page.get_by_role('cell',name=name,exact=False)).to_be_visible()
  await context.close()
  context=await browser.new_context();page=await context.new_page()
  await page.goto(BASE+'/login')
  await page.get_by_role('button').filter(has=page.get_by_text('وليد',exact=True)).click()
  for digit in '234567':await page.get_by_role('button',name=digit,exact=True).click()
  await expect(page.get_by_text('الرمز غير صحيح لهذا المستخدم',exact=False)).to_be_visible()
  assert '/login' in page.url
  for digit in '123456':await page.get_by_role('button',name=digit,exact=True).click()
  await page.wait_for_url(BASE+'/')
  await page.goto(BASE+'/users')
  await expect(page.get_by_role('heading',name='إدارة المستخدمين',exact=False)).to_be_visible()
  await context.close()
  context=await browser.new_context();page=await context.new_page()
  await login(page,'محمد','234567')
  await page.goto(BASE+'/settings/backup')
  await page.wait_for_url(BASE+'/')
  await page.get_by_placeholder('09XXXXXXXX').fill('0913333333')
  await page.get_by_placeholder('اسم الزبون').fill('فاتورة محمد')
  await page.locator('table select').first.select_option(index=1)
  await page.get_by_placeholder('الطول (م)').first.fill('2')
  await page.get_by_placeholder('العرض (م)').first.fill('2')
  await page.get_by_role('button',name='حفظ وتأكيد الفاتورة').click()
  await page.wait_for_url('**/invoice/**')
  await expect(page.get_by_text('الكاشير: محمد',exact=True)).to_be_visible()
  await page.reload();await expect(page.get_by_text('الكاشير: محمد',exact=True)).to_be_visible()
  await page.screenshot(path=str(Path(os.environ.get('SHOTS','/tmp'))/'named-cashier-invoice.png'))
  print('named accounts OK: وليد مدير، محمد كاشير؛ wrong-user PIN rejected; cashier printed after reload')
  assert not errors
  await browser.close()
asyncio.run(main())

# Destructive scenario runs exclusively on a copy of the local integration-test data.
import asyncio, os, shutil, subprocess, json
from pathlib import Path
from playwright.async_api import async_playwright, expect
BASE='http://127.0.0.1:47821'
WORK=Path('/tmp/mutaaliq-full-reset-check')
STAGE=Path('/tmp/mutaaliq-desktop-check/stage')
DATA=WORK/'data'
SHOTS=WORK/'shots'
expect.set_options(timeout=30_000)
async def main():
    WORK.mkdir(parents=True,exist_ok=True);SHOTS.mkdir(exist_ok=True)
    if DATA.exists():shutil.rmtree(DATA)
    shutil.copytree('/tmp/mutaaliq-desktop-check/data',DATA)
    (DATA/'backup-preferences.json').unlink(missing_ok=True)
    async def start():
        log_path=WORK/'server.log'
        previous=log_path.stat().st_size if log_path.exists() else 0
        log=open(log_path,'a')
        proc=subprocess.Popen(['node','desktop/scripts/serve-reset-check.mjs',str(STAGE),str(DATA)],stdout=log,stderr=log)
        for _ in range(180):
            if proc.poll() is not None:raise RuntimeError('Local reset server failed: '+log_path.read_text()[previous:])
            if 'ready http://' in log_path.read_text()[previous:]:return proc
            await asyncio.sleep(.25)
        proc.terminate();proc.wait(timeout=30)
        raise RuntimeError('Local server did not become ready: '+log_path.read_text()[previous:])
    proc=await start()
    try:
        async with async_playwright() as p:
            browser=await p.chromium.launch(headless=True)
            context=await browser.new_context()
            page=await context.new_page();errors=[]
            page.on('pageerror',lambda e:errors.append(str(e)))
            await page.goto(BASE+'/login')
            await page.get_by_role('button').filter(has=page.get_by_text('مدير',exact=True)).first.click()
            for digit in '111111':await page.get_by_role('button',name=digit,exact=True).click()
            await page.wait_for_url(BASE+'/')
            # Already saved invoice: real rendering and immediate dispatch, with printer mocked only.
            await page.goto(BASE+'/orders')
            # Get the saved ID from the local database through the manager's UI cache/session, not privileged credentials.
            token=await page.evaluate("() => Object.values(localStorage).map(v=>{try{return JSON.parse(v)}catch{return null}}).find(v=>v?.access_token)?.access_token")
            assert token
            headers={'Authorization':'Bearer '+token,'apikey':'sb_publishable_mutaaliq_desktop_local'}
            response=await page.request.get(BASE+'/rest/v1/invoices?select=id&limit=1',headers=headers)
            rows=await response.json();assert rows
            await page.add_init_script("window.__prints=[];window.print=()=>window.__prints.push({at:performance.now(),hasImage:document.querySelectorAll('img').length});")
            await page.goto(BASE+'/invoice/'+rows[0]['id']+'?print=1')
            await page.wait_for_function('window.__prints.length === 1')
            await page.wait_for_url(BASE+'/invoice/'+rows[0]['id'])
            await page.get_by_role('button',name='طباعة الفاتورة',exact=True).click()
            await page.wait_for_function('window.__prints.length === 2')
            await page.screenshot(path=str(SHOTS/'ready-invoice-print.png'))
            await page.goto(BASE+'/settings/security')
            button=page.get_by_role('button',name='حذف جميع البيانات',exact=True)
            await expect(button).to_be_disabled()
            code=page.get_by_label('رمز تأكيد الحذف')
            await code.fill('000000000');await expect(button).to_be_disabled()
            await code.fill('0000000001');await expect(button).to_be_disabled()
            await code.fill('0000000000');await expect(button).to_be_enabled()
            page.on('dialog',lambda dialog:dialog.accept())
            await button.click()
            await expect(page.get_by_text('ارفع نسخة من النسخ الاحتياطية على Google Drive، بعدها احذف',exact=False).first).to_be_visible()
            assert not (DATA/'pending-delete.json').exists()
            await page.goto(BASE+'/settings/backup')
            await page.get_by_role('button',name='رفع نسخة الآن',exact=True).click()
            await expect(page.get_by_text('تم بنجاح',exact=True).first).to_be_visible()
            await page.goto(BASE+'/settings/security')
            await page.get_by_label('رمز تأكيد الحذف').fill('0000000000')
            await page.get_by_role('button',name='حذف جميع البيانات',exact=True).click()
            await expect(page.get_by_role('button',name='إعادة التشغيل وإكمال الحذف')).to_be_visible()
            await page.screenshot(path=str(SHOTS/'full-reset-confirmed.png'))
            # No changes may be made after staging a reset.
            denied=await page.request.post(BASE+'/rest/v1/customers',headers=headers,data={'name':'must-not-save'})
            assert denied.status==409
            old=json.loads((DATA/'license.json').read_text());assert old['logoDone']
            assert (DATA/'pgdata').exists()
            proc.terminate();proc.wait(timeout=30)
            proc=await start()
            await context.close()
            context=await browser.new_context()
            page=await context.new_page()
            page.on('pageerror',lambda e:errors.append(str(e)))
            await page.goto(BASE+'/')
            await expect(page.get_by_role('heading',name='تهيئة بيانات النشاط')).to_be_visible()
            new=json.loads((DATA/'license.json').read_text());assert old['code']==new['code'];assert not new.get('logoDone')
            await page.screenshot(path=str(SHOTS/'full-reset-new-setup.png'))
            # New setup replaces all old users and identity; the first invoice starts at one.
            await page.locator('input[type=file]').set_input_files(str(Path('public/icon-192.png').resolve()))
            for name,value in {'business_name':'نشاط جديد بعد الحذف','phone':'0911234567','address':'طرابلس','admin_name':'مدير جديد','admin_pin':'333333','cashier_name':'كاشير جديد','cashier_pin':'444444'}.items():
                await page.locator('[name='+name+']').fill(value)
            await page.get_by_role('button',name='حفظ والبدء بالعمل',exact=True).click()
            await page.wait_for_url(BASE+'/login?setup=success')
            await expect(page.get_by_role('heading',name='نشاط جديد بعد الحذف',exact=True)).to_be_visible()
            assert await page.get_by_text('وليد',exact=True).count()==0
            await page.get_by_role('button').filter(has=page.get_by_text('مدير جديد',exact=True)).click()
            for digit in '333333':await page.get_by_role('button',name=digit,exact=True).click()
            await page.wait_for_url(BASE+'/')
            await page.goto(BASE+'/orders')
            assert await page.get_by_text('فاتورة محمد',exact=False).count()==0
            token=await page.evaluate("() => Object.values(localStorage).map(v=>{try{return JSON.parse(v)}catch{return null}}).find(v=>v?.access_token)?.access_token")
            headers={'Authorization':'Bearer '+token,'apikey':'sb_publishable_mutaaliq_desktop_local'}
            response=await page.request.post(BASE+'/rest/v1/products',headers=headers,data={'name':'صنف جديد','pricing_mode':'per_sqm','unit_price':5,'sort_order':1})
            assert response.status in (200,201)
            await page.goto(BASE+'/')
            await page.get_by_placeholder('09XXXXXXXX').fill('0913333333')
            await page.get_by_placeholder('اسم الزبون').fill('أول فاتورة جديدة')
            await page.locator('table select').first.select_option(index=1)
            await page.get_by_placeholder('الطول (م)').first.fill('2')
            await page.get_by_placeholder('العرض (م)').first.fill('2')
            await page.get_by_role('button',name='حفظ وتأكيد الفاتورة').click()
            await page.wait_for_url('**/invoice/**')
            await expect(page.get_by_text('أول فاتورة جديدة',exact=True)).to_be_visible()
            await expect(page.get_by_text('0000001',exact=False).first).to_be_visible()
            await page.screenshot(path=str(SHOTS/'full-reset-empty-orders.png'))
            assert not errors,errors
            print('Full reset OK: valid manager confirmation, safety backup, write freeze, restart to setup, same license, new accounts, old invoice absent; automatic and manual printing each dispatched once')
            await browser.close()
    finally:
        if proc.poll() is None:proc.terminate();proc.wait(timeout=30)
asyncio.run(main())

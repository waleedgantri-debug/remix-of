// The trial / activation and logo screens shown before the system opens.
const style = `
@import url('/__mirror/fonts/fonts.css');
:root{--support-foreground:#176e39;--support-border:#e5e9f2;--support-muted:#5b6475}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f4f6fb;font-family:Cairo,'IBM Plex Sans Arabic',sans-serif;color:#1b2333}
.card{width:min(460px,92vw);background:#fff;border-radius:20px;box-shadow:0 12px 40px #1b233322;padding:32px;text-align:center}
h1{font-size:24px;margin:0 0 8px}p{color:#5b6475;margin:0 0 20px;line-height:1.8}
.big{font-size:44px;font-weight:800;color:#2453c7;margin:8px 0}
input{width:100%;padding:14px;border:1px solid #cfd6e4;border-radius:12px;font:inherit;font-size:18px;text-align:center;letter-spacing:2px;margin-bottom:12px}
button{width:100%;padding:14px;border:0;border-radius:12px;font:inherit;font-size:17px;font-weight:700;cursor:pointer;margin-top:8px}
.primary{background:#2453c7;color:#fff}.ghost{background:#eef2fb;color:#2453c7}
.err{color:#c62828;min-height:24px;margin:4px 0}hr{border:0;border-top:1px solid #e5e9f2;margin:22px 0}
.support{display:flex;align-items:center;justify-content:center;gap:10px;margin-top:22px;padding-top:18px;border-top:1px solid var(--support-border);text-decoration:none;color:var(--support-foreground);font-size:14px}.support svg{width:28px;height:28px;flex-shrink:0}.support b{display:block;direction:ltr}.credit{font-size:11px;color:var(--support-muted);margin:14px 0 0}
img{max-width:160px;max-height:160px;object-fit:contain;margin:10px auto;display:block}`;

const page = (body) => `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>Mutaaliq POS</title><style>${style}</style></head><body><div class="card">${body}<a class="support" href="https://wa.me/218914492424" target="_blank" rel="noopener noreferrer" aria-label="الدعم الفني واتساب 0914492424"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.7 15L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18a8 8 0 0 1-4-1.1l-.4-.2-2.8.8.8-2.7-.3-.5A8 8 0 1 1 12 20Zm4.6-5.8-1.8-.9c-.3-.1-.4-.1-.6.2l-.8 1c-.2.2-.3.2-.6.1a6.5 6.5 0 0 1-3.3-2.9c-.1-.2 0-.3.1-.5l.4-.4c.2-.2.2-.3.2-.5l-.8-1.9c-.1-.4-.3-.4-.5-.4h-.4c-.2 0-.4.1-.5.3-.2.2-.7.7-.7 1.7s.7 2 .9 2.2c.1.1 1.6 2.5 3.9 3.5 1.6.7 2.2.7 2.8.6.5-.1 1.4-.6 1.6-1.1.2-.6.2-1 .1-1.1Z"/></svg><span>الدعم الفني<b>0914492424</b></span></a><p class="credit">من تصميم libot للبرمجيات والنظم</p></div></body></html>`;

export function licensePage(status, error = "") {
  const trial = status.expired
    ? `<h1>انتهت التجربة المجانية</h1><p>باش تكمل تستعمل المنظومة، دخّل كود التفعيل.</p>`
    : `<h1>أهلاً بيك في المنظومة</h1><p>عندك تجربة مجانية</p><div class="big">${status.daysLeft} أيام</div>
       <form method="post" action="/__license/trial"><button class="primary">ابدأ التجربة المجانية</button></form><hr>
       <p>اشتريت الترخيص؟ دخّل كود التفعيل:</p>`;
  return page(`${trial}
    <form method="post" action="/__license/activate">
      <input name="code" placeholder="كود التفعيل" autocomplete="off" required>
      <div class="err">${error}</div>
      <button class="${status.expired ? "primary" : "ghost"}">تفعيل الترخيص</button>
    </form>`);
}

export function logoPage(error = "") {
  return page(`<h1>حط شعار نشاطك</h1><p>الشعار يطلع في الفواتير والطباعة.</p>
    <form method="post" action="/__license/logo" enctype="multipart/form-data">
      <img id="pv" hidden alt="">
      <input type="file" name="logo" accept="image/*" required onchange="const f=this.files[0];if(f){pv.src=URL.createObjectURL(f);pv.hidden=false}">
      <div class="err">${error}</div>
      <button class="primary">حفظ الشعار والدخول</button>
    </form>`);
}

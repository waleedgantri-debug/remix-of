const CHANNEL = "mutaaliq:print-invoice";
const ORIGIN = "http://127.0.0.1:47821";

function isInvoiceUrl(raw) {
  try {
    const url = new URL(raw);
    return url.origin === ORIGIN && /^\/invoice\/[^/]+\/?$/.test(url.pathname);
  } catch { return false; }
}

function registerInvoicePrinting(ipcMain, dialog) {
  const pending = new Set();
  ipcMain.handle(CHANNEL, async (event) => {
    const contents = event.sender;
    if (contents.isDestroyed() || event.senderFrame !== contents.mainFrame || !isInvoiceUrl(event.senderFrame.url)) {
      throw new Error("Invoice printing is restricted to the local invoice window");
    }
    if (pending.has(contents.id)) return false;
    pending.add(contents.id);
    try {
      return await new Promise((resolve) => {
        const finish = (success, reason) => {
          if (!success) {
            dialog.showErrorBox("تعذر إرسال الفاتورة للطابعة", "الفاتورة ما زالت محفوظة. تأكد من الطابعة الافتراضية في ويندوز ثم أعد الطباعة.\n\n" + (reason || ""));
          }
          resolve(success);
        };
        try {
          // Omitting deviceName uses Windows' default printer. Never retry automatically.
          contents.print({ silent: true, printBackground: true, pageSize: "A5", landscape: false, copies: 1, margins: { marginType: "none" } }, finish);
        } catch (error) { finish(false, error.message); }
      });
    } finally { pending.delete(contents.id); }
  });
}

module.exports = { CHANNEL, isInvoiceUrl, registerInvoicePrinting };
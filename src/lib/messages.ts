// SMS message templates — manual phone SMS Intent system.
// All templates are kept short (close to 70 chars) for a single SMS segment.

export const BRAND = "المتألق الأولى";

const fmt = (n: number) =>
  Number.isInteger(n) ? String(n) : (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);

/** أ - استلام السجاد */
export function tplReceived(invoiceNumber: number) {
  return `المتألق الأولى لغسيل السجاد: تم استلام طلبيتك بنجاح. رقم الفاتورة: ${invoiceNumber}. سنقوم بإشعارك فور جاهزية السجاد للاستلام. شكراً لثقتكم.`;
}

/** ب - السجاد جاهز للاستلام */
export function tplReady(invoiceNumber: number) {
  return `المتألق الأولى: سجادكم جاهز تماماً للاستلام الآن، فاتورة: ${invoiceNumber}`;
}

/** ج - تسليم جزئي ودفع جزئي بالقطعة */
/** ج - تسليم جزئي (بالقطعة) */
export function tplPartial(
  invoiceNumber: number,
  _remainingAmount: number,
  remainingItems: number,
  deliveredItems: number = 0,
) {
  return `المتألق الأولى، فاتورة رقم ${invoiceNumber}: تم استلام ${deliveredItems} سجاد، متبقي ${remainingItems}.`;
}

/** د - إنذار 30 يوم */
export function tplReminder30(invoiceNumber: number) {
  return `المتألق:تذكير ف#${invoiceNumber} جاهز من 30يوم،يرجى الاستلام والمغسلة غير مسؤولة عن الضياع`;
}

/** هـ - تأكيد التسليم */
export function tplDelivered(invoiceNumber: number) {
  return `المتألق الأولى: تم تسليم سجادكم بنجاح، رقم الفاتورة: ${invoiceNumber}. شكراً لثقتكم.`;
}

/** Build an `sms:` intent URL for the device messaging app. */
export function buildSmsHref(phone: string, body: string): string {
  const clean = (phone || "").replace(/[^\d+]/g, "");
  return `sms:${clean}?body=${encodeURIComponent(body)}`;
}

import { MessageCircle } from "lucide-react";

export const SUPPORT_PHONE_DISPLAY = "+218 91 449 2424";
export const SUPPORT_PHONE_WA = "218914492424";

/** زر واتساب عائم للتواصل مع الدعم الفني — يظهر في كل الشاشات */
export function WhatsAppSupportButton() {
  return (
    <a
      href={`https://wa.me/${SUPPORT_PHONE_WA}?text=${encodeURIComponent("السلام عليكم، أحتاج مساعدة من الدعم الفني")}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`الدعم الفني واتساب ${SUPPORT_PHONE_DISPLAY}`}
      className="no-print fixed bottom-24 left-4 z-50 flex items-center gap-2 rounded-full bg-[#25D366] p-3 text-white shadow-xl ring-2 ring-white/60 transition hover:scale-105 hover:bg-[#1eb857] active:scale-95 sm:bottom-4 sm:px-4"
    >
      <MessageCircle className="h-6 w-6" />
      <span className="hidden leading-tight sm:block">
        <span className="block text-[11px] font-semibold opacity-90">الدعم الفني</span>
        <span className="block text-sm font-bold tabular-nums" dir="ltr">{SUPPORT_PHONE_DISPLAY}</span>
      </span>
    </a>
  );
}

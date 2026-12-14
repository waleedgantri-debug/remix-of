export function WhatsAppIcon({ className }: { className?: string }) {
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={className}>
    <path d="M20.5 3.5A11.9 11.9 0 0 0 1.8 17.8L.2 23.7l6.1-1.6A11.9 11.9 0 0 0 20.5 3.5ZM12 21.6a9.7 9.7 0 0 1-4.9-1.3l-.4-.2-3.6.9 1-3.5-.3-.4A9.8 9.8 0 1 1 12 21.6Zm5.4-7.3c-.3-.1-1.8-.9-2.1-1-.3-.1-.5-.1-.7.2l-1 1.2c-.2.2-.4.2-.7.1a8 8 0 0 1-2.4-1.5 9 9 0 0 1-1.7-2.1c-.2-.3 0-.5.1-.6l.5-.6.3-.5c.1-.2 0-.4 0-.6L8.8 7c-.2-.5-.4-.5-.6-.5h-.5c-.2 0-.5.1-.7.3-.2.3-.9.9-.9 2.2s1 2.6 1.2 2.8c.1.2 2 3.1 4.9 4.3.7.3 1.2.5 1.6.6.7.2 1.3.2 1.8.1.6-.1 1.8-.7 2-1.4.3-.7.3-1.3.2-1.4-.1-.2-.3-.2-.6-.4Z" />
  </svg>;
}

export const SUPPORT_PHONE_DISPLAY = "0914492424";
export const SUPPORT_PHONE_WA = "218914492424";

/** زر واتساب عائم للتواصل مع الدعم الفني — يظهر في كل الشاشات */
export function WhatsAppSupportButton() {
  return (
    <a
      href={`https://wa.me/${SUPPORT_PHONE_WA}?text=${encodeURIComponent("السلام عليكم، أحتاج مساعدة من الدعم الفني")}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`الدعم الفني واتساب ${SUPPORT_PHONE_DISPLAY}`}
      className="no-print fixed bottom-1 left-4 z-50 flex items-center gap-2 rounded-full bg-whatsapp px-3 py-2 text-whatsapp-foreground shadow-elegant ring-1 ring-border transition hover:bg-whatsapp-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:bottom-4 sm:px-4"
    >
      <WhatsAppIcon className="h-7 w-7 shrink-0" />
      <span className="leading-tight">
        <span className="block text-[11px] font-semibold opacity-90">الدعم الفني</span>
        <span className="block text-sm font-bold tabular-nums" dir="ltr">{SUPPORT_PHONE_DISPLAY}</span>
      </span>
    </a>
  );
}

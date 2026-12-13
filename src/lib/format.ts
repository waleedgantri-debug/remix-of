import type { Lang } from "@/lib/i18n";

const locale = (lang?: Lang) => (lang === "fr" ? "fr-FR" : "ar-LY");

export const fmtLYD = (n: number, lang?: Lang) =>
  new Intl.NumberFormat(locale(lang), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0);

// alias kept for backwards compatibility
export const fmtJOD = fmtLYD;

export const CURRENCY_LABEL = "د.ل";
export const CURRENCY_LABEL_FR = "LYD";
export const currencyLabel = (lang?: Lang) => (lang === "fr" ? CURRENCY_LABEL_FR : CURRENCY_LABEL);

export const fmtNum = (n: number, lang?: Lang) =>
  new Intl.NumberFormat(locale(lang), { maximumFractionDigits: 2 }).format(n || 0);

export const fmtDate = (d: string | Date, lang?: Lang) =>
  new Intl.DateTimeFormat(locale(lang), {
    dateStyle: "short",
    timeStyle: "short",
  }).format(typeof d === "string" ? new Date(d) : d);

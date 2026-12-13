export type InvoiceDesign = {
  // نصوص
  tagline1: string;
  tagline2: string;
  invoice_word: string;
  ready_label: string;
  customer_label: string;
  phone_label: string;
  shelf_label: string;
  th_index: string;
  th_type: string;
  th_statement: string;
  th_price: string;
  th_meters: string;
  th_total: string;
  th_notes: string;
  total_meters_label: string;
  total_amount_label: string;
  paid_label: string;
  remaining_label: string;
  pieces_label: string;
  note_title: string;
  terms_title: string;
  // أحجام الخطوط (px)
  size_brand: number;
  size_tagline: number;
  size_contact: number;
  size_phones: number;
  size_invoice_number: number;
  size_meta: number;
  size_table: number;
  size_totals: number;
  size_note: number;
  size_terms: number;
  size_footer: number;
  header_contact_size: number;
  // إظهار/إخفاء المربعات
  show_logo: boolean;
  show_contact: boolean;
  show_stamp: boolean;
  show_ready_banner: boolean;
  show_customer: boolean;
  show_shelf: boolean;
  show_qr: boolean;
  show_totals: boolean;
  show_note: boolean;
  show_terms: boolean;
  show_footer: boolean;
};

export const DEFAULT_INVOICE_DESIGN: InvoiceDesign = {
  tagline1: "لغسيل السجاد والبطاطين والصالونات",
  tagline2: "وصالونات السيارات",
  invoice_word: "فاتورة",
  ready_label: "تاريخ الجاهزية للاستلام",
  customer_label: "اسم الزبون",
  phone_label: "رقم الهاتف",
  shelf_label: "موقع الرف",
  th_index: "ر.م",
  th_type: "نوع السجاد",
  th_statement: "البيان",
  th_price: "سعر المتر",
  th_meters: "إجمالي الأمتار",
  th_total: "السعر بالدينار",
  th_notes: "ملاحظات",
  total_meters_label: "إجمالي المتر",
  total_amount_label: "إجمالي المبلغ",
  paid_label: "المدفوع",
  remaining_label: "المتبقي",
  pieces_label: "إجمالي القطع",
  note_title: "ملاحظة :",
  terms_title: "شروط وأحكام الشركة:",
  size_brand: 24,
  size_tagline: 11,
  size_contact: 11,
  size_phones: 14,
  size_invoice_number: 24,
  size_meta: 14,
  size_table: 11,
  size_totals: 11,
  size_note: 11,
  size_terms: 8,
  size_footer: 9,
  header_contact_size: 11,
  show_logo: true,
  show_contact: true,
  show_stamp: true,
  show_ready_banner: true,
  show_customer: true,
  show_shelf: true,
  show_qr: true,
  show_totals: true,
  show_note: true,
  show_terms: true,
  show_footer: true,
};

export function mergeInvoiceDesign(raw: unknown): InvoiceDesign {
  const obj = (raw && typeof raw === "object" ? raw : {}) as Partial<InvoiceDesign>;
  return { ...DEFAULT_INVOICE_DESIGN, ...obj };
}

export const px = (n: number) => `${n}px`;

import type { InvoiceDesign } from "@/lib/invoiceDesign";
import { brandLogoUrl as muroojLogo } from "@/lib/brand";

type Props = {
  design: InvoiceDesign;
  businessName: string;
  address: string;
  phone: string;
  supportPhone?: string;
  note: string;
  terms: string;
  footer: string;
  qrCaption: string;
};

export function InvoiceDesignPreview({ design, businessName, address, phone, supportPhone, note, terms, footer, qrCaption }: Props) {
  const rows = [
    { t: "سجاد", s: "3×4", p: 3, m: 12, tot: 36, n: "كبيرة" },
    { t: "بطانية", s: "2 قطعة", p: 10, m: "—", tot: 20, n: "" },
  ];
  return (
    <div dir="rtl" className="bg-white p-3 text-[#1e3a8a]" style={{ width: "760px" }}>
      {/* Header */}
      <div className="flex items-center justify-between gap-3 border-b-2 border-[#1e3a8a] pb-1">
        <div className="flex items-center gap-3 text-right">
          {design.show_logo && <img src={muroojLogo} alt="شعار المتألق الأولى" width={64} height={64} className="h-16 w-16 shrink-0 object-contain" />}
          <div>
            <div className="font-extrabold text-[#1e3a8a]" style={{ fontSize: `${design.size_brand}px` }}>{businessName}</div>
            {design.tagline1 && <div className="font-semibold text-[#1e3a8a]" style={{ fontSize: `${design.size_tagline}px` }}>{design.tagline1}</div>}
            {design.tagline2 && <div className="font-semibold text-[#1e3a8a]" style={{ fontSize: `${design.size_tagline}px` }}>{design.tagline2}</div>}
          </div>
        </div>
        {design.show_contact && (
          <div className="text-left font-semibold leading-relaxed text-[#1e3a8a]">
            {address && <div className="whitespace-nowrap" style={{ fontSize: `${design.size_contact}px` }}>{address}</div>}
            {phone && (
              <div dir="rtl" className="whitespace-nowrap" style={{ fontSize: `${design.size_phones}px` }}>
                <span>المكتب / </span>
                <span dir="ltr">{phone}</span>
              </div>
            )}
            {supportPhone && (
              <div dir="rtl" className="whitespace-nowrap" style={{ fontSize: `${design.size_phones}px` }}>
                <span>التوصيل / </span>
                <span dir="ltr">{supportPhone}</span>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mt-1 flex items-center justify-between">
        <div className="flex items-baseline gap-2">
          <span className="font-extrabold text-[#1e3a8a]" style={{ fontSize: `${design.size_invoice_number}px` }}>{design.invoice_word}</span>
          <span className="text-sm font-bold text-[#1e3a8a]">Nº</span>
          <span className="rounded border-2 border-[#1e3a8a] px-2 py-0.5 font-black tabular-nums text-[#1e3a8a]" style={{ fontSize: `${design.size_invoice_number}px` }}>0000123</span>
        </div>
        <div className="font-semibold" style={{ fontSize: `${design.size_meta}px` }}>التاريخ: 01 / 01 / 2026</div>
      </div>

      {design.show_stamp && (
        <div className="mt-1 rounded-md border-2 border-amber-500 bg-amber-50 py-0.5 text-center font-black text-amber-700" style={{ fontSize: `${design.size_meta}px` }}>
          قيد المعالجة
        </div>
      )}

      {design.show_ready_banner && (
        <div className="mt-1 flex items-center justify-between rounded-md border-2 border-[#1e3a8a] px-3 py-0.5 font-bold text-[#1e3a8a]" style={{ fontSize: `${design.size_meta}px` }}>
          <span>{design.ready_label}</span>
          <span className="text-lg font-black tabular-nums">11/01/2026</span>
          <span className="text-xs">(10 يوم)</span>
        </div>
      )}

      {design.show_customer && (
        <div className="mt-1 grid grid-cols-2 gap-3" style={{ fontSize: `${design.size_meta}px` }}>
          <div className="border-b border-dotted border-[#1e3a8a]/60 pb-0"><span className="font-bold">{design.customer_label}: </span>محمد أحمد</div>
          <div className="border-b border-dotted border-[#1e3a8a]/60 pb-0"><span className="font-bold">{design.phone_label}: </span><span dir="ltr">0910000000</span></div>
        </div>
      )}

      {design.show_shelf && (
        <div className="mt-1 rounded-md border-2 border-orange-500 bg-orange-50 px-2 py-0.5 text-center text-[13px] font-black text-orange-800">
          📍 {design.shelf_label}: A-12
        </div>
      )}

      <table className="mt-1 w-full border-collapse" style={{ border: "1.5px solid #1e3a8a", fontSize: `${design.size_table}px` }}>
        <thead>
          <tr className="bg-[#eff3fb] text-[#1e3a8a]">
            {[design.th_index, design.th_type, design.th_statement, design.th_price, design.th_meters, design.th_total, design.th_notes].map((h, i) => (
              <th key={i} className="border border-[#1e3a8a] px-1 py-1">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="border border-[#1e3a8a] px-1 py-1 text-center">{i + 1}</td>
              <td className="border border-[#1e3a8a] px-1 py-1 text-center">{r.t}</td>
              <td className="border border-[#1e3a8a] px-1 py-1 text-center">{r.s}</td>
              <td className="border border-[#1e3a8a] px-1 py-1 text-center">{r.p}</td>
              <td className="border border-[#1e3a8a] px-1 py-1 text-center">{r.m}</td>
              <td className="border border-[#1e3a8a] px-1 py-1 text-center font-bold">{r.tot}</td>
              <td className="border border-[#1e3a8a] px-1 py-1 text-center">{r.n}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-1 grid grid-cols-[1fr_auto_auto] items-end gap-3">
        <div className="font-bold leading-relaxed text-[#1e3a8a]" style={{ fontSize: `${design.size_note}px` }}>
          {design.show_note && note.trim() && (
            <>
              <div className="font-bold">{design.note_title}</div>
              <div className="whitespace-pre-line">{note}</div>
            </>
          )}
        </div>
        {design.show_totals && (
          <div className="w-44 border-2 border-[#1e3a8a]" style={{ fontSize: `${design.size_totals}px` }}>
            <div className="flex border-b-2 border-[#1e3a8a]">
              <div className="flex-1 border-l-2 border-[#1e3a8a] bg-[#eff3fb] px-2 py-1 font-bold text-[#1e3a8a]">{design.total_meters_label}</div>
              <div className="w-20 px-2 py-1 text-center font-black">12</div>
            </div>
            <div className="flex border-b-2 border-[#1e3a8a]">
              <div className="flex-1 border-l-2 border-[#1e3a8a] bg-[#eff3fb] px-2 py-1 font-bold text-[#1e3a8a]">{design.total_amount_label}</div>
              <div className="w-20 px-2 py-1 text-center font-black text-[#1e3a8a]">56 دينار</div>
            </div>
            <div className="flex border-b-2 border-[#1e3a8a]">
              <div className="flex-1 border-l-2 border-[#1e3a8a] bg-[#dbeafe] px-2 py-1 font-bold text-[#1e40af]">{design.paid_label}</div>
              <div className="w-20 px-2 py-1 text-center font-bold text-[#1e40af]">20</div>
            </div>
            <div className="flex">
              <div className="flex-1 border-l-2 border-[#1e3a8a] bg-[#eff3fb] px-2 py-1 font-bold text-[#1e3a8a]">{design.remaining_label}</div>
              <div className="w-20 px-2 py-1 text-center font-bold text-[#1e3a8a]">36 دينار</div>
            </div>
          </div>
        )}
        <div className="flex flex-col items-center gap-1 text-[12px] font-bold text-[#1e3a8a]">
          {design.pieces_label}: <span className="tabular-nums">3</span> قطعة
          {design.show_qr && (
            <>
              <div className="h-16 w-16 bg-[#1e3a8a]/10 text-center text-[8px] leading-[64px]">QR</div>
              <div className="opacity-70" style={{ fontSize: `${design.size_footer}px` }}>{qrCaption}</div>
            </>
          )}
        </div>
      </div>

      {design.show_terms && terms.trim() && (
        <div className="mt-1 border-t border-gray-300 pt-1 text-center leading-tight text-gray-500" style={{ fontSize: `${design.size_terms}px` }}>
          <div className="font-semibold">{design.terms_title}</div>
          <div className="whitespace-pre-line">{terms}</div>
        </div>
      )}

      {design.show_footer && footer.trim() && (
        <div className="mt-1 whitespace-pre-line text-center opacity-80" style={{ fontSize: `${design.size_footer}px` }}>{footer}</div>
      )}
    </div>
  );
}

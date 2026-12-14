import XLSX from "xlsx-js-style";

export type InvoiceXlsxRow = {
  invoice_number: number;
  cashier_name?: string;
  created_at: string | null;
  customer_name: string;
  phone: string;
  total_meters: number;
  total_amount: number;
  deposit_amount: number;
  remaining: number;
  payment_status: string;
  payment_method: string;
  status: string;
  shelf_location: string;
  ready_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  notes: string;
  delivered: boolean;
};

function fmtDateCell(s: string | null): string {
  if (!s) return "";
  try {
    const d = new Date(s);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch { return s; }
}

export function buildInvoicesXlsxBlob(rows: InvoiceXlsxRow[]): Blob {
  const header = [
    "رقم الفاتورة", "التاريخ", "اسم العميل", "رقم الهاتف",
    "إجمالي الأمتار", "القيمة", "العربون", "المتبقي",
    "حالة الدفع", "طريقة الدفع", "حالة الفاتورة", "موقع الرف",
    "تاريخ الجاهزية", "تاريخ التسليم", "تاريخ الإلغاء", "ملاحظات", "الكاشير",
  ];
  const aoa: any[][] = [header, ...rows.map(r => [
    r.invoice_number,
    fmtDateCell(r.created_at),
    r.customer_name,
    r.phone,
    r.total_meters,
    r.total_amount,
    r.deposit_amount,
    r.remaining,
    r.payment_status,
    r.payment_method,
    r.status,
    r.shelf_location,
    fmtDateCell(r.ready_at),
    fmtDateCell(r.delivered_at),
    fmtDateCell(r.cancelled_at),
    r.notes,
    r.cashier_name || "",
  ])];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = [
    { wch: 12 }, { wch: 18 }, { wch: 22 }, { wch: 16 },
    { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 },
    { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 12 },
    { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 30 },
  ];
  (ws as any)["!sheetView"] = [{ rightToLeft: true }];

  const headerStyle = {
    font: { bold: true, color: { rgb: "FFFFFF" } },
    fill: { fgColor: { rgb: "1F4E78" } },
    alignment: { horizontal: "center", vertical: "center" },
  };
  for (let c = 0; c < header.length; c++) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    if (ws[addr]) (ws[addr] as any).s = headerStyle;
  }
  for (let i = 0; i < rows.length; i++) {
    const r = i + 1;
    const fill = rows[i].delivered
      ? { fgColor: { rgb: "C6EFCE" } }
      : { fgColor: { rgb: "FFFFFF" } };
    const style = { fill, alignment: { horizontal: "center" } };
    for (let c = 0; c < header.length; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      if (ws[addr]) (ws[addr] as any).s = style;
    }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "الفواتير");
  const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

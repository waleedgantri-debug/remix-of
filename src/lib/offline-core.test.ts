import { describe, expect, it } from "vitest";
import {
  filterOfflineInvoices,
  invoiceFromPayload,
  mergeNumberBlock,
  takeNumberFromPool,
  shouldResetOfflineData,
  type CachedInvoice,
  type InvoicePayload,
} from "@/lib/offline-core";

function makeInvoice(overrides: Partial<CachedInvoice> = {}): CachedInvoice {
  return {
    id: "invoice-1",
    invoice_number: 101,
    payment_method: "cash",
    payment_status: "paid",
    status: "processing",
    deposit_amount: 0,
    total_amount: 25,
    total_meters: 6,
    delivery_fee: 5,
    delivered_at: null,
    cancelled_at: null,
    created_at: "2026-12-06T04:00:00.000Z",
    is_legacy: false,
    notes: null,
    shelf_location: null,
    excel_row: null,
    customers: { name: "أحمد", phone: "0912345678" },
    carpets: [],
    ...overrides,
  };
}

function makePayload(): InvoicePayload {
  return {
    id: "8b7c8f64-2f37-4ee2-942d-c4b8fd8ed871",
    invoice_number: 501,
    created_at: "2026-12-06T04:00:00.000Z",
    customer: { name: "أحمد", phone: "0912345678" },
    invoice: {
      payment_method: "on_delivery",
      payment_status: "unpaid",
      total_amount: 25,
      total_meters: 6,
      deposit_amount: 0,
      delivery_fee: 5,
      notes: null,
    },
    carpets: [{
      id: "b0f82451-1b8b-4e3a-bf04-e5f927cf9bb7",
      product_id: "0fe5b1ef-8f4d-4a7a-9a4f-b2cf6d85e6f0",
      product_name: "سجاد",
      pricing_mode: "per_sqm",
      length: 3,
      width: 2,
      quantity: 1,
      price_per_meter: 3,
      total_meters: 6,
      total_price: 18,
      notes: null,
    }],
  };
}

describe("offline invoice numbers", () => {
  it("starts the cleared sequence at invoice 1", () => {
    expect(takeNumberFromPool(mergeNumberBlock([], 1, 50))).toEqual({ invoiceNumber: 1, remaining: Array.from({ length: 49 }, (_, i) => i + 2) });
  });

  it("invalidates old local invoices, drafts and numbers only after a new reset", () => {
    expect(shouldResetOfflineData(null, "2026-12-06T05:00:00Z")).toBe(true);
    expect(shouldResetOfflineData("2026-12-05T05:00:00Z", "2026-12-06T05:00:00Z")).toBe(true);
    expect(shouldResetOfflineData("2026-12-06T05:00:00Z", "2026-12-06T05:00:00Z")).toBe(false);
    expect(shouldResetOfflineData(null, null)).toBe(false);
  });
  it("consumes one stable number at a time without changing the remaining sequence", () => {
    expect(takeNumberFromPool([501, 502, 503])).toEqual({ invoiceNumber: 501, remaining: [502, 503] });
    expect(takeNumberFromPool([])).toBeNull();
  });

  it("merges a reserved block without duplicate numbers", () => {
    expect(mergeNumberBlock([503, 504], 501, 504)).toEqual([501, 502, 503, 504]);
  });

  it("keeps the printed number and item details on the local invoice", () => {
    const invoice = invoiceFromPayload(makePayload(), "pending");
    expect(invoice.invoice_number).toBe(501);
    expect(invoice.carpets[0]?.carpet_type_name).toBe("سجاد");
    expect(invoice.carpets[0]?.pricing_mode).toBe("per_sqm");
    expect(invoice.total_amount).toBe(25);
    expect(invoice.syncStatus).toBe("pending");
  });
});

describe("offline invoice search", () => {
  const rows = [
    makeInvoice(),
    makeInvoice({ id: "invoice-2", invoice_number: 102, customers: { name: "سالم", phone: "0927654321" }, status: "ready" }),
  ];

  it("finds an exact invoice number", () => {
    expect(filterOfflineInvoices(rows, { term: "102" }).map((row) => row.id)).toEqual(["invoice-2"]);
  });

  it("finds a customer by phone or Arabic name", () => {
    expect(filterOfflineInvoices(rows, { term: "0927654321" }).map((row) => row.id)).toEqual(["invoice-2"]);
    expect(filterOfflineInvoices(rows, { term: "سال" }).map((row) => row.id)).toEqual(["invoice-2"]);
  });

  it("applies the selected status", () => {
    expect(filterOfflineInvoices(rows, { status: "ready" }).map((row) => row.id)).toEqual(["invoice-2"]);
  });
});

export type PricingMode = "per_sqm" | "per_unit" | "per_meter";
export type InvoiceSyncStatus = "pending" | "syncing" | "error" | "synced";

export type CachedProduct = {
  id: string;
  name: string;
  pricing_mode: PricingMode;
  unit_price: number;
  is_default: boolean;
  active: boolean;
  sort_order?: number;
};

export type CachedCarpet = {
  id: string;
  product_id: string | null;
  carpet_type_name: string;
  pricing_mode: PricingMode;
  length: number;
  width: number;
  quantity: number;
  price_per_meter: number;
  total_meters: number;
  total_price: number;
  status: string;
  size_category: "large" | "small" | null;
  ready_quantity?: number | null;
  notes?: string | null;
};

export type CachedInvoice = {
  cashier_user_id?: string | null;
  cashier_name?: string | null;
  id: string;
  invoice_number: number;
  customer_id?: string | null;
  payment_method: "cash" | "on_delivery";
  payment_status: "paid" | "partial" | "unpaid";
  status: "processing" | "ready" | "delivered" | "cancelled";
  deposit_amount: number;
  total_amount: number;
  total_meters: number;
  delivery_fee?: number | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  ready_at?: string | null;
  created_at: string;
  is_legacy: boolean;
  notes: string | null;
  shelf_location: string | null;
  excel_row?: number | null;
  customers: { name: string; phone: string | null };
  carpets: CachedCarpet[];
  syncStatus?: InvoiceSyncStatus;
  syncError?: string | null;
};

export type InvoicePayload = {
  id: string;
  invoice_number: number;
  created_at: string;
  customer: { id?: string | null; name: string; phone: string | null };
  invoice: {
    payment_method: "cash" | "on_delivery";
    payment_status: "paid" | "partial" | "unpaid";
    total_amount: number;
    total_meters: number;
    deposit_amount: number;
    delivery_fee: number;
    notes: string | null;
  };
  carpets: Array<{
    id: string;
    product_id: string;
    product_name: string;
    pricing_mode: PricingMode;
    length: number;
    width: number;
    quantity: number;
    price_per_meter: number;
    total_meters: number;
    total_price: number;
    notes: string | null;
  }>;
};

export type NewInvoicePayload = Omit<InvoicePayload, "invoice_number">;

export type QueuedInvoice = {
  id: string;
  createdAt: string;
  payload: InvoicePayload;
  status: Exclude<InvoiceSyncStatus, "synced">;
  attempts: number;
  lastError: string | null;
};

export type OfflineInvoiceFilters = {
  term?: string;
  numFrom?: string;
  numTo?: string;
  rowFrom?: string;
  rowTo?: string;
  status?: "all" | "processing" | "ready" | "delivered";
  legacy?: "all" | "legacy" | "new";
};

export function takeNumberFromPool(pool: number[]): { invoiceNumber: number; remaining: number[] } | null {
  const invoiceNumber = pool[0];
  return typeof invoiceNumber === "number" && Number.isSafeInteger(invoiceNumber) && invoiceNumber > 0
    ? { invoiceNumber, remaining: pool.slice(1) }
    : null;
}

export function shouldResetOfflineData(localResetAt: string | null, serverResetAt: string | null): boolean {
  return serverResetAt !== null && localResetAt !== serverResetAt;
}

export function mergeNumberBlock(pool: number[], start: number, end: number): number[] {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start) return pool;
  const merged = new Set(pool);
  for (let value = start; value <= end; value += 1) merged.add(value);
  return [...merged].sort((a, b) => a - b);
}

export function invoiceFromPayload(payload: InvoicePayload, syncStatus: InvoiceSyncStatus): CachedInvoice {
  return {
    id: payload.id,
    invoice_number: payload.invoice_number,
    payment_method: payload.invoice.payment_method,
    payment_status: payload.invoice.payment_status,
    status: "processing",
    deposit_amount: payload.invoice.deposit_amount,
    total_amount: payload.invoice.total_amount,
    total_meters: payload.invoice.total_meters,
    delivery_fee: payload.invoice.delivery_fee,
    delivered_at: null,
    cancelled_at: null,
    ready_at: null,
    created_at: payload.created_at,
    is_legacy: false,
    notes: payload.invoice.notes,
    shelf_location: null,
    excel_row: null,
    customers: { name: payload.customer.name, phone: payload.customer.phone },
    carpets: payload.carpets.map((carpet) => ({
      id: carpet.id,
      product_id: carpet.product_id,
      carpet_type_name: carpet.product_name,
      pricing_mode: carpet.pricing_mode,
      length: carpet.length,
      width: carpet.width,
      quantity: carpet.quantity,
      price_per_meter: carpet.price_per_meter,
      total_meters: carpet.total_meters,
      total_price: carpet.total_price,
      status: "received",
      size_category: null,
      notes: carpet.notes,
    })),
    syncStatus,
    syncError: null,
  };
}

export function filterOfflineInvoices<T extends CachedInvoice>(rows: T[], filters: OfflineInvoiceFilters): T[] {
  const term = filters.term?.trim() ?? "";
  const numericTerm = /^\d+$/.test(term);
  const normalizedTerm = term.toLocaleLowerCase("ar");
  const status = filters.status ?? "all";
  const legacy = filters.legacy ?? "all";

  return rows
    .filter((row) => {
      if (status !== "all" && row.status !== status) return false;
      if (legacy === "legacy" && !row.is_legacy) return false;
      if (legacy === "new" && row.is_legacy) return false;
      if (filters.numFrom && row.invoice_number < Number(filters.numFrom)) return false;
      if (filters.numTo && row.invoice_number > Number(filters.numTo)) return false;
      if (filters.rowFrom && (row.excel_row == null || row.excel_row < Number(filters.rowFrom))) return false;
      if (filters.rowTo && (row.excel_row == null || row.excel_row > Number(filters.rowTo))) return false;
      if (!term) return true;
      if (numericTerm && term.length <= 5) return row.invoice_number === Number(term);
      if (numericTerm) return Boolean(row.customers.phone?.includes(term));
      return row.customers.name.toLocaleLowerCase("ar").includes(normalizedTerm);
    })
    .sort((a, b) => {
      if (term && !numericTerm) {
        const aRow = a.excel_row ?? Number.MAX_SAFE_INTEGER;
        const bRow = b.excel_row ?? Number.MAX_SAFE_INTEGER;
        if (aRow !== bRow) return aRow - bRow;
        return a.created_at.localeCompare(b.created_at);
      }
      if (a.is_legacy !== b.is_legacy) return Number(a.is_legacy) - Number(b.is_legacy);
      return b.created_at.localeCompare(a.created_at);
    });
}

export function isNetworkFailure(error: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) return true;
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /failed to fetch|network|networkerror|load failed|timeout|timed out|fetch error/i.test(message);
}

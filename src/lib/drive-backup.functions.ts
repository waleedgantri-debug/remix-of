import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
// NOTE: xlsx-js-style is intentionally NOT imported here. Building Excel on the
// Cloudflare Worker exceeds the memory limit; xlsx is built on the client side
// (see src/lib/invoices-xlsx.client.ts). Server only returns JSON rows.


const GATEWAY = "https://connector-gateway.lovable.dev/google_drive";
const FOLDER_NAME = "المتألق - نسخ احتياطية";
const KEEP_LAST = 28; // 14 daily cycles × 2 files (JSON + XLSX)


const BACKUP_TABLES = [
  "business_settings", "products", "carpet_types", "customers", "invoices",
  "carpets", "cash_transactions", "expenses", "employees", "salary_advances",
  "ratings", "legacy_imports", "message_log", "backup_logs", "backup_settings",
] as const;

async function assertAdmin(userId: string) {
  const { data } = await supabaseAdmin
    .from("user_roles").select("role")
    .eq("user_id", userId).eq("role", "admin").maybeSingle();
  if (!data) throw new Error("Forbidden: admin only");
}

function driveHeaders() {
  const LOVABLE_API_KEY = process.env.LOVABLE_API_KEY;
  const GOOGLE_DRIVE_API_KEY = process.env.GOOGLE_DRIVE_API_KEY;
  if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY غير مهيأ");
  if (!GOOGLE_DRIVE_API_KEY) throw new Error("الاتصال بـ Google Drive غير مهيأ");
  return {
    "Authorization": `Bearer ${LOVABLE_API_KEY}`,
    "X-Connection-Api-Key": GOOGLE_DRIVE_API_KEY,
  };
}

async function ensureFolder(): Promise<string> {
  const headers = driveHeaders();
  const q = encodeURIComponent(
    `name='${FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await fetch(
    `${GATEWAY}/drive/v3/files?q=${q}&fields=files(id,name)`,
    { headers },
  );
  if (!searchRes.ok) {
    throw new Error(`Drive search failed [${searchRes.status}]: ${await searchRes.text()}`);
  }
  const searchData = await searchRes.json() as { files?: Array<{ id: string }> };
  if (searchData.files && searchData.files.length > 0) return searchData.files[0].id;

  const createRes = await fetch(`${GATEWAY}/drive/v3/files`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      name: FOLDER_NAME,
      mimeType: "application/vnd.google-apps.folder",
    }),
  });
  if (!createRes.ok) {
    throw new Error(`Drive folder create failed [${createRes.status}]: ${await createRes.text()}`);
  }
  const created = await createRes.json() as { id: string };
  return created.id;
}

async function pruneOld(folderId: string) {
  const headers = driveHeaders();
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  const listRes = await fetch(
    `${GATEWAY}/drive/v3/files?q=${q}&fields=files(id,name,createdTime)&orderBy=createdTime desc&pageSize=100`,
    { headers },
  );
  if (!listRes.ok) return;
  const data = await listRes.json() as { files?: Array<{ id: string; name: string; createdTime: string }> };
  const files = data.files ?? [];
  const toDelete = files.slice(KEEP_LAST);
  for (const f of toDelete) {
    await fetch(`${GATEWAY}/drive/v3/files/${f.id}`, { method: "DELETE", headers }).catch(() => {});
  }
  return toDelete.length;
}

async function buildBackupJson(): Promise<{ body: string; counts: Record<string, number> }> {
  const dump: Record<string, any[]> = {};
  const counts: Record<string, number> = {};
  const PAGE = 1000;
  for (const t of BACKUP_TABLES) {
    const all: any[] = [];
    let from = 0;
    for (;;) {
      const { data: rows, error } = await (supabaseAdmin as any)
        .from(t).select("*").order("id", { ascending: true } as any).range(from, from + PAGE - 1);
      if (error) throw new Error(`${t}: ${error.message}`);
      const batch = rows ?? [];
      all.push(...batch);
      if (batch.length < PAGE) break;
      from += PAGE;
    }
    dump[t] = all;
    counts[t] = all.length;
  }
  const body = JSON.stringify({
    generated_at: new Date().toISOString(),
    project: "murooj-carpet-care",
    kind: "drive-auto",
    tables: dump,
  });
  return { body, counts };
}

async function uploadToDrive(folderId: string, filename: string, jsonBody: string) {
  const headers = driveHeaders();
  const boundary = "lovable_boundary_" + Math.random().toString(36).slice(2);
  const metadata = { name: filename, parents: [folderId], mimeType: "application/json" };
  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json\r\n\r\n` +
    `${jsonBody}\r\n` +
    `--${boundary}--`;

  const res = await fetch(
    `${GATEWAY}/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,webViewLink`,
    {
      method: "POST",
      headers: { ...headers, "Content-Type": `multipart/related; boundary=${boundary}` },
      body: multipartBody,
    },
  );
  if (!res.ok) {
    throw new Error(`Drive upload failed [${res.status}]: ${await res.text()}`);
  }
  return res.json() as Promise<{ id: string; name: string; size?: string; webViewLink?: string }>;
}

async function uploadBinaryToDrive(folderId: string, filename: string, mime: string, bytes: Uint8Array) {
  const headers = driveHeaders();
  const boundary = "lovable_boundary_" + Math.random().toString(36).slice(2);
  const metadata = { name: filename, parents: [folderId], mimeType: mime };
  const enc = new TextEncoder();
  const head = enc.encode(
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${mime}\r\n\r\n`
  );
  const tail = enc.encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);

  const res = await fetch(
    `${GATEWAY}/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,webViewLink`,
    {
      method: "POST",
      headers: { ...headers, "Content-Type": `multipart/related; boundary=${boundary}` },
      body,
    },
  );
  if (!res.ok) {
    throw new Error(`Drive xlsx upload failed [${res.status}]: ${await res.text()}`);
  }
  return res.json() as Promise<{ id: string; name: string; size?: string; webViewLink?: string }>;
}

type InvoiceRow = {
  invoice_number: number;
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

function trPayMethod(m: string): string {
  switch (m) {
    case "cash": return "نقدي";
    case "on_delivery": return "عند التسليم";
    case "card": return "بطاقة";
    case "transfer": return "تحويل";
    default: return m ?? "";
  }
}

function trStatus(s: string): string {
  switch (s) {
    case "processing": return "قيد المعالجة";
    case "ready": return "جاهزة";
    case "delivered": return "مستلمة";
    case "cancelled": return "ملغاة";
    default: return s ?? "";
  }
}

async function fetchAllPaged(table: string, columns: string, pageSize = 1000): Promise<any[]> {
  const all: any[] = [];
  let from = 0;
  for (;;) {
    let batch: any[] | null = null;
    let lastErr: any = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const { data, error } = await (supabaseAdmin as any)
          .from(table).select(columns)
          .order("id", { ascending: true } as any)
          .range(from, from + pageSize - 1);
        if (error) throw new Error(error.message);
        batch = data ?? [];
        lastErr = null;
        break;
      } catch (e: any) {
        lastErr = e;
        await new Promise(r => setTimeout(r, 400 * (attempt + 1)));
      }
    }
    if (lastErr || batch === null) throw new Error(`${table}: ${lastErr?.message ?? lastErr}`);
    all.push(...batch);
    if (batch.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

async function fetchAllCustomersMap(): Promise<Map<string, { name: string; phone: string }>> {
  const out = new Map<string, { name: string; phone: string }>();
  const rows = await fetchAllPaged("customers", "id,name,phone");
  for (const c of rows) out.set(c.id, { name: c.name ?? "", phone: c.phone ?? "" });
  return out;
}

async function fetchInvoicesForXlsx(): Promise<InvoiceRow[]> {
  const invoices = await fetchAllPaged(
    "invoices",
    "invoice_number,created_at,total_amount,total_meters,deposit_amount,payment_status,payment_method,status,shelf_location,ready_at,delivered_at,cancelled_at,notes,customer_id",
  );
  const cust = await fetchAllCustomersMap();
  // Match in-app ordering: most recent first (created_at DESC)
  invoices.sort((a: any, b: any) => {
    const ta = a.created_at ? new Date(a.created_at).getTime() : 0;
    const tb = b.created_at ? new Date(b.created_at).getTime() : 0;
    if (tb !== ta) return tb - ta;
    return Number(b.invoice_number ?? 0) - Number(a.invoice_number ?? 0);
  });
  return (invoices ?? []).map((i: any) => {
    const c = cust.get(i.customer_id) ?? { name: "", phone: "" };
    const total = Number(i.total_amount ?? 0);
    const dep = Number(i.deposit_amount ?? 0);
    return {
      invoice_number: i.invoice_number,
      created_at: i.created_at,
      customer_name: c.name,
      phone: c.phone,
      total_meters: Number(i.total_meters ?? 0),
      total_amount: total,
      deposit_amount: dep,
      remaining: Math.max(0, total - dep),
      payment_status: i.payment_status === "paid" ? "مدفوعة" : "غير مدفوعة",
      payment_method: trPayMethod(i.payment_method),
      status: trStatus(i.status),
      shelf_location: i.shelf_location ?? "",
      ready_at: i.ready_at,
      delivered_at: i.delivered_at,
      cancelled_at: i.cancelled_at,
      notes: i.notes ?? "",
      delivered: !!i.delivered_at,
    };
  });
}

// Excel building moved to the client to avoid Cloudflare Worker OOM.
// See src/lib/invoices-xlsx.client.ts.

export async function runDriveBackup(createdBy: string | null) {
  const folderId = await ensureFolder();
  const { body, counts } = await buildBackupJson();
  const bytes = new TextEncoder().encode(body).byteLength;
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `murooj-backup-${ts}.json`;
  const uploaded = await uploadToDrive(folderId, filename, body);

  // Also upload invoices as JSON (xlsx is built client-side on demand).
  let invoicesJsonInfo: { id: string; name: string; webViewLink?: string } | null = null;
  try {
    const rows = await fetchInvoicesForXlsx();
    const invJson = JSON.stringify({ generated_at: new Date().toISOString(), invoices: rows });
    invoicesJsonInfo = await uploadToDrive(folderId, `murooj-invoices-${ts}.json`, invJson);
  } catch (e) {
    console.error("invoices json upload failed", e);
  }

  const deleted = await pruneOld(folderId);

  await (supabaseAdmin as any).from("backup_logs").insert({
    kind: "drive",
    storage_path: `gdrive:${uploaded.id}`,
    file_size_bytes: bytes,
    record_counts: counts,
    created_by: createdBy,
    status: "success",
    note: `Google Drive · ${uploaded.name}${invoicesJsonInfo ? ` + ${invoicesJsonInfo.name}` : ""}${deleted ? ` · حذف ${deleted} قديمة` : ""}`,
  });

  return {
    fileId: uploaded.id,
    name: uploaded.name,
    bytes,
    webViewLink: uploaded.webViewLink ?? null,
    xlsxFileId: invoicesJsonInfo?.id ?? null,
    xlsxWebViewLink: invoicesJsonInfo?.webViewLink ?? null,
    deletedOld: deleted ?? 0,
  };
}

// Lightweight server fn — returns invoice rows as JSON. Client builds the xlsx.
export const getInvoicesForXlsx = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId);
    const rows = await fetchInvoicesForXlsx();
    return { rows, count: rows.length };
  });




export const backupNowToDrive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId);
    try {
      return await runDriveBackup(context.userId);
    } catch (e: any) {
      await (supabaseAdmin as any).from("backup_logs").insert({
        kind: "drive",
        file_size_bytes: 0,
        record_counts: {},
        created_by: context.userId,
        status: "failed",
        note: `Google Drive · ${e?.message ?? "خطأ"}`,
      });
      throw e;
    }
  });

export const listDriveBackups = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId);
    const headers = driveHeaders();
    try {
      const folderId = await ensureFolder();
      const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
      const res = await fetch(
        `${GATEWAY}/drive/v3/files?q=${q}&fields=files(id,name,size,createdTime,webViewLink)&orderBy=createdTime desc&pageSize=50`,
        { headers },
      );
      if (!res.ok) throw new Error(`Drive list failed [${res.status}]`);
      const data = await res.json() as {
        files?: Array<{ id: string; name: string; size?: string; createdTime: string; webViewLink?: string }>;
      };
      return {
        folderId,
        files: data.files ?? [],
      };
    } catch (e: any) {
      return { folderId: null, files: [], error: e?.message ?? "خطأ" };
    }
  });

import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Plus, Trash2, Loader2, Star, GripVertical } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { fmtJOD } from "@/lib/format";
import {
  DndContext,
  closestCenter,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

export const Route = createFileRoute("/products")({
  component: ProductsPage,
  head: () => ({ meta: [{"title": "أنواع الغسيل — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "أنواع الغسيل في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "أنواع الغسيل — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "أنواع الغسيل في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
});

type Product = {
  id: string;
  name: string;
  pricing_mode: "per_sqm" | "per_unit" | "per_meter";
  unit_price: number;
  is_default: boolean;
  active: boolean;
  sort_order: number;
};

function ProductsPage() {
  const { t, lang } = useI18n();
  const { role, loading } = useAuth();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Product[]>([]);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", pricing_mode: "per_sqm" as "per_sqm" | "per_unit" | "per_meter", unit_price: "" });

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
  );

  useEffect(() => { if (!loading && role !== "admin") navigate({ to: "/" }); }, [role, loading, navigate]);

  const load = async () => {
    const { data } = await supabase.from("products" as any).select("*").order("sort_order").order("name");
    setRows(((data as unknown) as Product[]) ?? []);
  };
  useEffect(() => { load(); }, []);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const nextOrder = (rows.reduce((m, r) => Math.max(m, r.sort_order || 0), 0) || 0) + 1;
    const { error } = await supabase.from("products" as any).insert({
      name: form.name.trim(),
      pricing_mode: form.pricing_mode,
      unit_price: parseFloat(form.unit_price) || 0,
      sort_order: nextOrder,
    } as any);
    setBusy(false);
    if (error) return toast.error(error.message);
    setForm({ name: "", pricing_mode: "per_sqm", unit_price: "" });
    await load();
  };

  const setDefault = async (id: string) => {
    await supabase.from("products" as any).update({ is_default: false } as any).neq("id", id);
    await supabase.from("products" as any).update({ is_default: true } as any).eq("id", id);
    await load();
  };

  const remove = async (id: string) => {
    if (!confirm("?")) return;
    await supabase.from("products" as any).delete().eq("id", id);
    await load();
  };

  const toggleActive = async (p: Product) => {
    await supabase.from("products" as any).update({ active: !p.active } as any).eq("id", p.id);
    await load();
  };

  const updatePrice = async (id: string, price: number) => {
    await supabase.from("products" as any).update({ unit_price: price } as any).eq("id", id);
  };

  const onDragEnd = async (e: DragEndEvent) => {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIdx = rows.findIndex((r) => r.id === active.id);
    const newIdx = rows.findIndex((r) => r.id === over.id);
    if (oldIdx < 0 || newIdx < 0) return;
    const reordered = arrayMove(rows, oldIdx, newIdx).map((r, i) => ({ ...r, sort_order: i + 1 }));
    setRows(reordered);
    const updates = reordered.map((r) =>
      supabase.from("products" as any).update({ sort_order: r.sort_order } as any).eq("id", r.id),
    );
    const results = await Promise.all(updates);
    const err = results.find((r) => r.error);
    if (err?.error) toast.error(err.error.message);
  };

  if (role !== "admin") return null;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-2xl font-bold">{t("nav_products")}</h1>

      <form onSubmit={add} className="grid gap-3 rounded-xl border bg-card p-5 shadow-sm sm:grid-cols-4">
        <input required placeholder={t("name")} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="rounded-md border bg-background px-3 py-2" />
        <select value={form.pricing_mode} onChange={(e) => setForm({ ...form, pricing_mode: e.target.value as any })} className="rounded-md border bg-background px-3 py-2">
          <option value="per_sqm">{t("per_sqm")}</option>
          <option value="per_unit">{t("per_unit")}</option>
          <option value="per_meter">{t("per_meter")}</option>
        </select>
        <input required type="number" step="0.01" min="0" placeholder={t("unit_price")} value={form.unit_price} onChange={(e) => setForm({ ...form, unit_price: e.target.value })} className="rounded-md border bg-background px-3 py-2" />
        <button disabled={busy} className="flex items-center justify-center gap-2 rounded-md bg-primary py-2 font-semibold text-primary-foreground disabled:opacity-60">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} {t("add")}
        </button>
      </form>

      <div className="rounded-xl border bg-card p-5 shadow-sm">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={rows.map((r) => r.id)} strategy={verticalListSortingStrategy}>
            <div className="flex flex-col">
              <div className="grid grid-cols-[28px_1fr_auto_auto_auto_auto] gap-2 border-b py-2 text-xs text-muted-foreground">
                <div></div>
                <div>{t("name")}</div>
                <div>{t("pricing_mode")}</div>
                <div>{t("unit_price")}</div>
                <div>{t("active")}</div>
                <div></div>
              </div>
              {rows.map((p) => (
                <SortableRow
                  key={p.id}
                  p={p}
                  lang={lang}
                  t={t}
                  onSetDefault={setDefault}
                  onRemove={remove}
                  onToggleActive={toggleActive}
                  onUpdatePrice={updatePrice}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      </div>
    </div>
  );
}

function SortableRow({
  p, lang, t, onSetDefault, onRemove, onToggleActive, onUpdatePrice,
}: {
  p: Product;
  lang: any;
  t: any;
  onSetDefault: (id: string) => void;
  onRemove: (id: string) => void;
  onToggleActive: (p: Product) => void;
  onUpdatePrice: (id: string, price: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: p.id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      className="grid grid-cols-[28px_1fr_auto_auto_auto_auto] items-center gap-2 border-b py-2 text-sm last:border-0"
    >
      <button
        {...attributes}
        {...listeners}
        className="cursor-grab touch-none rounded p-1 text-muted-foreground hover:bg-accent active:cursor-grabbing"
        aria-label="drag"
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <div className="font-medium">
        {p.is_default && <Star className="me-1 inline h-4 w-4 text-amber-500" />}
        {p.name}
      </div>
      <div className="text-xs text-muted-foreground">{p.pricing_mode === "per_sqm" ? t("per_sqm") : p.pricing_mode === "per_meter" ? t("per_meter") : t("per_unit")}</div>
      <div className="tabular-nums">
        <input
          type="number" step="0.01"
          defaultValue={p.unit_price}
          onBlur={(e) => onUpdatePrice(p.id, parseFloat(e.target.value) || 0)}
          className="w-20 rounded-md border bg-background px-2 py-1"
        />
        <div className="text-[10px] text-muted-foreground">{fmtJOD(p.unit_price, lang)} د.ل</div>
      </div>
      <div>
        <button onClick={() => onToggleActive(p)} className={`rounded-md px-2 py-1 text-xs ${p.active ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}>
          {p.active ? t("active") : "—"}
        </button>
      </div>
      <div className="flex items-center justify-end">
        {!p.is_default && (
          <button onClick={() => onSetDefault(p.id)} title={t("is_default")} className="me-1 rounded-md p-1.5 hover:bg-accent">
            <Star className="h-4 w-4" />
          </button>
        )}
        <button onClick={() => onRemove(p.id)} className="rounded-md p-1.5 text-destructive hover:bg-destructive/10">
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

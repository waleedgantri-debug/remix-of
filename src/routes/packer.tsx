import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { LogOut, Loader2 } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { packerMarkPiece, type PackerCategory } from "@/lib/packer.functions";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/packer")({
  component: PackerPage,
  head: () => ({ meta: [{"title": "تجهيز السجاد — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "تجهيز السجاد في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "تجهيز السجاد — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "تجهيز السجاد في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
});

type Step = "input" | "category" | "submitting";

function playBeep(success = true) {
  try {
    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = success ? 880 : 220;
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.26);
    setTimeout(() => ctx.close().catch(() => {}), 400);
  } catch {}
}

function vibrate(ms: number | number[]) {
  try {
    if ("vibrate" in navigator) (navigator as any).vibrate(ms);
  } catch {}
}

function PackerPage() {
  const { fullName, signOut, role, loading } = useAuth();
  const navigate = useNavigate();
  const markPiece = useServerFn(packerMarkPiece);

  const [step, setStep] = useState<Step>("input");
  const [num, setNum] = useState("");
  const [flash, setFlash] = useState<"ok" | "err" | null>(null);
  const [busy, setBusy] = useState(false);
  const resetTimer = useRef<number | null>(null);

  // Redirect non-packers away
  useEffect(() => {
    if (!loading && role && role !== "packer" && role !== "admin") {
      navigate({ to: "/" });
    }
  }, [loading, role, navigate]);

  const reset = () => {
    setNum("");
    setStep("input");
    setFlash(null);
  };

  const submitNumber = () => {
    const n = Number(num);
    if (!n || n < 1) {
      toast.error("Numéro invalide");
      vibrate(120);
      return;
    }
    setStep("category");
  };

  const pickCategory = async (category: PackerCategory) => {
    if (busy) return;
    setBusy(true);
    setStep("submitting");
    try {
      const res = await markPiece({ data: { invoiceNumber: Number(num), category } });
      setFlash("ok");
      playBeep(true);
      vibrate(60);
      const label = category === "large" ? "Grand" : "Petit";
      const remaining = res.remainingInCategory;
      const allDoneMsg = res.allReady ? " ✓ Facture entièrement prête" : "";
      toast.success(
        `#${res.invoiceNumber} — ${label} prêt (${res.readyCount}/${res.totalCount})${allDoneMsg}` +
          (remaining > 0 ? ` — reste ${remaining}` : ""),
      );
      if (resetTimer.current) window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(reset, 650);
    } catch (e: any) {
      setFlash("err");
      playBeep(false);
      vibrate([80, 60, 80]);
      toast.error(e?.message || "Erreur");
      if (resetTimer.current) window.clearTimeout(resetTimer.current);
      resetTimer.current = window.setTimeout(() => {
        setStep("category");
        setFlash(null);
      }, 900);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => () => {
    if (resetTimer.current) window.clearTimeout(resetTimer.current);
  }, []);

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col bg-background transition-colors duration-150 ${
        flash === "ok" ? "!bg-green-500" : flash === "err" ? "!bg-red-500" : ""
      }`}
      dir="ltr"
    >
      {/* Top bar */}
      <div className="flex items-center justify-between border-b bg-card/80 px-4 py-3">
        <div className="text-base font-bold">Écran de Préparation</div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span>{fullName || ""}</span>
          <button
            onClick={async () => {
              await signOut();
              navigate({ to: "/login" });
            }}
            className="flex items-center gap-1 rounded-full bg-muted px-3 py-1.5 text-xs hover:bg-muted/70"
          >
            <LogOut className="h-3.5 w-3.5" /> Déconnexion
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col p-4">
        {step === "input" && (
          <>
            <div className="mb-3 text-center text-sm font-medium text-muted-foreground">
              Entrez le numéro de facture
            </div>
            <input
              type="number"
              inputMode="numeric"
              autoFocus
              value={num}
              onChange={(e) => setNum(e.target.value.replace(/[^0-9]/g, "").slice(0, 7))}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitNumber();
              }}
              placeholder="----"
              dir="ltr"
              className="mb-4 w-full rounded-2xl border-4 border-primary/30 bg-card px-4 py-6 text-center text-6xl font-black tabular-nums tracking-widest outline-none focus:border-primary"
            />
            <button
              type="button"
              disabled={num.length === 0}
              onClick={submitNumber}
              className="mt-auto rounded-3xl bg-primary py-6 text-3xl font-black text-primary-foreground shadow-lg active:scale-95 disabled:opacity-40"
            >
              Suivant →
            </button>
          </>
        )}

        {(step === "category" || step === "submitting") && (
          <>
            <div className="mb-2 flex items-center justify-between">
              <button
                onClick={reset}
                className="rounded-full bg-muted px-4 py-2 text-sm font-bold"
                disabled={busy}
              >
                Retour
              </button>
              <div className="rounded-xl bg-primary/10 px-4 py-2 text-2xl font-black tabular-nums text-primary" dir="ltr">
                #{num}
              </div>
            </div>
            <div className="mb-3 text-center text-sm text-muted-foreground">
              Choisissez le type de pièce préparée
            </div>
            <div className="grid flex-1 grid-cols-1 gap-3">
              <button
                disabled={busy}
                onClick={() => pickCategory("large")}
                className="rounded-3xl border-8 border-blue-500 bg-blue-50 text-5xl font-black text-blue-800 shadow-xl active:scale-95 disabled:opacity-60"
              >
                Grand
              </button>
              <button
                disabled={busy}
                onClick={() => pickCategory("small")}
                className="rounded-3xl border-8 border-amber-500 bg-amber-50 text-5xl font-black text-amber-800 shadow-xl active:scale-95 disabled:opacity-60"
              >
                Petit
              </button>
            </div>
            {busy && (
              <div className="mt-3 flex items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
                Mise à jour…
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

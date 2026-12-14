import { useEffect, useState } from "react";
import { Maximize2, Minimize2, Download, X, Smartphone, Monitor, Share } from "lucide-react";

export function FullscreenButton() {
  const [isFs, setIsFs] = useState(false);
  useEffect(() => {
    const on = () => setIsFs(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const toggle = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {}
  };
  return (
    <button
      onClick={toggle}
      title={isFs ? "خروج من ملء الشاشة" : "ملء الشاشة"}
      aria-label={isFs ? "خروج من ملء الشاشة" : "ملء الشاشة"}
      className="grid h-10 w-10 place-items-center rounded-full bg-white/10 p-0 text-white ring-1 ring-white/20 transition hover:bg-white/20"
    >
      {isFs ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
    </button>
  );
}

type Platform = "ios" | "android" | "windows" | "mac" | "other";
function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "other";
  const ua = navigator.userAgent || "";
  if (/iPad|iPhone|iPod/.test(ua)) return "ios";
  if (/Android/.test(ua)) return "android";
  if (/Windows/.test(ua)) return "windows";
  if (/Mac/.test(ua)) return "mac";
  return "other";
}

export function InstallPwaButton() {
  const [evt, setEvt] = useState<any>(null);
  const [installed, setInstalled] = useState(false);
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState<Platform>("other");

  useEffect(() => {
    setPlatform(detectPlatform());
    const handler = (e: any) => {
      e.preventDefault();
      setEvt(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    const onInstalled = () => { setInstalled(true); setEvt(null); setOpen(false); };
    window.addEventListener("appinstalled", onInstalled);
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone === true;
    if (standalone) setInstalled(true);

    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const onClick = async () => {
    if (evt) {
      try {
        evt.prompt();
        const r = await evt.userChoice;
        if (r?.outcome === "accepted") setEvt(null);
        else setOpen(true);
      } catch {
        setOpen(true);
      }
    } else {
      setOpen(true);
    }
  };

  if (installed) {
    return (
      <span className="hidden items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs text-white ring-1 ring-white/15 sm:flex">
        <Download className="h-3.5 w-3.5" /> مثبّت
      </span>
    );
  }


  return (
    <>
      <button
        onClick={onClick}
        title="تثبيت المنظومة كتطبيق"
        className="flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-primary ring-1 ring-white/40 transition hover:bg-white/90"
      >
        <Download className="h-3.5 w-3.5" /> <span className="hidden sm:inline">تثبيت كتطبيق</span>
      </button>

      {open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={() => setOpen(false)}>
          <div className="w-full max-w-md rounded-2xl bg-card p-5 shadow-2xl ring-1 ring-border" onClick={(e) => e.stopPropagation()} dir="rtl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-lg font-bold">
                <Download className="h-5 w-5 text-primary" /> تثبيت التطبيق
              </h3>
              <button onClick={() => setOpen(false)} className="rounded-md p-1 hover:bg-muted">
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mb-4 text-sm text-muted-foreground">
              ثبّت منظومة المتألق كتطبيق على جهازك للوصول السريع والعمل في وضع ملء الشاشة.
            </p>

            <div className="space-y-3 text-sm">
              <PlatformBlock
                icon={<Smartphone className="h-4 w-4" />}
                title="Android (Chrome)"
                active={platform === "android"}
                steps={[
                  "اضغط على زر القائمة (⋮) أعلى اليمين في المتصفح.",
                  'اختر "تثبيت التطبيق" أو "إضافة إلى الشاشة الرئيسية".',
                  'اضغط "تثبيت" للتأكيد.',
                ]}
              />
              <PlatformBlock
                icon={<Share className="h-4 w-4" />}
                title="iPhone / iPad (Safari)"
                active={platform === "ios"}
                steps={[
                  "افتح الموقع في متصفح Safari (وليس Chrome).",
                  "اضغط على أيقونة المشاركة (المربع مع السهم لأعلى) في الأسفل.",
                  'مرر للأسفل واختر "إضافة إلى الشاشة الرئيسية".',
                  'اضغط "إضافة" أعلى اليمين.',
                ]}
              />
              <PlatformBlock
                icon={<Monitor className="h-4 w-4" />}
                title="Windows / Mac (Chrome أو Edge)"
                active={platform === "windows" || platform === "mac"}
                steps={[
                  "افتح الموقع في متصفح Chrome أو Edge.",
                  "اضغط على أيقونة التثبيت (شاشة بسهم) في شريط العنوان على اليمين.",
                  'أو من القائمة (⋮) اختر "تثبيت المتألق...".',
                  'اضغط "تثبيت" للتأكيد.',
                ]}
              />
            </div>

            <button onClick={() => setOpen(false)} className="mt-4 w-full rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90">
              تم
            </button>
          </div>
        </div>
      )}
    </>
  );
}

function PlatformBlock({ icon, title, steps, active }: { icon: React.ReactNode; title: string; steps: string[]; active: boolean }) {
  return (
    <div className={`rounded-lg border p-3 ${active ? "border-primary bg-primary/5" : "border-border bg-muted/30"}`}>
      <div className="mb-2 flex items-center gap-2 font-semibold">
        {icon} {title}
        {active && <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">جهازك</span>}
      </div>
      <ol className="list-decimal space-y-1 ps-5 text-xs text-muted-foreground">
        {steps.map((s, i) => <li key={i}>{s}</li>)}
      </ol>
    </div>
  );
}

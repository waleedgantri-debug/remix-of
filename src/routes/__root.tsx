import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useNavigate,
  useLocation,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { Toaster } from "sonner";
import {
  Sparkles, ListOrdered, Users, LogOut, MessageSquare,
  Package, Settings, Wallet, BarChart3, Languages, FileUp, ScanFace, Bell, Activity, Shield,
  Type,
} from "lucide-react";
import { useEffect, useState } from "react";

import appCss from "../styles.css?url";
import { AuthProvider, useAuth } from "@/lib/auth";
import { FullscreenButton, InstallPwaButton } from "@/components/HeaderTools";
import { SyncStatusBadge } from "@/components/SyncStatusBadge";
import { WhatsAppSupportButton } from "@/components/WhatsAppSupport";

import { LanguageProvider, useI18n } from "@/lib/i18n";
import { supabase } from "@/integrations/supabase/client";
import { brandLogoUrl as muroojLogo, resolveBrandLogo } from "@/lib/brand";
import { mergeInvoiceDesign, type InvoiceDesign, DEFAULT_INVOICE_DESIGN } from "@/lib/invoiceDesign";
import { cacheBusinessSettings, getCachedBusinessSettings } from "@/lib/offline-db";
import { startOfflineSync } from "@/lib/offline-sync";
import { useBusinessIdentity } from "@/lib/business-identity";
import { PageLoading, PageLoadingIndicator } from "@/components/PageLoading";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold">الصفحة غير موجودة / Introuvable</h2>
        <Link to="/" className="mt-6 inline-flex rounded-md bg-primary px-4 py-2 text-primary-foreground">
          الرئيسية / Accueil
        </Link>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold">حدث خطأ</h1>
        <p className="mt-2 text-sm text-muted-foreground">حدث خطأ غير متوقع. يرجى إعادة المحاولة.</p>
        <button
          onClick={() => { router.invalidate(); reset(); }}
          className="mt-6 rounded-md bg-primary px-4 py-2 text-primary-foreground"
        >
          إعادة المحاولة
        </button>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "theme-color", content: "#0f172a" },
      { title: "المتألق الأولى لغسيل السجاد" },
      { name: "description", content: "نظام نقطة بيع متكامل لالمتألق الأولى لغسيل السجاد." },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", type: "image/png", href: "/favicon.png?v=transparent-2" },
      { rel: "apple-touch-icon", href: "/icon-192.png?v=transparent-2" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&family=Libre+Baskerville:ital,wght@0,400;0,700;1,400&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function LangSwitch() {
  const { lang, setLang } = useI18n();
  return (
    <div className="flex items-center gap-1 rounded-lg bg-white/10 p-0.5 text-xs ring-1 ring-white/15 backdrop-blur">
      <Languages className="mx-1 h-3.5 w-3.5 text-white/70" />
      <button
        onClick={() => setLang("ar")}
        className={`rounded-md px-2 py-1 transition ${lang === "ar" ? "bg-white text-primary shadow-sm" : "text-white/80 hover:bg-white/10"}`}
      >ع</button>
      <button
        onClick={() => setLang("fr")}
        className={`rounded-md px-2 py-1 transition ${lang === "fr" ? "bg-white text-primary shadow-sm" : "text-white/80 hover:bg-white/10"}`}
      >Fr</button>
    </div>
  );
}

function Header() {
  const { user, role, fullName, canScanQr, signOut } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [brand, setBrand] = useState<{ name: string; logo: string | null; address: string | null; phone: string | null; settingsId: string | null }>({ name: "المتألق الأولى لغسيل السجاد", logo: null, address: null, phone: null, settingsId: null });
  const [design, setDesign] = useState<InvoiceDesign>(DEFAULT_INVOICE_DESIGN);
  const [showSize, setShowSize] = useState(false);

  useEffect(() => {
    let active = true;
    const applySettings = (data: any) => {
      if (!active || !data) return;
      setBrand({ name: data.business_name, logo: data.logo_url ?? null, address: data.address ?? null, phone: data.phone ?? null, settingsId: data.id });
      setDesign(mergeInvoiceDesign(data.invoice_design));
    };
    void getCachedBusinessSettings().then(applySettings);
    void supabase.from("business_settings").select("*").maybeSingle().then(({ data }) => {
      if (!data) return;
      applySettings(data);
      void cacheBusinessSettings(data);
    });
    const handleUpdate = (event: Event) => applySettings((event as CustomEvent).detail);
    window.addEventListener("business-settings-updated", handleUpdate);
    return () => { active = false; window.removeEventListener("business-settings-updated", handleUpdate); };
  }, []);

  const adjustHeaderSize = async (delta: number) => {
    if (!brand.settingsId) return;
    const next = Math.min(30, Math.max(8, (design.header_contact_size || 11) + delta));
    const newDesign = { ...design, header_contact_size: next };
    setDesign(newDesign);
    await supabase.from("business_settings").update({ invoice_design: newDesign }).eq("id", brand.settingsId);
  };

  // Worker scan removed — kept variable for backward refs
  void canScanQr;

  const navLink =
    "group flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-white/85 ring-1 ring-white/15 backdrop-blur transition hover:bg-white/20 hover:text-white";
  const activeNav = { className: "bg-white text-primary shadow-glow ring-1 ring-white/40 hover:bg-white hover:text-primary" };

  return (
    <header className="no-print sticky top-0 z-40 bg-gradient-primary text-white shadow-luxe">
      <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent" />
      <div className="container mx-auto space-y-2.5 px-4 py-3">
        {/* Row 1: brand (right) + notifications (left) */}
        <div className="flex items-center justify-between gap-3">
          <Link to="/" className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="grid h-10 w-10 shrink-0 place-items-center sm:h-12 sm:w-12">
              <img src={resolveBrandLogo(brand.logo)} alt={brand.name} width={48} height={48} className="h-full w-full object-contain" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="font-display text-base font-bold tracking-tight text-white sm:text-lg">{brand.name}</div>
              {(brand.address || brand.phone) && (
                <div
                  className="hidden items-center gap-2 text-white/80 sm:flex"
                  style={{ fontSize: `${design.header_contact_size}px`, lineHeight: 1.4 }}
                >
                  {brand.address && <span>{brand.address}</span>}
                  {brand.address && brand.phone && <span className="text-white/40">|</span>}
                  {brand.phone && <span dir="ltr">{brand.phone}</span>}
                </div>
              )}
            </div>
          </Link>

          <div className="flex items-center gap-2">
            {role === "admin" && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowSize((s) => !s)}
                  title="حجم خط العنوان والهاتف"
                  className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white ring-1 ring-white/15 backdrop-blur transition hover:bg-white/20"
                >
                  <Type className="h-4 w-4" />
                </button>
                {showSize && (
                  <div
                    className="absolute left-0 top-full z-50 mt-2 w-56 rounded-xl border bg-card p-3 text-foreground shadow-xl ring-1 ring-border"
                    onMouseLeave={() => setShowSize(false)}
                  >
                    <div className="mb-2 flex items-center justify-between text-sm font-medium">
                      <span>حجم خط العنوان والهاتف</span>
                      <span className="tabular-nums text-muted-foreground">{design.header_contact_size}px</span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={30}
                      step={1}
                      value={design.header_contact_size}
                      onChange={(e) => adjustHeaderSize(parseInt(e.target.value, 10) - design.header_contact_size)}
                      className="w-full accent-primary"
                    />
                    <div className="mt-2 flex justify-end gap-2">
                      <button
                        onClick={() => adjustHeaderSize(-1)}
                        className="grid h-8 w-8 place-items-center rounded-md border text-lg hover:bg-accent"
                      >-</button>
                      <button
                        onClick={() => adjustHeaderSize(1)}
                        className="grid h-8 w-8 place-items-center rounded-md border text-lg hover:bg-accent"
                      >+</button>
                    </div>
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              title="إشعارات"
              className="hidden items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs text-white ring-1 ring-white/15 backdrop-blur transition hover:bg-white/20 sm:flex"
            >
              <span>إشعارات</span>
            </button>
            <button
              type="button"
              title="الإشعارات"
              className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-white ring-1 ring-white/15 backdrop-blur transition hover:bg-white/20"
            >
              <Bell className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Row 2: navigation pills — single scrollable row */}
        <nav className="-mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-1 text-sm font-medium [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Link to="/" activeOptions={{ exact: true }} activeProps={activeNav} className={`${navLink} shrink-0`}>
            <Sparkles className="h-4 w-4" /> {t("nav_cashier")}
          </Link>
          <Link to="/orders" activeProps={activeNav} className={`${navLink} shrink-0`}>
            <ListOrdered className="h-4 w-4" /> {t("nav_invoices")}
          </Link>
          {role === "admin" && (
            <Link to="/sms" activeProps={activeNav} className={`${navLink} shrink-0`}>
              <MessageSquare className="h-4 w-4" /> رسائل SMS
            </Link>
          )}
          {/* Worker scan disabled — invoices auto-mark ready after configured days */}
          {role === "admin" && (
            <>
              <Link to="/products" activeProps={activeNav} className={`${navLink} shrink-0`}>
                <Package className="h-4 w-4" /> {t("nav_products")}
              </Link>
              <Link to="/payroll" activeProps={activeNav} className={`${navLink} shrink-0`}>
                <Wallet className="h-4 w-4" /> {t("nav_payroll")}
              </Link>
              <Link to="/stats" activeProps={activeNav} className={`${navLink} shrink-0`}>
                <BarChart3 className="h-4 w-4" /> {t("nav_stats")}
              </Link>
              <Link to="/manager" activeProps={activeNav} className={`${navLink} shrink-0`}>
                <Shield className="h-4 w-4" /> حارس المدير
              </Link>
              <Link to="/health" activeProps={activeNav} className={`${navLink} shrink-0`}>
                <Activity className="h-4 w-4" /> صحة النظام
              </Link>
              <Link to="/users" activeProps={activeNav} className={`${navLink} shrink-0`}>
                <Users className="h-4 w-4" /> {t("nav_users")}
              </Link>
              <Link to="/import" activeProps={activeNav} className={`${navLink} shrink-0`}>
                <FileUp className="h-4 w-4" /> {t("nav_import")}
              </Link>
              <Link to="/settings/invoice" activeProps={activeNav} className={`${navLink} shrink-0`}>
                <Settings className="h-4 w-4" /> {t("nav_settings")}
              </Link>
            </>
          )}
        </nav>

        {/* Row 3: user info + tools */}
        {user && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Link
                to="/settings/face"
                title="تسجيل الدخول بالوجه"
                className="grid h-9 w-9 place-items-center rounded-full bg-white/10 ring-2 ring-white/30 transition hover:bg-white/20"
              >
                <ScanFace className="h-4 w-4 text-white" />
              </Link>
              <div className="min-w-0 leading-tight">
                <div className="max-w-32 truncate text-sm font-medium text-white sm:max-w-none">{fullName || user.email}</div>
                <div className="text-[10px] uppercase tracking-wider text-white/60">{role === "admin" ? t("admin") : t("cashier")}</div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <button
                onClick={async () => { await signOut(); navigate({ to: "/login" }); }}
                className="flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 text-xs text-white ring-1 ring-white/15 transition hover:bg-white/20"
              >
                <LogOut className="h-3.5 w-3.5" /> <span className="hidden sm:inline">{t("logout")}</span>
              </button>
              <SyncStatusBadge />
              <LangSwitch />
              <FullscreenButton />
              <InstallPwaButton />
            </div>
          </div>
        )}
      </div>
    </header>
  );
}

function Gate({ children }: { children: React.ReactNode }) {
  const { user, role, loading } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const isPublic = loc.pathname === "/login" || loc.pathname.startsWith("/t/");
  const isPacker = role === "packer";
  const onPackerRoute = loc.pathname === "/packer";

  useEffect(() => {
    if (!loading && !user && !isPublic) navigate({ to: "/login" });
  }, [loading, user, isPublic, navigate]);

  useEffect(() => {
    if (!loading && user && isPacker && !onPackerRoute && !isPublic) {
      navigate({ to: "/packer" });
    }
  }, [loading, user, isPacker, onPackerRoute, isPublic, navigate]);

  if (loading) {
    return <PageLoadingIndicator />;
  }

  if (isPublic) return <>{children}</>;
  if (!user) return null;

  // Packer: fullscreen, no header/main chrome
  if (isPacker) return <>{children}</>;

  return (
    <>
      <Header />
      <main className="container relative mx-auto px-4 py-6 pb-32">{children}</main>
    </>
  );
}

function OfflineRuntime() {
  const { user } = useAuth();
  useEffect(() => {
    if (!user) return;
    return startOfflineSync();
  }, [user]);
  return null;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const business = useBusinessIdentity();
  useEffect(() => {
    void import("@/lib/pwa").then(({ registerAppServiceWorker }) => registerAppServiceWorker());
  }, []);
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <AuthProvider>
          <OfflineRuntime />
          <div className="relative min-h-screen overflow-hidden bg-background">
            {/* Brand watermark — fixed, behind everything */}
            <img
              src={business.logo}
              alt=""
              aria-hidden
              className="no-print pointer-events-none fixed left-1/2 top-1/2 -z-0 w-[85vmin] max-w-none -translate-x-1/2 -translate-y-1/2 opacity-[0.04] blur-[1px] select-none"
            />
            <div className="relative z-10">
              
              <Gate>
                <Outlet />
              </Gate>
            </div>
          </div>
          <PageLoading />
          <WhatsAppSupportButton />
          <Toaster position="top-center" richColors />
        </AuthProvider>
      </LanguageProvider>
    </QueryClientProvider>
  );
}

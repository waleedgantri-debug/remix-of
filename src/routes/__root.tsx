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
  ChevronDown, DatabaseBackup, KeyRound,
} from "lucide-react";
import { useEffect, useState } from "react";

import appCss from "../styles.css?url";
import { AuthProvider, useAuth } from "@/lib/auth";
import { FullscreenButton, InstallPwaButton } from "@/components/HeaderTools";
import { SyncStatusBadge } from "@/components/SyncStatusBadge";
import { WhatsAppSupportButton } from "@/components/WhatsAppSupport";

import { LanguageProvider, useI18n } from "@/lib/i18n";
import { supabase } from "@/integrations/supabase/client";
import { resolveBrandLogo } from "@/lib/brand";
import { mergeInvoiceDesign, type InvoiceDesign, DEFAULT_INVOICE_DESIGN } from "@/lib/invoiceDesign";
import { cacheBusinessSettings, getCachedBusinessSettings } from "@/lib/offline-db";
import { startOfflineSync } from "@/lib/offline-sync";
import { useBusinessIdentity } from "@/lib/business-identity";
import { PageLoading, PageLoadingIndicator } from "@/components/PageLoading";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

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

function LanguageControls() {
  const { lang, setLang } = useI18n();
  return (
    <div className="flex items-center justify-between gap-3 px-2 py-2 text-sm">
      <span className="flex items-center gap-2 font-medium">
        <Languages className="h-4 w-4 text-primary" /> اللغة
      </span>
      <div className="flex rounded-lg bg-muted p-1">
        <button
          type="button"
          aria-pressed={lang === "ar"}
          onClick={() => setLang("ar")}
          className={`rounded-md px-3 py-1 text-xs font-bold transition ${lang === "ar" ? "bg-card text-primary shadow-sm" : "text-muted-foreground"}`}
        >العربية</button>
        <button
          type="button"
          aria-pressed={lang === "fr"}
          onClick={() => setLang("fr")}
          className={`rounded-md px-3 py-1 text-xs font-bold transition ${lang === "fr" ? "bg-card text-primary shadow-sm" : "text-muted-foreground"}`}
        >Français</button>
      </div>
    </div>
  );
}

function Header() {
  const { user, role, fullName, signOut } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [brand, setBrand] = useState<{ name: string; logo: string | null; address: string | null; phone: string | null }>({ name: "المتألق الأولى لغسيل السجاد", logo: null, address: null, phone: null });
  const [design, setDesign] = useState<InvoiceDesign>(DEFAULT_INVOICE_DESIGN);

  useEffect(() => {
    let active = true;
    const applySettings = (data: any) => {
      if (!active || !data) return;
      setBrand({ name: data.business_name, logo: data.logo_url ?? null, address: data.address ?? null, phone: data.phone ?? null });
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

  const displayName = fullName || user?.email || "مستخدم";
  const avatarLetter = displayName.trim().charAt(0) || "م";
  const navLink =
    "group flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-white/10 px-2.5 py-2 text-xs font-semibold text-white/85 ring-1 ring-white/20 backdrop-blur transition hover:bg-white/20 hover:text-white xl:px-3 xl:text-sm";
  const activeNav = { className: "bg-white text-primary shadow-sm ring-white hover:bg-white hover:text-primary" };
  const managementLinks = [
    { to: "/products", label: t("nav_products"), icon: Package },
    { to: "/sms", label: "رسائل SMS", icon: MessageSquare },
    { to: "/manager", label: "حارس المدير", icon: Shield },
    { to: "/users", label: t("nav_users"), icon: Users },
    { to: "/import", label: t("nav_import"), icon: FileUp },
    { to: "/settings/backup", label: "النسخ الاحتياطي", icon: DatabaseBackup },
    { to: "/health", label: "صحة النظام", icon: Activity },
    { to: "/settings/invoice", label: "إعدادات النشاط والفاتورة", icon: Settings },
    { to: "/settings/security", label: "رموز الدخول وكلمات المرور", icon: KeyRound },
  ] as const;

  return (
    <header className="no-print sticky top-0 z-40 bg-gradient-primary text-white shadow-luxe">
      <div className="absolute inset-x-0 bottom-0 h-px bg-linear-to-r from-transparent via-white/30 to-transparent" />
      <div className="container mx-auto px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center justify-between gap-2 xl:gap-4">
          <Link to="/" title={brand.name} className="flex min-w-0 max-w-40 items-center gap-2.5 sm:max-w-64 lg:w-52 lg:shrink-0 xl:w-64">
            <div className="grid h-10 w-10 shrink-0 place-items-center sm:h-11 sm:w-11">
              <img src={resolveBrandLogo(brand.logo)} alt={brand.name} width={44} height={44} className="h-full w-full object-contain" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="truncate font-display text-sm font-bold tracking-tight text-white sm:text-base xl:text-lg">{brand.name}</div>
              {(brand.address || brand.phone) && (
                <div
                  className="hidden items-center gap-2 overflow-hidden whitespace-nowrap text-white/75 md:flex"
                  style={{ fontSize: `${design.header_contact_size}px`, lineHeight: 1.4 }}
                >
                  {brand.address && <span className="truncate">{brand.address}</span>}
                  {brand.address && brand.phone && <span className="shrink-0 text-white/40">·</span>}
                  {brand.phone && <span className="shrink-0" dir="ltr">{brand.phone}</span>}
                </div>
              )}
            </div>
          </Link>

          <nav aria-label="التنقل الرئيسي" className="hidden min-w-0 flex-1 items-center justify-center gap-1 lg:flex xl:gap-2">
            <Link to="/" activeOptions={{ exact: true }} activeProps={activeNav} className={navLink}>
              <Sparkles className="h-4 w-4 shrink-0" /> الكاشير
            </Link>
            <Link to="/orders" activeProps={activeNav} className={navLink}>
              <ListOrdered className="h-4 w-4 shrink-0" /> {t("nav_invoices")}
            </Link>
            {role === "admin" && (
              <>
                <Link to="/payroll" activeProps={activeNav} className={navLink}>
                  <Wallet className="h-4 w-4 shrink-0" /> المصروفات
                </Link>
                <Link to="/stats" activeProps={activeNav} className={navLink}>
                  <BarChart3 className="h-4 w-4 shrink-0" /> {t("nav_stats")}
                </Link>
              </>
            )}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={role === "admin" ? "الإدارة والتهيئة" : "التنقل وأدوات النظام"}
                  className={`${navLink} data-[state=open]:bg-white data-[state=open]:text-primary`}
                >
                  <Settings className="h-4 w-4 shrink-0" />
                  <span className="hidden xl:inline">{role === "admin" ? "الإدارة والتهيئة" : "القائمة"}</span>
                  <ChevronDown className="hidden h-3.5 w-3.5 shrink-0 sm:block" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={10} className="w-72 rounded-xl p-2 shadow-xl">
                <DropdownMenuLabel className="text-xs text-muted-foreground lg:hidden">التنقل الرئيسي</DropdownMenuLabel>
                <div className="space-y-1 lg:hidden">
                  <DropdownMenuItem asChild>
                    <Link to="/" className="min-h-11 cursor-pointer rounded-lg px-3 py-2">
                      <Sparkles /> الكاشير
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link to="/orders" className="min-h-11 cursor-pointer rounded-lg px-3 py-2">
                      <ListOrdered /> {t("nav_invoices")}
                    </Link>
                  </DropdownMenuItem>
                  {role === "admin" && (
                    <>
                      <DropdownMenuItem asChild>
                        <Link to="/payroll" className="min-h-11 cursor-pointer rounded-lg px-3 py-2">
                          <Wallet /> {t("nav_payroll")}
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link to="/stats" className="min-h-11 cursor-pointer rounded-lg px-3 py-2">
                          <BarChart3 /> {t("nav_stats")}
                        </Link>
                      </DropdownMenuItem>
                    </>
                  )}
                </div>
                <DropdownMenuSeparator className="lg:hidden" />
                {role === "admin" && (
                  <>
                    <DropdownMenuLabel className="text-xs text-muted-foreground">الإدارة والتهيئة</DropdownMenuLabel>
                    <div className="space-y-1">
                      {managementLinks.map((item) => {
                        const Icon = item.icon;
                        return (
                          <DropdownMenuItem asChild key={item.to}>
                            <Link to={item.to} className="min-h-11 cursor-pointer rounded-lg px-3 py-2">
                              <Icon /> {item.label}
                            </Link>
                          </DropdownMenuItem>
                        );
                      })}
                    </div>
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem asChild>
                  <Link to="/settings/face" className="min-h-11 cursor-pointer rounded-lg px-3 py-2">
                    <ScanFace /> تسجيل الدخول ببصمة الجهاز
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs text-muted-foreground">أدوات النظام</DropdownMenuLabel>
                <div className="grid gap-2 rounded-lg bg-muted/50 p-2 [&_button]:w-full [&_button]:justify-center">
                  <SyncStatusBadge />
                  <InstallPwaButton />
                </div>
                <LanguageControls />
              </DropdownMenuContent>
            </DropdownMenu>

            <button
              type="button"
              title="الإشعارات"
              aria-label="الإشعارات"
              className="hidden h-10 w-10 shrink-0 place-items-center rounded-full bg-white/10 text-white ring-1 ring-white/20 transition hover:bg-white/20 sm:grid"
            >
              <Bell className="h-4 w-4" />
            </button>

            <Link
              to="/settings/face"
              title="إعدادات بصمة الجهاز"
              className="flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-white/10 p-1 ring-1 ring-white/20 transition hover:bg-white/20 xl:pe-3"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-base font-black text-primary">{avatarLetter}</span>
              <span className="hidden min-w-0 leading-tight xl:block">
                <span className="block max-w-24 truncate text-xs font-bold text-white">{displayName}</span>
                <span className="block text-[10px] text-white/65">{role === "admin" ? t("admin") : t("cashier")}</span>
              </span>
            </Link>

            <div className="hidden md:block"><FullscreenButton /></div>
            <button
              type="button"
              title={t("logout")}
              aria-label={t("logout")}
              onClick={async () => { await signOut(); navigate({ to: "/login" }); }}
              className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-white/10 px-3 text-xs font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/20"
            >
              <LogOut className="h-4 w-4" /> <span className="hidden xl:inline">{t("logout")}</span>
            </button>
          </div>
        </div>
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

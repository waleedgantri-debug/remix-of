import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getCachedBusinessSettings } from "@/lib/offline-db";
import { resolveBrandLogo } from "@/lib/brand";

type Identity = { business_name?: string; logo_url?: string | null; phone?: string | null; manager_phone?: string | null; address?: string | null };
export function useBusinessIdentity() {
  const [identity, setIdentity] = useState<Identity>({});
  useEffect(() => {
    let active = true;
    let fresh = false;
    void getCachedBusinessSettings().then((data) => { if (active && !fresh && data) setIdentity(data as Identity); });
    void supabase.from("business_settings").select("business_name,logo_url,phone,manager_phone,address").maybeSingle().then(({ data }) => {
      if (active && data) { fresh = true; setIdentity(data); }
    });
    const update = (event: Event) => { fresh = true; setIdentity((event as CustomEvent<Identity>).detail); };
    window.addEventListener("business-settings-updated", update);
    return () => { active = false; window.removeEventListener("business-settings-updated", update); };
  }, []);
  return { name: identity.business_name, logo: resolveBrandLogo(identity.logo_url), phone: identity.phone, extraPhone: identity.manager_phone, address: identity.address };
}

import logoAsset from "@/assets/mutaaliq-logo-transparent.png.asset.json";
import previousLogoAsset from "@/assets/mutaaliq-logo.png.asset.json";

export const brandLogoUrl = logoAsset.url;

// Keep uploaded replacements while upgrading the previously saved default logo.
export function resolveBrandLogo(url?: string | null): string {
  if (!url || url.includes(previousLogoAsset.url)) return brandLogoUrl;
  return url;
}
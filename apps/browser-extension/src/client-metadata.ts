import type { ExtensionClientMetadata } from "@mos/schemas/analytics-ingest";

interface NavigatorUADataBrand {
  brand: string;
  version: string;
}

interface NavigatorWithUAData extends Navigator {
  userAgentData?: {
    brands?: NavigatorUADataBrand[];
    platform?: string;
  };
}

function detectBrowserFromBrands(brands: NavigatorUADataBrand[] | undefined): {
  browser?: string;
  browserVersion?: string;
} {
  if (!brands?.length) return {};
  const priority = [
    { match: /Microsoft Edge/i, label: "Microsoft Edge" },
    { match: /Brave/i, label: "Brave" },
    { match: /Opera/i, label: "Opera" },
    { match: /Vivaldi/i, label: "Vivaldi" },
    { match: /Google Chrome/i, label: "Chrome" },
    { match: /Chromium/i, label: "Chromium" },
  ];
  for (const { match, label } of priority) {
    const found = brands.find((entry) => match.test(entry.brand));
    if (found) {
      return {
        browser: label,
        browserVersion: found.version?.trim() || undefined,
      };
    }
  }
  return {};
}

function detectBrowserFromUa(ua: string): { browser?: string; browserVersion?: string } {
  const edge = ua.match(/Edg(?:A|iOS)?\/(\d+(?:\.\d+)?)/i);
  if (edge) return { browser: "Microsoft Edge", browserVersion: edge[1] };
  const opera = ua.match(/OPR\/(\d+(?:\.\d+)?)/i);
  if (opera) return { browser: "Opera", browserVersion: opera[1] };
  const chrome = ua.match(/Chrome\/(\d+(?:\.\d+)?)/i);
  if (chrome) return { browser: "Chrome", browserVersion: chrome[1] };
  return {};
}

function detectOs(platform: string | undefined, ua: string): string | undefined {
  const raw = (platform ?? "").trim();
  if (/win/i.test(raw) || /Windows/i.test(ua)) return "Windows";
  if (/mac/i.test(raw) || /Mac OS X|Macintosh/i.test(ua)) return "macOS";
  if (/cros|chrome/i.test(raw) || /CrOS/i.test(ua)) return "ChromeOS";
  if (/linux/i.test(raw) || /Linux/i.test(ua)) return "Linux";
  return raw || undefined;
}

export function collectClientMetadata(): ExtensionClientMetadata {
  const nav = typeof navigator !== "undefined" ? (navigator as NavigatorWithUAData) : undefined;
  const ua = nav?.userAgent?.trim().slice(0, 320) || "";
  const uaData = nav?.userAgentData;
  const fromBrands = detectBrowserFromBrands(uaData?.brands);
  const fromUa = ua ? detectBrowserFromUa(ua) : {};
  const browser = fromBrands.browser ?? fromUa.browser;
  const browserVersion = fromBrands.browserVersion ?? fromUa.browserVersion;
  const platform = uaData?.platform?.trim() || undefined;
  const os = detectOs(platform, ua);
  const manifest = typeof chrome !== "undefined" && typeof chrome.runtime?.getManifest === "function"
    ? chrome.runtime.getManifest()
    : undefined;
  const extensionVersion = manifest?.version?.trim() || undefined;
  const extensionId = typeof chrome !== "undefined" ? chrome.runtime?.id?.trim() || undefined : undefined;
  return {
    ...(browser ? { browser } : {}),
    ...(browserVersion ? { browserVersion } : {}),
    ...(os ? { os } : {}),
    ...(platform ? { platform } : {}),
    ...(extensionVersion ? { extensionVersion } : {}),
    ...(extensionId ? { extensionId } : {}),
    ...(ua ? { userAgent: ua } : {}),
  };
}

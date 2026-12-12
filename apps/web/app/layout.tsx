import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Fraunces, JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { metadataBaseUrl } from "@/components/landing/public-metadata";
import { PageToaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LOCALE_HEADER, isLocale } from "@/lib/i18n/config";
import { themeBootstrap } from "@/lib/workspace-theme";
import "./globals.css";

const headingFont = Fraunces({
  subsets: ["latin"],
  variable: "--font-heading",
  display: "swap",
  weight: ["500", "600", "700"],
});

const bodyFont = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
  weight: ["400", "500", "600", "700"],
});

const codeFont = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-code",
  display: "swap",
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  metadataBase: metadataBaseUrl,
  referrer: "no-referrer",
  title: "Marketing OS — De tus grabaciones al reel final",
  description:
    "Estudio de contenido guiado por agentes para pequeños negocios. Convierte material real en reels revisados, calendario y web con un núcleo compartido entre tu repositorio, la web y Deska.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#F7F3EC",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const requestHeaders = await headers();
  const headerLocale = requestHeaders.get(LOCALE_HEADER);
  const lang = isLocale(headerLocale) ? headerLocale : "es";

  return (
    <html
      lang={lang}
      suppressHydrationWarning
      data-scroll-behavior="smooth"
      className={`${headingFont.variable} ${bodyFont.variable} ${codeFont.variable}`}
    >
      <head><script dangerouslySetInnerHTML={{ __html: themeBootstrap }} /></head>
      <body className="min-h-dvh bg-background text-foreground antialiased overflow-x-clip">
        <TooltipProvider delayDuration={300}>
          {children}
        </TooltipProvider>
        <PageToaster />
      </body>
    </html>
  );
}

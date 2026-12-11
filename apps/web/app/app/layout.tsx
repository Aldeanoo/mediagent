import { Geist } from "next/font/google";
import { WorkspaceThemeProvider } from "@/components/workspace/theme-provider";
import { WorkspaceProvider } from "@/components/providers/workspace-provider";
import { AppShell } from "@/components/app-shell";

const displayFont = Geist({ subsets: ["latin"], variable: "--font-workspace-display", display: "swap" });

export default function AppSectionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className={`theme-workspace contents ${displayFont.variable}`}>
      <WorkspaceProvider>
        <WorkspaceThemeProvider><AppShell>{children}</AppShell></WorkspaceThemeProvider>
      </WorkspaceProvider>
    </div>
  );
}

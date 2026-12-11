import type { Viewport } from "next";
import { WorkspaceProvider } from "@/components/providers/workspace-provider";
import { AppShell } from "@/components/app-shell";

export const viewport: Viewport = {
  themeColor: "#FFFFFF",
};

export default function AppSectionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // `.theme-workspace` switches the design tokens to the white workspace theme
    // (see globals.css). `contents` keeps the wrapper out of the layout.
    <div className="theme-workspace contents">
      <WorkspaceProvider>
        <AppShell>{children}</AppShell>
      </WorkspaceProvider>
    </div>
  );
}

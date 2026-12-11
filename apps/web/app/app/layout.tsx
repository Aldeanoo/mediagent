import { WorkspaceProvider } from "@/components/providers/workspace-provider";
import { AppShell } from "@/components/app-shell";

export default function AppSectionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <WorkspaceProvider>
      <AppShell>{children}</AppShell>
    </WorkspaceProvider>
  );
}

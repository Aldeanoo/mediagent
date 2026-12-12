import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ChatPage from "../app/app/chat/page.tsx";
import { AssistantChat } from "../components/assistant/assistant-chat.tsx";

const { useWorkspace } = vi.hoisted(() => ({ useWorkspace: vi.fn() }));
vi.mock("@/components/providers/workspace-provider", () => ({ useWorkspace }));
vi.mock("@/lib/api", () => ({ api: { getAuthHeaders: () => Promise.resolve({}) } }));

beforeEach(() => {
  useWorkspace.mockReturnValue({ activeBusinessId: null, activeBundle: null, isMock: true, authenticated: false, authChecked: true, refreshAll: vi.fn() });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ available: true, label: "MiniMax M4", maxInputChars: 4000 })));
});
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

it("uses the assistant name as the only title of the chat page", () => {
  render(<ChatPage />);
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Asistente del proyecto");
  expect(screen.queryByText("Conversa con el agente del estudio.")).not.toBeInTheDocument();
});

it("keeps the assistant name below the host page title in the drawer", () => {
  render(<AssistantChat variant="drawer" pathname="/app" headingId="assistant-drawer-heading" />);
  expect(screen.getByRole("heading", { level: 2, name: "Asistente del proyecto" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
});

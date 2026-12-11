import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { newId } from "@mos/schemas";
import ChatPage from "../app/app/chat/page.tsx";
import { createInitialMockState } from "../lib/mock-data.ts";

const { useWorkspace } = vi.hoisted(() => ({ useWorkspace: vi.fn() }));
vi.mock("@/components/providers/workspace-provider", () => ({ useWorkspace }));
vi.mock("@/lib/api", () => ({
  api: { chatEndpoint: "/v1/chat", getAuthHeaders: () => Promise.resolve({}) },
}));

afterEach(() => { vi.unstubAllGlobals(); });

it("aborts an old stream and sends no history or draft across businesses", async () => {
  const first = createInitialMockState().businesses[0]!;
  const nextId = newId("business");
  const next = { ...first, business: { ...first.business, id: nextId, name: "Otro negocio" } };
  const refreshAll = vi.fn();
  useWorkspace.mockReturnValue({ activeBusinessId: first.business.id, activeBundle: first, isMock: false, refreshAll });
  const fetchChat = vi.fn<typeof fetch>()
    .mockImplementationOnce((_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }))
    .mockResolvedValueOnce(new Response("offline", { status: 503 }));
  vi.stubGlobal("fetch", fetchChat);
  const { rerender } = render(<ChatPage />);
  const composer = () => screen.getByRole("textbox", { name: /escribe un mensaje/i });

  fireEvent.change(composer(), { target: { value: "Mensaje del negocio anterior" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
  await waitFor(() => expect(fetchChat).toHaveBeenCalledTimes(1));
  fireEvent.change(composer(), { target: { value: "Borrador del negocio anterior" } });

  useWorkspace.mockReturnValue({ activeBusinessId: nextId, activeBundle: next, isMock: false, refreshAll });
  rerender(<ChatPage />);
  expect(composer()).toHaveValue("");
  expect(screen.queryByText("Mensaje del negocio anterior")).not.toBeInTheDocument();
  expect(fetchChat.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);

  fireEvent.change(composer(), { target: { value: "Mensaje del nuevo negocio" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
  expect(await screen.findByRole("alert")).toBeVisible();
  const body = JSON.parse(String(fetchChat.mock.calls[1]?.[1]?.body));
  expect(body).toMatchObject({ businessId: nextId, messages: [expect.objectContaining({ role: "user" })] });
  expect(JSON.stringify(body)).not.toContain("negocio anterior");
  fireEvent.click(screen.getByRole("button", { name: "Recuperar mensaje" }));
  expect(composer()).toHaveValue("Mensaje del nuevo negocio");
  expect(refreshAll).not.toHaveBeenCalled();
});

import { fireEvent, screen } from "@testing-library/react";

/** Server-sent events response, as `POST /v1/onboarding/research` sends it. */
export function sseResponse(events: Array<{ event: string; data: unknown }>) {
  const payload = events.map((e) => `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`).join("");
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(payload));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

export function chip(name: RegExp | string) {
  return screen.getByRole("button", { name });
}

export function fillBusiness(name: string, city = "") {
  fireEvent.change(screen.getByLabelText(/nombre del negocio/i), { target: { value: name } });
  if (city) fireEvent.change(screen.getByLabelText(/^ciudad$/i), { target: { value: city } });
}

export function clickNext(label: RegExp | string = /^(siguiente|continuar)$/i) {
  fireEvent.click(screen.getByRole("button", { name: label }));
}

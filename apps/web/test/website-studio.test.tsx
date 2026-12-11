import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import WebsiteStudioPage from "../app/app/website/page.tsx";

const { latestWebsiteBuild, buildWebsite } = vi.hoisted(() => ({
  latestWebsiteBuild: vi.fn(),
  buildWebsite: vi.fn(),
}));

vi.mock("@/components/providers/workspace-provider", () => ({
  useWorkspace: () => ({ activeBusinessId: "fuoco-test", isMock: false, loading: false }),
}));
vi.mock("@/lib/api", () => ({ api: { latestWebsiteBuild, buildWebsite } }));

it("keeps the request key on retry and shows the compiled site's private download", async () => {
  const user = userEvent.setup();
  latestWebsiteBuild.mockResolvedValueOnce(null).mockResolvedValue({
    jobId: "job-1",
    status: "completed",
    progress: 1,
    result: {
      projectDir: "website/job-1",
      distDir: "website/job-1/dist",
      pages: ["/"],
      sizeBytes: 1200,
      zipSizeBytes: 1000,
      zipLocation: "remote",
      warnings: [],
      builtAt: "2026-12-11T08:00:00.000Z",
    },
    zip: { location: "remote", url: "https://example.test/website.zip" },
  });
  buildWebsite.mockRejectedValueOnce(new Error("La conexión se interrumpió."))
    .mockResolvedValueOnce({ jobId: "job-1", status: "queued" });

  render(<WebsiteStudioPage />);

  const submit = screen.getByRole("button", { name: "Generar sitio web" });
  await waitFor(() => expect(submit).toBeEnabled());
  await user.selectOptions(screen.getByLabelText("Idioma del sitio"), "it");
  await user.click(submit);
  expect(await screen.findByRole("alert")).toHaveTextContent("La conexión se interrumpió.");
  await user.click(submit);

  expect(await screen.findByRole("button", { name: /descargar ZIP/i })).toBeEnabled();
  expect(buildWebsite).toHaveBeenCalledTimes(2);
  expect(buildWebsite.mock.calls[0]).toEqual(["fuoco-test", { locale: "it" }, expect.any(String)]);
  expect(buildWebsite.mock.calls[1]).toEqual(buildWebsite.mock.calls[0]);
});

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FeedbackForm } from "../components/studio/feedback-form.tsx";
import { DEMO_IDS } from "../lib/mock-data.ts";

describe("FeedbackForm", () => {
  it("defaults 'Guardar como regla del negocio' checkbox to checked", () => {
    render(
      <FeedbackForm
        revisionId={DEMO_IDS.revOven2}
        revisionNumber={2}
        onSubmitFeedback={vi.fn()}
      />
    );

    const checkbox = screen.getByRole("checkbox", {
      name: /guardar como regla del negocio/i,
    });
    expect(checkbox).toBeChecked();
  });

  it("validates empty feedback without submitting", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();

    render(
      <FeedbackForm
        revisionId={DEMO_IDS.revOven2}
        revisionNumber={2}
        onSubmitFeedback={onSubmit}
      />
    );

    await user.click(screen.getByRole("button", { name: /pedir cambios/i }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      /describe qué cambio quieres aplicar/i
    );
  });

  it("submits feedback with learnRule enabled and shows learned rule confirmation", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue({
      job: { jobId: DEMO_IDS.jobRenderV2, status: "queued" },
      rule: {
        id: DEMO_IDS.ruleLearned1,
        text: "Subtítulos siempre abajo",
        scope: "video",
        source: {
          kind: "correction",
          contentId: DEMO_IDS.contentOvenReel,
          revisionId: DEMO_IDS.revOven2,
          feedback: "Baja los subtítulos",
        },
        active: true,
        createdAt: "2026-12-10T18:00:00.000Z",
      },
    });

    render(
      <FeedbackForm
        revisionId={DEMO_IDS.revOven2}
        revisionNumber={2}
        onSubmitFeedback={onSubmit}
      />
    );

    await user.type(
      screen.getByLabelText(/pedir cambios sobre la revisión v2/i),
      "Baja los subtítulos para dejar ver la pala"
    );
    await user.type(
      screen.getByLabelText(/texto resumido de la regla/i),
      "Subtítulos siempre abajo"
    );
    await user.click(screen.getByRole("button", { name: /pedir cambios/i }));

    expect(onSubmit).toHaveBeenCalledWith({
      revisionId: DEMO_IDS.revOven2,
      feedback: "Baja los subtítulos para dejar ver la pala",
      learnRule: true,
      ruleText: "Subtítulos siempre abajo",
    });

    expect(await screen.findByRole("status")).toHaveTextContent(
      /subtítulos siempre abajo/i
    );
  });

  it("allows disabling learnRule and omits ruleText", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockResolvedValue({});

    render(
      <FeedbackForm
        revisionId={DEMO_IDS.revOven2}
        revisionNumber={2}
        onSubmitFeedback={onSubmit}
      />
    );

    const checkbox = screen.getByRole("checkbox", {
      name: /guardar como regla del negocio/i,
    });
    await user.click(checkbox);
    expect(checkbox).not.toBeChecked();
    expect(screen.queryByLabelText(/texto resumido de la regla/i)).not.toBeInTheDocument();

    await user.type(
      screen.getByLabelText(/pedir cambios sobre la revisión v2/i),
      "Cambia solo este plano final"
    );
    await user.click(screen.getByRole("button", { name: /pedir cambios/i }));

    expect(onSubmit).toHaveBeenCalledWith({
      revisionId: DEMO_IDS.revOven2,
      feedback: "Cambia solo este plano final",
      learnRule: false,
      ruleText: undefined,
    });
  });
});

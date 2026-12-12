// @vitest-environment jsdom
// SP-PRODUCT-003 v3.1 Package B: the founder's pilot economy simulation panel. Founder only, labelled simulation;
// money only as research figures; runs only while shadow_engine is on.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { toShadowReport, type AppApi, type ShadowReport } from "./api";
import { AppApiProvider } from "./AppApiContext";
import { ShadowEconomyPanel } from "./control";
import { SHADOW_REPORT_ROW } from "./shadowReport.fixture";

afterEach(() => cleanup());

function show(over: Partial<AppApi>, node: ReactNode) {
  const api = new Proxy(over, {
    get: (t, k: string) =>
      k in t
        ? t[k as keyof AppApi]
        : () => Promise.reject(new Error(`unexpected call: ${k}`)),
  }) as AppApi;
  return render(
    <MemoryRouter>
      <AppApiProvider api={api}>{node}</AppApiProvider>
    </MemoryRouter>,
  );
}

const report = (over: Partial<ShadowReport> = {}): ShadowReport => ({
  ...toShadowReport(SHADOW_REPORT_ROW),
  ...over,
});

describe("Package B: the pilot economy simulation panel", () => {
  it("shows the shadow figures, labelled as simulation, with the money as research figures", async () => {
    show(
      {
        founderShadowReport: vi.fn(async () => report()),
        founderShadowRun: vi.fn(),
      },
      <ShadowEconomyPanel />,
    );
    const label = await screen.findByTestId("shadow-label");
    expect(label.textContent).toContain("Simulation only");
    expect(label.textContent).toContain("never paid");
    expect(label.textContent).toContain("Switch off.");
    expect(label.textContent).toContain("Configuration pilot-v3.2.");
    expect(screen.getByTestId("shadow-issued").textContent).toBe("693");
    expect(screen.getByTestId("shadow-per-interaction").textContent).toBe(
      "14.6",
    );
    expect(screen.getByTestId("shadow-money").textContent).toContain(
      "$3.00 per 1,000 CP",
    );
    expect(screen.getByTestId("shadow-money").textContent).toContain(
      "Issued: $2.08",
    );
    expect(screen.getByTestId("shadow-money").textContent).toContain(
      "needed at a 50/50 share: $4.16",
    );
    expect(screen.getByTestId("shadow-levels").textContent).toContain(
      "Growing: 7 CP a view",
    );
    expect(screen.getByTestId("shadow-qualification").textContent).toContain(
      "0 of 3 members with points qualified (minimum 2,500 CP)",
    );
    expect(screen.getByTestId("shadow-integrity").textContent).toContain(
      "Top 5 members' share: 100%",
    );
  });

  it("says plainly when reconciliation needs attention", async () => {
    show(
      { founderShadowReport: vi.fn(async () => report()) },
      <ShadowEconomyPanel />,
    );
    expect(
      (await screen.findByTestId("shadow-reconciliation")).textContent,
    ).toContain(
      "needs attention: 1 entries priced differently from their configuration",
    );
  });

  it("says when it reconciles, and names a backlog", async () => {
    show(
      {
        founderShadowReport: vi.fn(async () =>
          report({ reconciliation: { ok: true, backlog: 4, problems: [] } }),
        ),
      },
      <ShadowEconomyPanel />,
    );
    const t = (await screen.findByTestId("shadow-reconciliation")).textContent;
    expect(t).toContain("Reconciled");
    expect(t).toContain("4 valid live awards are not yet included");
  });

  it("cannot run while the switch is off", async () => {
    const run = vi.fn();
    show(
      {
        founderShadowReport: vi.fn(async () => report()),
        founderShadowRun: run,
      },
      <ShadowEconomyPanel />,
    );
    const b = (await screen.findByTestId("shadow-run")) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    fireEvent.click(b);
    expect(run).not.toHaveBeenCalled();
  });

  it("runs while on, says what it added and reloads", async () => {
    const reportFn = vi.fn(async () => report({ switchOn: true }));
    const run = vi.fn(async () => ({
      views: 12,
      referralMilestones: 2,
      qualified: 1,
      more: true,
    }));
    show(
      { founderShadowReport: reportFn, founderShadowRun: run },
      <ShadowEconomyPanel />,
    );
    fireEvent.click(await screen.findByTestId("shadow-run"));
    expect((await screen.findByTestId("shadow-run-note")).textContent).toBe(
      "Added 12 interactions, 2 referral milestones and 1 qualifications. More remain: run again.",
    );
    await waitFor(() => expect(reportFn).toHaveBeenCalledTimes(2));
  });

  it("shows a refusal instead of figures", async () => {
    show(
      {
        founderShadowReport: vi.fn(async () =>
          Promise.reject(new Error("not_founder")),
        ),
      },
      <ShadowEconomyPanel />,
    );
    expect((await screen.findByRole("alert")).textContent).not.toBe("");
    expect(screen.queryByTestId("shadow-economy-panel")).toBeNull();
  });

  it("renders nothing on a database without it", async () => {
    const f = vi.fn(async () => null);
    const { container } = show(
      { founderShadowReport: f },
      <ShadowEconomyPanel />,
    );
    await waitFor(() => expect(f).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(""));
  });
});

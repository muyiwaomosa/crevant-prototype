// SP-PRODUCT-003 v3.1 Package B (20270127000000): the founder's shadow economy report and run, as the app maps them,
// and how each degrades on a database without them.
import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseApi, toShadowReport } from "./api";
import { SHADOW_REPORT_ROW } from "./shadowReport.fixture";

type Answer = { data?: unknown; error?: unknown };
function fakeClient(answers: Answer[]) {
  const calls: Array<{
    fn: string;
    args: Record<string, unknown> | undefined;
  }> = [];
  const client = {
    async rpc(fn: string, args?: Record<string, unknown>) {
      calls.push({ fn, args });
      const a = answers.shift();
      if (!a) throw new Error("unexpected extra call");
      return { data: a.data ?? null, error: a.error ?? null };
    },
  };
  return {
    api: createSupabaseApi(client as unknown as SupabaseClient, "u1"),
    calls,
  };
}
const missing = (fn: string) => ({
  code: "PGRST202",
  message: `Could not find the function public.${fn} without parameters in the schema cache`,
  details: "",
  hint: null,
});

describe("Package B: the founder shadow report", () => {
  it("maps the engine report", () => {
    const r = toShadowReport(SHADOW_REPORT_ROW);
    expect(r.label).toMatch(/^Simulation only/);
    expect(r.switchOn).toBe(false);
    expect(r.config).toMatchObject({
      version: "pilot-v3.2",
      centsPer1000: 300,
      minRedemption: 2500,
      creatorShare: 1,
      reactionOriginalShare: 0.5,
      referralCap: 500,
      graceWeeks: 2,
    });
    expect(r.config.levels).toEqual([
      { name: "New", startWeek: 1, points: 5 },
      { name: "Growing", startWeek: 2, points: 7 },
      { name: "Regular", startWeek: 4, points: 9 },
      { name: "Loyal", startWeek: 8, points: 11 },
      { name: "Champion", startWeek: 12, points: 16 },
    ]);
    expect(r.issued).toMatchObject({
      total: 693,
      members: 1,
      creators: 2,
      perInteraction: 14.6,
    });
    expect(r.issued.byKind).toEqual({
      view: 146,
      creator: 45,
      referral: 500,
      reaction_original: 2,
    });
    expect(r.money).toEqual({
      issuedCents: 208,
      outstandingCents: 208,
      redeemableOutstandingCents: 0,
      revenueRequiredCents: 416,
      revenueRecordedCents: 0,
    });
    expect(r.lastRun).toMatchObject({
      views: 1,
      referralMilestones: 0,
      qualified: 0,
      more: false,
    });
    expect(r.qualification).toEqual({
      qualified: 0,
      membersWithPoints: 3,
      medianDaysToThreshold: null,
    });
    expect(r.reconciliation).toEqual({
      ok: false,
      backlog: 0,
      problems: [["mispriced_views", 1]],
    });
    expect(r.integrity).toMatchObject({
      days: 28,
      invalidReferrals: 1,
      top5Share: 1,
    });
    expect(r.levels).toHaveLength(5);
  });

  it("tolerates an empty answer", () => {
    const r = toShadowReport({});
    expect(r.lastRun).toBeNull();
    expect(r.config.levels).toEqual([]);
    expect(r.reconciliation).toEqual({ ok: false, backlog: 0, problems: [] });
  });

  it("reads the report through app_founder_shadow_report, and null on a database without it", async () => {
    const { api, calls } = fakeClient([
      { data: SHADOW_REPORT_ROW },
      { error: missing("app_founder_shadow_report") },
    ]);
    expect((await api.founderShadowReport!())!.config.version).toBe(
      "pilot-v3.2",
    );
    expect(calls[0]).toEqual({
      fn: "app_founder_shadow_report",
      args: undefined,
    });
    expect(await api.founderShadowReport!()).toBeNull();
  });

  it("refuses a member: the error reaches the panel", async () => {
    const { api } = fakeClient([
      {
        error: {
          code: "P0001",
          message: "not_founder",
          details: "",
          hint: null,
        },
      },
    ]);
    await expect(api.founderShadowReport!()).rejects.toBeTruthy();
  });

  it("runs the engine and maps what it added", async () => {
    const { api, calls } = fakeClient([
      {
        data: {
          run: 3,
          config: "pilot-v3.1",
          views: 12,
          referral_milestones: 2,
          qualified: 1,
          more: false,
        },
      },
    ]);
    expect(await api.founderShadowRun!()).toEqual({
      views: 12,
      referralMilestones: 2,
      qualified: 1,
      more: false,
    });
    expect(calls[0].fn).toBe("app_founder_shadow_run");
  });

  it("surfaces a run refused while the switch is off", async () => {
    const { api } = fakeClient([
      {
        error: {
          code: "P0001",
          message: "not_available",
          details: "The shadow engine is switched off.",
          hint: null,
        },
      },
    ]);
    await expect(api.founderShadowRun!()).rejects.toBeTruthy();
  });
});

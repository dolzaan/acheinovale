import { describe, expect, it } from "vitest";
import { listingStatusTimeline, type TimelineListing } from "./status-timeline";

const created = new Date("2026-12-01T12:00:00Z");
const moderated = new Date("2026-12-02T12:00:00Z");
const edited = new Date("2026-12-10T12:00:00Z");

function listing(overrides: Partial<TimelineListing>): TimelineListing {
  return { status: "PENDING", createdAt: created, updatedAt: created, publishedAt: null, moderatedAt: null, moderationNote: null, ...overrides };
}

const states = (input: Partial<TimelineListing>) => listingStatusTimeline(listing(input)).steps.map(step => step.state);

describe("linha do tempo do anúncio", () => {
  it("anúncio novo aguardando moderação: enviado, em análise e o resto ainda por vir", () => {
    expect(states({ status: "PENDING" })).toEqual(["done", "current", "upcoming", "upcoming"]);
  });

  it("anúncio aprovado aparece como no ar, com a data da aprovação e da publicação", () => {
    const timeline = listingStatusTimeline(listing({ status: "ACTIVE", moderatedAt: moderated, publishedAt: moderated }));
    expect(timeline.steps.map(step => step.state)).toEqual(["done", "done", "done", "done"]);
    expect(timeline.steps[2].date).toEqual(moderated);
    expect(timeline.steps[3].date).toEqual(moderated);
  });

  it("anúncio rejeitado mostra a etapa de decisão com erro e a orientação da moderação", () => {
    const timeline = listingStatusTimeline(listing({ status: "REJECTED", moderatedAt: moderated, moderationNote: "Fotos borradas." }));
    expect(timeline.steps[2]).toMatchObject({ state: "error", detail: "Fotos borradas." });
    expect(timeline.steps[3].state).toBe("upcoming");
  });

  it("edição de um anúncio que já estava no ar vira nova análise, contando da data da edição", () => {
    const timeline = listingStatusTimeline(listing({ status: "PENDING", publishedAt: moderated, updatedAt: edited }));
    expect(timeline.headline).toMatch(/alterações/i);
    expect(timeline.steps[0].date).toEqual(edited);
    expect(timeline.steps[1].state).toBe("current");
  });

  it("pausa do próprio dono e pausa da moderação são diferenciadas", () => {
    const byOwner = listingStatusTimeline(listing({ status: "PAUSED", publishedAt: moderated }));
    const byModeration = listingStatusTimeline(listing({ status: "PAUSED", publishedAt: null, moderatedAt: edited }));
    expect(byOwner.steps[3].label).toBe("Pausado");
    expect(byModeration.steps[3].label).toBe("Pausado pela moderação");
    expect(byModeration.steps[3].state).toBe("paused");
  });
});

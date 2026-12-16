// Linha do tempo do anúncio para o anunciante, no estilo "pedido enviado → aprovado → saiu para entrega".
// Não há histórico gravado: as etapas são deduzidas do status atual e das datas do anúncio.

export type TimelineStepState = "done" | "current" | "upcoming" | "error" | "paused";

export type TimelineStep = {
  key: "sent" | "review" | "decision" | "live";
  label: string;
  state: TimelineStepState;
  date: Date | null;
  detail?: string;
};

export type TimelineListing = {
  status: "DRAFT" | "PENDING" | "ACTIVE" | "PAUSED" | "REJECTED" | "ARCHIVED";
  createdAt: Date;
  updatedAt: Date;
  publishedAt: Date | null;
  moderatedAt: Date | null;
  moderationNote: string | null;
};

export type StatusTimeline = {
  /** Frase curta que resume onde o anúncio está, para o topo do bloco. */
  headline: string;
  steps: TimelineStep[];
};

export function listingStatusTimeline(listing: TimelineListing): StatusTimeline {
  const { status, publishedAt, moderatedAt, moderationNote } = listing;
  // Já esteve no ar e voltou para análise por causa de uma edição.
  const reReview = status === "PENDING" && publishedAt !== null;

  const sent: TimelineStep = reReview
    ? { key: "sent", label: "Alterações enviadas", state: "done", date: listing.updatedAt }
    : status === "DRAFT"
      ? { key: "sent", label: "Rascunho", state: "current", date: listing.createdAt, detail: "Termine o cadastro para enviar o anúncio." }
      : { key: "sent", label: "Anúncio enviado", state: "done", date: listing.createdAt };

  const review: TimelineStep = status === "PENDING"
    ? { key: "review", label: "Em análise", state: "current", date: null, detail: "A moderação está conferindo as informações e as fotos." }
    : status === "DRAFT"
      ? { key: "review", label: "Em análise", state: "upcoming", date: null }
      : { key: "review", label: "Analisado", state: "done", date: null };

  let decision: TimelineStep;
  if (status === "REJECTED") {
    decision = { key: "decision", label: "Precisa de ajustes", state: "error", date: moderatedAt, detail: moderationNote ?? "Edite o anúncio e envie de novo para análise." };
  } else if (status === "PENDING" || status === "DRAFT") {
    decision = { key: "decision", label: "Aprovação", state: "upcoming", date: null };
  } else {
    decision = { key: "decision", label: "Aprovado", state: "done", date: moderatedAt };
  }

  let live: TimelineStep;
  if (status === "ACTIVE") {
    live = { key: "live", label: "No ar", state: "done", date: publishedAt, detail: "Visível para todos no site." };
  } else if (status === "PAUSED") {
    // Pausa da moderação zera publishedAt: só volta com nova aprovação.
    live = publishedAt
      ? { key: "live", label: "Pausado", state: "paused", date: null, detail: moderationNote ?? "Fora do site até você reativar." }
      : { key: "live", label: "Pausado pela moderação", state: "paused", date: moderatedAt, detail: moderationNote ?? "Fora do site até uma nova aprovação." };
  } else if (status === "ARCHIVED") {
    live = { key: "live", label: "Arquivado", state: "paused", date: null, detail: "Fora do site." };
  } else {
    live = { key: "live", label: reReview ? "De volta ao ar" : "No ar", state: "upcoming", date: null };
  }

  return { headline: headlineFor(status, reReview, publishedAt !== null), steps: [sent, review, decision, live] };
}

function headlineFor(status: TimelineListing["status"], reReview: boolean, wasPublished: boolean) {
  switch (status) {
    case "DRAFT": return "Rascunho ainda não enviado";
    case "PENDING": return reReview ? "Suas alterações estão em análise" : "Seu anúncio está em análise";
    case "REJECTED": return "Seu anúncio precisa de ajustes";
    case "ACTIVE": return "Seu anúncio está no ar";
    case "PAUSED": return wasPublished ? "Seu anúncio está pausado" : "Anúncio pausado pela moderação";
    case "ARCHIVED": return "Anúncio arquivado";
  }
}

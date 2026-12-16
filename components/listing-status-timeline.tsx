import { listingStatusTimeline, type TimelineListing, type TimelineStepState } from "@/lib/listings/status-timeline";

const stateText: Record<TimelineStepState, string> = {
  done: "concluído",
  current: "etapa atual",
  upcoming: "próxima etapa",
  error: "precisa de atenção",
  paused: "pausado",
};

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(value);
}

function StepIcon({ state }: { state: TimelineStepState }) {
  if (state === "done") return <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
  if (state === "error") return <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 4v5M8 11.6v.1" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>;
  if (state === "paused") return <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4.5v7M10 4.5v7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>;
  return null;
}

type Props = {
  listing: TimelineListing;
  /** "compact": faixa horizontal para a lista de anúncios; "full": vertical, com datas e detalhes. */
  variant?: "compact" | "full";
};

export function ListingStatusTimeline({ listing, variant = "compact" }: Props) {
  const { headline, steps } = listingStatusTimeline(listing);
  const highlighted = steps.find(step => step.state === "current" || step.state === "error" || step.state === "paused");

  return (
    <section className={`status-timeline status-timeline--${variant}`} aria-label="Andamento do anúncio">
      {variant === "full" ? <h2 className="status-timeline__headline">{headline}</h2> : null}
      <ol className="status-timeline__steps">
        {steps.map(step => (
          <li key={step.key} className={`status-timeline__step status-timeline__step--${step.state}`} aria-current={step.state === "current" ? "step" : undefined}>
            <span className="status-timeline__dot"><StepIcon state={step.state} /></span>
            <span className="status-timeline__body">
              <strong>{step.label}</strong>
              <span className="sr-only"> ({stateText[step.state]})</span>
              {step.date ? <time dateTime={step.date.toISOString()}>{formatDate(step.date)}</time> : null}
              {variant === "full" && step.detail ? <small>{step.detail}</small> : null}
            </span>
          </li>
        ))}
      </ol>
      {variant === "compact" && highlighted?.state === "current" && highlighted.detail ? <p className="status-timeline__hint">{highlighted.detail}</p> : null}
    </section>
  );
}

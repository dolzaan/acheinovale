import Link from "next/link";
import { Suspense } from "react";
import { getCitiesWithListings, getPropertyCityDirectory } from "@/lib/listings/public-cache";
import { propertyCatalogPath, type PurposeSlug } from "@/lib/listings/urls";

type Category = "imoveis" | "freteiros";
type Props = { category: Category; currentSlug?: string; purpose?: PurposeSlug };

// Fica no fim da página: com Suspense, o restante é enviado sem esperar esta consulta.
export function CityDiscovery(props: Props) {
  return <Suspense fallback={null}><CityDiscoveryLinks {...props} /></Suspense>;
}

async function CityDiscoveryLinks({ category, currentSlug, purpose }: Props) {
  if (category === "imoveis") {
    const cities = await getPropertyCityDirectory();
    const alternatives = cities
      .filter(city => city.slug !== currentSlug && (purpose === "aluguel" ? city.rentals > 0 : purpose === "venda" ? city.sales > 0 : city.rentals + city.sales > 0))
      .slice(0, 12);
    const heading = purpose === "aluguel" ? "Aluguel em outras cidades do Alto Vale" : purpose === "venda" ? "Imóveis à venda em outras cidades do Alto Vale" : "Explore imóveis em outras cidades";
    return (
      <section className="container" aria-label={heading} style={{ paddingBlock: "2rem" }}>
        <h2>{heading}</h2>
        <p>Encontre casas, apartamentos e outros imóveis na região.</p>
        <nav aria-label="Imóveis por cidade" style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", marginTop: "1rem" }}>
          {alternatives.flatMap(city => [
            ...(city.rentals > 0 && purpose !== "venda" ? [
              <Link prefetch={false} key={city.slug + "-aluguel"} href={propertyCatalogPath(city.slug, "aluguel")} className="button button--secondary">Aluguel em {city.name}</Link>
            ] : []),
            ...(city.sales > 0 && purpose !== "aluguel" ? [
              <Link prefetch={false} key={city.slug + "-venda"} href={propertyCatalogPath(city.slug, "venda")} className="button button--secondary">Imóveis à venda em {city.name}</Link>
            ] : []),
          ])}
          <Link prefetch={false} href="/cidades" className="button button--secondary">Ver todas as cidades</Link>
        </nav>
      </section>
    );
  }
  const cities = await getCitiesWithListings(category);
  const alternatives = cities.filter(city => city.slug !== currentSlug).slice(0, 12);
  if (!alternatives.length) return null;
  return (
    <section className="container" aria-label="Freteiros em outras cidades" style={{ paddingBlock: "2rem" }}>
      <h2>Encontre freteiros em outras cidades</h2>
      <p>Veja anúncios publicados em outras cidades do Alto Vale do Itajaí.</p>
      <nav aria-label="Outras cidades com anúncios" style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem", marginTop: "1rem" }}>
        {alternatives.map(city => (
          <Link prefetch={false} key={city.slug} href={`/${city.slug}/freteiros`} className="button button--secondary">{city.name}</Link>
        ))}
      </nav>
    </section>
  );
}

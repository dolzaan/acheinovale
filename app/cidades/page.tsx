import type { Metadata } from "next";
import Link from "next/link";
import { Header } from "@/components/header";
import { SiteFooter } from "@/components/footer";
import { MobileNav } from "@/components/mobile-nav";
import { getPropertyCityDirectory } from "@/lib/listings/public-cache";
import { propertyCatalogPath } from "@/lib/listings/urls";
import { SITE_URL } from "@/lib/site";
import { formatCount } from "@/lib/format";
import { jsonLd } from "@/lib/seo/json-ld";
import { catalogBreadcrumbs } from "@/lib/listings/catalog-pages";

export const dynamic = "force-dynamic";

const title = "Aluguel e venda de imóveis por cidade no Alto Vale | Achei no Vale";
const description = "Consulte as cidades atendidas pelo Achei no Vale, veja imóveis para alugar e comprar no Alto Vale do Itajaí, em Santa Catarina, ou crie alertas de novos anúncios.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${SITE_URL}/cidades` },
  openGraph: { title, description, url: `${SITE_URL}/cidades`, type: "website" },
};

export default async function CitiesPage() {
  const cities = await getPropertyCityDirectory();
  const breadcrumbs = catalogBreadcrumbs([{ name: "Imóveis por cidade", path: "/cidades" }]);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbs) }} />
      <Header />
      <main id="conteudo" className="catalog-page">
        <div className="container catalog-container">
          <div className="catalog-heading">
            <div>
              <h1>Aluguel e venda de imóveis por cidade</h1>
              <p>Explore casas, apartamentos e outros imóveis no Alto Vale do Itajaí. Escolha uma cidade para consultar os anúncios ou receber alertas.</p>
            </div>
            <Link prefetch={false} href="/imoveis?regiao=1" className="button button--primary">Ver imóveis na região</Link>
          </div>
          {cities.length ? (
            <div className="property-grid catalog-grid">
              {cities.map(city => (
                <article className="property-card" key={city.slug}>
                  <div className="property-card__body">
                    <h2><Link prefetch={false} href={propertyCatalogPath(city.slug)}>{city.name}, {city.stateCode}</Link></h2>
                    <p>{city.rentals + city.sales > 0 ? formatCount(city.rentals + city.sales, "imóvel anunciado", "imóveis anunciados") : "Ainda sem anúncios ativos"}</p>
                    <Link prefetch={false} className="button button--secondary" href={propertyCatalogPath(city.slug, "aluguel")}>
                      {city.rentals ? `Aluguel em ${city.name} (${city.rentals})` : `Criar alerta de aluguel em ${city.name}`}
                    </Link>
                    <Link prefetch={false} className="button button--secondary" href={propertyCatalogPath(city.slug, "venda")}>
                      {city.sales ? `Imóveis à venda em ${city.name} (${city.sales})` : `Criar alerta de venda em ${city.name}`}
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          ) : <p>Não foi possível listar as cidades agora. <Link prefetch={false} href="/imoveis?regiao=1">Consulte os imóveis da região.</Link></p>}
        </div>
      </main>
      <SiteFooter />
      <MobileNav />
    </>
  );
}

import { unstable_cache } from "next/cache";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import Script from "next/script";
import { redirect } from "next/navigation";
import Form from "next/form";
import type { Prisma, PropertyType } from "@prisma/client";
import { CityDiscovery } from "@/components/city-discovery";
import { Header } from "@/components/header";
import { MobileNav } from "@/components/mobile-nav";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { PropertyLocationFilter } from "@/components/property-location-filter";
import { SaveSearchForm } from "@/components/save-search-form";
import { SavedCityLink } from "@/components/saved-city-link";
import { AutoSubmitSelect } from "@/components/auto-submit-select";
import { BathIcon, BedIcon, FilterIcon, HomeIcon, PinIcon, SearchIcon } from "@/components/icons";
import { prisma } from "@/lib/db";
import { getActiveLocations, getPublicPropertiesCount, getPublicPropertiesPage, propertyCardSelect } from "@/lib/listings/public-cache";
import { resolveRequestCity } from "@/lib/location/selected-city";
import { propertyUrl } from "@/lib/listings/urls";
import { parsePropertySearch } from "@/lib/search/property-search";
import { propertyImagePublicUrl } from "@/lib/supabase/storage";
import { SITE_URL } from "@/lib/site";
import { formatArea, formatCount, formatNumber } from "@/lib/format";
import { jsonLd } from "@/lib/seo/json-ld";

type SearchParams = {
  q?: string;
  finalidade?: string;
  tipo?: string;
  cidade?: string;
  bairro?: string;
  precoMin?: string;
  precoMax?: string;
  quartos?: string;
  banheiros?: string;
  vagas?: string;
  areaMin?: string;
  pets?: string;
  mobiliado?: string;
  ordem?: string;
  pagina?: string;
  regiao?: string;
  alerta?: string;
};

type Props = { searchParams: Promise<SearchParams>; prettyPath?: boolean };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const params = await searchParams;
  const city = await resolveRequestCity(params.cidade);
  // Com ?cidade= a página redireciona para o caminho da cidade, que tem metadados próprios.
  const regional = params.regiao === "1";
  const title = regional ? "Imóveis em toda a região | AcheiNoVale" : `Imóveis em ${city.name} | AcheiNoVale`;
  const description = regional
    ? "Busque casas, apartamentos e terrenos anunciados nas cidades atendidas pelo Achei no Vale."
    : `Casas, apartamentos e terrenos para venda ou aluguel em ${city.name} e região.`;
  const canonical = `${SITE_URL}/imoveis`;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { title, description, url: canonical },
  };
}

type RankedPropertyRow = {
  id: string;
  relevancia: number;
  total_resultados: bigint;
};

const propertyTypes: Array<{ value: PropertyType; label: string }> = [
  { value: "HOUSE", label: "Casa" },
  { value: "APARTMENT", label: "Apartamento" },
  { value: "STUDIO", label: "Kitnet / Studio" },
  { value: "LAND", label: "Terreno" },
  { value: "COMMERCIAL_ROOM", label: "Sala comercial" },
  { value: "WAREHOUSE", label: "Galpão" },
  { value: "OTHER", label: "Outro" },
];

const validPropertyTypes = new Set<PropertyType>(propertyTypes.map(({ value }) => value));
const propertyTypeLabels = new Map<PropertyType, string>(propertyTypes.map(({ value, label }) => [value, label]));
const PROPERTY_PAGE_SIZE = 24;
const MAX_RANKED_SEARCH_RESULTS = 200;
const REGION_SUGGESTION_THRESHOLD = 12;

function parseNatural(value: string | undefined, maximum: number) {
  if (!value) return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= maximum ? parsed : undefined;
}

function parseMoney(value: string | undefined) {
  if (!value) return undefined;
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100_000_000
    ? Math.round(parsed * 100)
    : undefined;
}

function buildFilterUrl(params: SearchParams, changes: Partial<SearchParams>) {
  const next = new URLSearchParams();
  const merged = { ...params, ...changes };
  if (merged.regiao === "1") delete merged.cidade;
  if (!Object.prototype.hasOwnProperty.call(changes, "pagina")) delete merged.pagina;
  delete merged.alerta;
  if (merged.ordem === "recentes") delete merged.ordem;
  Object.entries(merged).forEach(([key, value]) => {
    if (value) next.set(key, value);
  });
  const citySlug = next.get("cidade");
  next.delete("cidade");
  let destination = citySlug ? `/${encodeURIComponent(citySlug)}/imoveis` : "/imoveis";
  // Cidade + finalidade (+ bairro) viram caminho próprio, indexável:
  // /rio-do-sul/imoveis/aluguel/centro. Os demais filtros seguem na query.
  const purposeSlug = next.get("finalidade");
  if (citySlug && (purposeSlug === "aluguel" || purposeSlug === "venda")) {
    const neighborhoodSlug = next.get("bairro");
    destination = `${destination}/${purposeSlug}${neighborhoodSlug ? `/${encodeURIComponent(neighborhoodSlug)}` : ""}`;
    next.delete("finalidade");
    next.delete("bairro");
  }
  const query = next.toString();
  return query ? `${destination}?${query}` : destination;
}

function formatPrice(priceCents: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(priceCents / 100);
}

export default async function PropertiesPage({ searchParams, prettyPath = false }: Props) {
  const params = await searchParams;
  const regional = params.regiao === "1";
  const [requestedCity, cities] = await Promise.all([
    resolveRequestCity(params.cidade),
    getActiveLocations(),
  ]);
  // Só vai para /{cidade}/imoveis se a cidade existir: uma cidade salva que foi
  // desativada mostra a cidade padrão aqui em vez de um 404.
  if (!prettyPath && params.cidade && (regional || requestedCity.slug === params.cidade)) redirect(buildFilterUrl(params, {}));
  const requestedPage = Math.max(1, parseNatural(params.pagina, 10_000) ?? 1);
  const resultOffset = (requestedPage - 1) * PROPERTY_PAGE_SIZE;
  const query = params.q?.trim().slice(0, 80) || "";
  const selectedCity = regional ? undefined : cities.find(city => city.slug === requestedCity.slug)
    ?? cities.find(city => city.slug === "rio-do-sul");
  const neighborhoods = selectedCity?.neighborhoods ?? cities.flatMap(city => city.neighborhoods);
  const selectedNeighborhood = selectedCity && params.bairro
    ? selectedCity.neighborhoods.find(neighborhood => neighborhood.slug === params.bairro)
    : undefined;
  const searchIntent = parsePropertySearch(query, neighborhoods);
  const explicitPurpose = params.finalidade === "aluguel" ? "RENT" : params.finalidade === "venda" ? "SALE" : undefined;
  const explicitType = validPropertyTypes.has(params.tipo as PropertyType) ? params.tipo as PropertyType : undefined;
  const purpose = explicitPurpose || searchIntent.purpose;
  const type = explicitType || searchIntent.type;
  const explicitMinimumPrice = parseMoney(params.precoMin);
  const explicitMaximumPrice = parseMoney(params.precoMax);
  const minimumPrice = explicitMinimumPrice ?? searchIntent.minimumPriceCents;
  const maximumPrice = explicitMaximumPrice ?? searchIntent.maximumPriceCents;
  const explicitMinimumBedrooms = parseNatural(params.quartos, 30);
  const minimumBedrooms = explicitMinimumBedrooms ?? searchIntent.minimumBedrooms;
  const explicitMinimumBathrooms = parseNatural(params.banheiros, 30);
  const minimumBathrooms = explicitMinimumBathrooms ?? searchIntent.minimumBathrooms;
  const explicitMinimumParkingSpots = parseNatural(params.vagas, 30);
  const minimumParkingSpots = explicitMinimumParkingSpots ?? searchIntent.minimumParkingSpots;
  const explicitMinimumArea = parseNatural(params.areaMin, 100_000);
  const minimumArea = explicitMinimumArea ?? searchIntent.minimumAreaM2;
  const acceptsPets = params.pets === "1" || searchIntent.acceptsPets === true;
  const furnished = params.mobiliado === "1" || searchIntent.furnished === true;
  const explicitNeighborhoodId = selectedNeighborhood?.id;
  const neighborhoodId = explicitNeighborhoodId || (!regional ? searchIntent.neighborhoodIds.at(0) : undefined);
  const order = params.ordem === "preco-menor" || params.ordem === "preco-maior" ? params.ordem : "recentes";
  const priceFilter = minimumPrice !== undefined || maximumPrice !== undefined
    ? { ...(minimumPrice !== undefined ? { gte: minimumPrice } : {}), ...(maximumPrice !== undefined ? { lte: maximumPrice } : {}) }
    : undefined;
  const where: Prisma.PropertyWhereInput = {
    status: "ACTIVE",
    ...(selectedCity ? { cityId: selectedCity.id } : { city: { isActive: true } }),
    ...(purpose ? { purpose } : {}),
    ...(type ? { type } : {}),
    ...(selectedNeighborhood
      ? { neighborhoodId: selectedNeighborhood.id }
      : searchIntent.neighborhoodIds.length
        ? { neighborhoodId: { in: searchIntent.neighborhoodIds } }
        : {}),
    ...(priceFilter ? { priceCents: priceFilter } : {}),
    ...(minimumBedrooms !== undefined ? { bedrooms: { gte: minimumBedrooms } } : {}),
    ...(minimumBathrooms !== undefined ? { bathrooms: { gte: minimumBathrooms } } : {}),
    ...(minimumParkingSpots !== undefined ? { parkingSpots: { gte: minimumParkingSpots } } : {}),
    ...(minimumArea !== undefined ? { areaM2: { gte: minimumArea } } : {}),
    ...(acceptsPets ? { acceptsPets: true } : {}),
    ...(furnished ? { furnished: true } : {}),
  };
  const orderBy: Prisma.PropertyOrderByWithRelationInput[] = order === "preco-menor"
    ? [{ priceCents: "asc" }, { createdAt: "desc" }]
    : order === "preco-maior"
      ? [{ priceCents: "desc" }, { createdAt: "desc" }]
      : [{ publishedAt: "desc" }, { createdAt: "desc" }];
  // Na página da cidade, conta os imóveis com os mesmos filtros nas outras cidades para
  // sugerir a busca regional. Bairro é da cidade atual, então nesse caso não há o que sugerir.
  const suggestsRegion = Boolean(selectedCity && !regional && requestedPage === 1
    && !selectedNeighborhood && !searchIntent.neighborhoodIds.length);
  const getRegionalTotal = (): Promise<number | null> => !suggestsRegion
    ? Promise.resolve(null)
    : query
      ? cachedRankedSearch(searchIntent.freeTerms.join(" "), null, purpose ?? null, type ?? null, null, minimumPrice ?? null, maximumPrice ?? null, minimumBedrooms ?? null, minimumBathrooms ?? null, minimumParkingSpots ?? null, minimumArea ?? null, acceptsPets ? true : null, furnished ? true : null, 1).then(rows => Number(rows[0]?.total_resultados ?? 0)).catch(() => null)
      : getPublicPropertiesCount({ ...where, cityId: undefined, city: { isActive: true } }).catch(() => null);
  const [properties, resultCount] = query
    ? await (async () => {
      const rankedRows = await cachedRankedSearch(searchIntent.freeTerms.join(" "), selectedCity?.id ?? null, purpose ?? null, type ?? null, neighborhoodId ?? null, minimumPrice ?? null, maximumPrice ?? null, minimumBedrooms ?? null, minimumBathrooms ?? null, minimumParkingSpots ?? null, minimumArea ?? null, acceptsPets ? true : null, furnished ? true : null, MAX_RANKED_SEARCH_RESULTS);
      let orderedIds = rankedRows.map(row => row.id);
      if (order === "preco-menor" || order === "preco-maior") {
        // Para ordenar por preço basta preço e data de todos; os cards completos vêm só da página atual.
        const sortRows = orderedIds.length
          ? await prisma.property.findMany({ where: { id: { in: orderedIds } }, select: { id: true, priceCents: true, createdAt: true } })
          : [];
        const direction = order === "preco-menor" ? 1 : -1;
        sortRows.sort((first, second) => direction * (first.priceCents - second.priceCents) || second.createdAt.getTime() - first.createdAt.getTime());
        orderedIds = sortRows.map(row => row.id);
      }
      const pageIds = orderedIds.slice(resultOffset, resultOffset + PROPERTY_PAGE_SIZE);
      const pagePosition = new Map(pageIds.map((id, index) => [id, index]));
      const items = pageIds.length
        ? await prisma.property.findMany({ where: { id: { in: pageIds } }, select: propertyCardSelect })
        : [];
      items.sort((first, second) => (pagePosition.get(first.id) ?? 0) - (pagePosition.get(second.id) ?? 0));

      return [items, Number(rankedRows[0]?.total_resultados ?? 0)] as const;
    })()
    : await getPublicPropertiesPage(where, orderBy, resultOffset, PROPERTY_PAGE_SIZE);
  const regionalTotal = resultCount < REGION_SUGGESTION_THRESHOLD ? await getRegionalTotal() : null;
  // Só quando a cidade tem poucos resultados: com a página cheia, o aviso só atrapalha.
  const otherCitiesCount = regionalTotal !== null && resultCount < REGION_SUGGESTION_THRESHOLD
    ? Math.max(0, regionalTotal - resultCount)
    : 0;
  const advancedFilterCount = [
    explicitType,
    selectedNeighborhood,
    explicitMinimumPrice !== undefined,
    explicitMaximumPrice !== undefined,
    explicitMinimumBedrooms !== undefined,
    explicitMinimumBathrooms !== undefined,
    explicitMinimumParkingSpots !== undefined,
    explicitMinimumArea !== undefined,
    params.pets === "1",
    params.mobiliado === "1",
  ].filter(Boolean).length;
  const hasFilters = Boolean(query || purpose || advancedFilterCount || order !== "recentes");
  const browsableResultCount = query ? Math.min(resultCount, MAX_RANKED_SEARCH_RESULTS) : resultCount;
  const totalPages = Math.max(1, Math.ceil(browsableResultCount / PROPERTY_PAGE_SIZE));
  if (requestedPage > totalPages) {
    redirect(buildFilterUrl(params, { pagina: totalPages === 1 ? undefined : String(totalPages) }));
  }
  const firstVisibleResult = properties.length ? resultOffset + 1 : 0;
  const lastVisibleResult = resultOffset + properties.length;
  const sortFields = [
    ["q", query],
    ["regiao", regional ? "1" : undefined],
    ["cidade", regional ? undefined : selectedCity?.slug],
    ["finalidade", params.finalidade],
    ["tipo", explicitType],
    ["bairro", selectedNeighborhood?.slug],
    ["precoMin", explicitMinimumPrice !== undefined ? String(explicitMinimumPrice / 100) : undefined],
    ["precoMax", explicitMaximumPrice !== undefined ? String(explicitMaximumPrice / 100) : undefined],
    ["quartos", explicitMinimumBedrooms !== undefined ? String(explicitMinimumBedrooms) : undefined],
    ["banheiros", explicitMinimumBathrooms !== undefined ? String(explicitMinimumBathrooms) : undefined],
    ["vagas", explicitMinimumParkingSpots !== undefined ? String(explicitMinimumParkingSpots) : undefined],
    ["areaMin", explicitMinimumArea !== undefined ? String(explicitMinimumArea) : undefined],
    ["pets", params.pets === "1" ? "1" : undefined],
    ["mobiliado", params.mobiliado === "1" ? "1" : undefined],
  ].filter((field): field is [string, string] => Boolean(field[1]));
  const selectedCityName = regional ? "Alto Vale" : selectedCity?.name ?? "todas as cidades";
  const clearFiltersHref = selectedCity ? `/${selectedCity.slug}/imoveis` : "/imoveis";
  const catalogAction = "/imoveis";
  // A troca entre cidade e região mantém os filtros; o bairro só vale dentro da cidade.
  const regionalHref = buildFilterUrl(params, { regiao: "1", bairro: undefined });
  // Na busca regional a página não lê o cookie da cidade (fica no cache da CDN), então não sabe
  // qual é a cidade do visitante: o link vai para /imoveis com os filtros e o proxy.ts leva
  // para a cidade salva.
  const cityScopeHref = regional ? buildFilterUrl(params, { regiao: undefined }) : buildFilterUrl(params, {});
  const cityScopeLabel = selectedCity ? `Só em ${selectedCity.name}` : "Só na minha cidade";
  const purposePhrase = purpose === "RENT" ? "para alugar" : purpose === "SALE" ? "à venda" : "";
  const catalogTitle = selectedNeighborhood && selectedCity
    ? `Imóveis ${purposePhrase ? `${purposePhrase} ` : ""}no bairro ${selectedNeighborhood.name}, ${selectedCity.name}`
    : regional && purpose === "RENT"
    ? "Imóveis para alugar no Alto Vale"
    : regional && purpose === "SALE"
      ? "Imóveis à venda no Alto Vale"
      : purpose === "RENT" && selectedCity
        ? `Imóveis para alugar em ${selectedCity.name}`
        : purpose === "SALE" && selectedCity
          ? `Imóveis à venda em ${selectedCity.name}`
          : regional ? "Imóveis no Alto Vale" : "Imóveis";
  const catalogDescription = selectedNeighborhood && selectedCity
    ? `Veja casas, apartamentos e outros imóveis ${purposePhrase || "para comprar ou alugar"} no bairro ${selectedNeighborhood.name}, em ${selectedCity.name}. Compare preços e fale diretamente com o anunciante.`
    : regional
    ? "Encontre casas, apartamentos e terrenos anunciados em todas as cidades atendidas pelo Achei no Vale."
    : purpose === "RENT" && selectedCity
      ? `Encontre casas, apartamentos e outros imóveis para alugar em ${selectedCity.name}. Compare preços, bairros e fale diretamente com o anunciante.`
      : purpose === "SALE" && selectedCity
        ? `Encontre casas, apartamentos e terrenos à venda em ${selectedCity.name}, publicados por pessoas da região.`
        : "Encontre casas, apartamentos e terrenos publicados por pessoas da região.";
  // Texto de apoio só nas páginas indexáveis de cidade + finalidade (+ bairro), sem outros filtros.
  const showSeoCopy = Boolean(selectedCity && explicitPurpose && requestedPage === 1 && !query && advancedFilterCount === (selectedNeighborhood ? 1 : 0));
  const seoPlace = selectedNeighborhood && selectedCity ? `no bairro ${selectedNeighborhood.name}, em ${selectedCity.name}` : `em ${selectedCity?.name ?? ""}`;
  const saveSearchCriteria = {
    cidade: regional ? undefined : selectedCity?.slug,
    bairro: selectedNeighborhood?.slug,
    finalidade: purpose === "RENT" ? "aluguel" : purpose === "SALE" ? "venda" : undefined,
    tipo: type,
    precoMin: minimumPrice !== undefined ? String(minimumPrice / 100) : undefined,
    precoMax: maximumPrice !== undefined ? String(maximumPrice / 100) : undefined,
    quartos: minimumBedrooms !== undefined ? String(minimumBedrooms) : undefined,
  };
  const itemListStructuredData = properties.length
    ? {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: catalogTitle,
      numberOfItems: resultCount,
      itemListElement: properties.map((property, index) => ({
        "@type": "ListItem",
        position: resultOffset + index + 1,
        name: property.title,
        url: `${SITE_URL}${propertyUrl(property)}`,
      })),
    }
    : null;

  return <>{itemListStructuredData ? <Script id={`property-catalog-${selectedCity?.slug ?? "all"}-${purpose ?? "all"}-${requestedPage}`} type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(itemListStructuredData) }} /> : null}<Header citySlug={selectedCity?.slug}/><main id="conteudo" className="catalog-page"><div className="container catalog-container">
    <div className="catalog-heading"><div><h1>{catalogTitle}</h1><p>{catalogDescription}</p></div><Link prefetch={false} className="button button--primary" href="/publicar/imovel">Anunciar imóvel</Link></div>
    <nav className="catalog-scope" aria-label="Onde buscar">
      {regional
        ? <SavedCityLink href={cityScopeHref}><PinIcon size={15}/>{cityScopeLabel}</SavedCityLink>
        : <Link prefetch={false} className="is-active" aria-current="page" href={cityScopeHref}><PinIcon size={15}/>{cityScopeLabel}</Link>}
      <Link prefetch={false} className={regional ? "is-active" : ""} aria-current={regional ? "page" : undefined} href={regionalHref}>Toda a região</Link>
    </nav>
    <Form className="catalog-filter catalog-filter--properties" action="/imoveis">
      {regional ? <input type="hidden" name="regiao" value="1" /> : null}
      <label className="catalog-filter__search"><SearchIcon size={19}/><input type="search" name="q" autoComplete="off" defaultValue={query} placeholder="Bairro, imóvel ou característica…" aria-label="Buscar imóveis"/></label>
      <select name="finalidade" defaultValue={params.finalidade || ""} aria-label="Finalidade"><option value="">Comprar ou alugar</option><option value="venda">Comprar</option><option value="aluguel">Alugar</option></select>
      <details className="catalog-more-filters">
        <summary><FilterIcon/><span>Mais filtros</span>{advancedFilterCount > 0 ? <b>{advancedFilterCount}</b> : null}</summary>
        <div className="catalog-more-filters__panel">
          {!regional ? <PropertyLocationFilter cities={cities.map(city => ({ id: city.id, name: city.name, slug: city.slug, stateCode: city.stateCode, neighborhoods: city.neighborhoods.map(neighborhood => ({ id: neighborhood.id, name: neighborhood.name, slug: neighborhood.slug })) }))} defaultCity={selectedCity?.slug} defaultNeighborhood={selectedNeighborhood?.slug}/> : <p className="catalog-location-filter__heading">A busca inclui todas as cidades ativas do Achei no Vale.</p>}
          <div className="catalog-filter-section catalog-filter-section--wide"><strong>Faixa de preço</strong><div className="catalog-filter__pair"><label><span>Valor mínimo</span><div className="catalog-money-input"><small>R$</small><input name="precoMin" type="number" min="0" step="100" defaultValue={minimumPrice !== undefined ? minimumPrice / 100 : ""} placeholder="0"/></div></label><label><span>Valor máximo</span><div className="catalog-money-input"><small>R$</small><input name="precoMax" type="number" min="0" step="100" defaultValue={maximumPrice !== undefined ? maximumPrice / 100 : ""} placeholder="Sem limite"/></div></label></div></div>
          <label className="catalog-filter-section"><strong>Tipo de imóvel</strong><select name="tipo" defaultValue={explicitType || ""}><option value="">Todos os tipos</option>{propertyTypes.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
          <label className="catalog-filter-section"><strong>Quartos</strong><select name="quartos" defaultValue={explicitMinimumBedrooms ?? ""}><option value="">Qualquer</option><option value="1">1 ou mais</option><option value="2">2 ou mais</option><option value="3">3 ou mais</option><option value="4">4 ou mais</option></select></label>
          <label className="catalog-filter-section"><strong>Banheiros</strong><select name="banheiros" defaultValue={minimumBathrooms ?? ""}><option value="">Qualquer</option><option value="1">1 ou mais</option><option value="2">2 ou mais</option><option value="3">3 ou mais</option><option value="4">4 ou mais</option></select></label>
          <label className="catalog-filter-section"><strong>Vagas</strong><select name="vagas" defaultValue={minimumParkingSpots ?? ""}><option value="">Qualquer</option><option value="1">1 ou mais</option><option value="2">2 ou mais</option><option value="3">3 ou mais</option><option value="4">4 ou mais</option></select></label>
          <label className="catalog-filter-section"><strong>Área mínima</strong><div className="catalog-area-input"><input name="areaMin" type="number" min="0" step="1" defaultValue={minimumArea ?? ""} placeholder="Ex: 80"/><small>m²</small></div></label>
          <div className="catalog-filter-section catalog-filter-section--checks"><strong>Comodidades</strong><label><input type="checkbox" name="pets" value="1" defaultChecked={acceptsPets}/><span>Aceita pets</span></label><label><input type="checkbox" name="mobiliado" value="1" defaultChecked={furnished}/><span>Mobiliado</span></label></div>
          <div className="catalog-filter-actions">{hasFilters ? <Link prefetch={false} href={clearFiltersHref}>Limpar tudo</Link> : <span/>}<PendingSubmitButton className="button button--primary" pendingText="Aplicando filtros…" navigation>Mostrar resultados</PendingSubmitButton></div>
        </div>
      </details>
      <PendingSubmitButton className="button button--primary catalog-search-button" pendingText="Buscando…" navigation>Buscar</PendingSubmitButton>
      <input type="hidden" name="ordem" value={order}/>
    </Form>
    <nav className="catalog-quick-filters" aria-label="Filtros rápidos">
      <Link prefetch={false} className={explicitPurpose === "SALE" ? "is-active" : ""} href={buildFilterUrl(params, { finalidade: explicitPurpose === "SALE" ? undefined : "venda" })}>Comprar</Link>
      <Link prefetch={false} className={explicitPurpose === "RENT" ? "is-active" : ""} href={buildFilterUrl(params, { finalidade: explicitPurpose === "RENT" ? undefined : "aluguel" })}>Alugar</Link>
      <Link prefetch={false} className={explicitMinimumBedrooms === 2 ? "is-active" : ""} href={buildFilterUrl(params, { quartos: explicitMinimumBedrooms === 2 ? undefined : "2" })}>2+ quartos</Link>
      <Link prefetch={false} className={explicitMinimumBedrooms === 3 ? "is-active" : ""} href={buildFilterUrl(params, { quartos: explicitMinimumBedrooms === 3 ? undefined : "3" })}>3+ quartos</Link>
      <Link prefetch={false} className={params.pets === "1" ? "is-active" : ""} href={buildFilterUrl(params, { pets: params.pets === "1" ? undefined : "1" })}>Aceita pets</Link>
      <Link prefetch={false} className={params.mobiliado === "1" ? "is-active" : ""} href={buildFilterUrl(params, { mobiliado: params.mobiliado === "1" ? undefined : "1" })}>Mobiliado</Link>
    </nav>
    <div className="catalog-results-bar"><p><strong>{formatNumber(resultCount)}</strong> {resultCount === 1 ? "imóvel encontrado" : "imóveis encontrados"}{properties.length ? <small> · exibindo {firstVisibleResult}–{lastVisibleResult}</small> : null}</p><Form action={catalogAction}>{sortFields.map(([name, value]) => <input key={name} type="hidden" name={name} value={value}/>) }<label><span>Ordenar por</span><AutoSubmitSelect name="ordem" defaultValue={order}><option value="recentes">Mais recentes</option><option value="preco-menor">Menor preço</option><option value="preco-maior">Maior preço</option></AutoSubmitSelect></label><noscript><button type="submit">Ordenar</button></noscript></Form></div>
    {otherCitiesCount > 0 ? <p className="catalog-region-hint" role="status"><span>{`Há ${resultCount ? "mais " : ""}${otherCitiesCount === 1 ? "1 imóvel" : `${formatNumber(otherCitiesCount)} imóveis`}`} {hasFilters ? "com estes filtros " : ""}em outras cidades do Alto Vale.</span><Link prefetch={false} className="button button--secondary" href={regionalHref}>Ver em toda a região</Link></p> : null}
    {properties.length ? <SaveSearchForm criteria={saveSearchCriteria} backPath={buildFilterUrl(params, {})} status={params.alerta} /> : null}
    {properties.length ? <div className="property-grid catalog-grid">{properties.map(property => <article className="property-card" key={property.id}><Link prefetch={false} className={property.images[0] ? "catalog-property-image" : "catalog-image-placeholder"} href={propertyUrl(property)} aria-label={`Ver ${property.title}`}>{property.images[0] ? <Image src={propertyImagePublicUrl(property.images[0].storageKey)} alt={property.images[0].altText || property.title} fill sizes="(max-width: 680px) 100vw, (max-width: 1000px) 50vw, 33vw" /> : <><HomeIcon size={42}/><span>Ver imóvel</span></>}</Link><div className="property-card__body"><span className="property-card__purpose">{property.purpose === "RENT" ? "Aluguel" : "Venda"} · {propertyTypeLabels.get(property.type)}</span><span className="property-card__location"><PinIcon size={15}/>{property.neighborhood.name}, {property.city.name}</span><h3><Link prefetch={false} href={propertyUrl(property)}>{property.title}</Link></h3><div className="property-card__features">{property.bedrooms !== null ? <span><BedIcon/>{formatCount(property.bedrooms, "quarto", "quartos")}</span> : null}{property.bathrooms !== null ? <span><BathIcon/>{property.bathrooms} banh.</span> : null}{property.areaM2 ? <span>{formatArea(property.areaM2)}</span> : null}</div><div className="property-card__price"><strong>{formatPrice(property.priceCents)}</strong><span>{property.purpose === "RENT" ? "/mês" : ""}</span></div><Link prefetch={false} className="button button--primary property-card__cta" href={propertyUrl(property)} aria-label={`Ver imóvel: ${property.title}`}>Ver imóvel</Link><small className="catalog-code">{property.publicCode.toUpperCase()}</small></div></article>)}</div> : <div className="empty-state catalog-empty"><strong>{hasFilters ? "Nenhum imóvel com estes filtros." : `Ainda não há imóveis anunciados ${regional ? "na região" : `em ${selectedCityName}`}.`}</strong><p>{hasFilters ? "Remova alguns filtros ou deixe um alerta: avisamos por e-mail quando aparecer um imóvel assim." : "Deixe um alerta e avisamos por e-mail assim que um imóvel for anunciado."}</p>{hasFilters ? <Link prefetch={false} className="button button--secondary" href={clearFiltersHref}>Limpar filtros</Link> : null}<SaveSearchForm criteria={saveSearchCriteria} backPath={buildFilterUrl(params, {})} status={params.alerta} open /></div>}
    {properties.length && totalPages > 1 ? <nav className="catalog-pagination" aria-label="Paginação dos imóveis">
      {requestedPage > 1 ? <Link prefetch={false} href={buildFilterUrl(params, { pagina: requestedPage === 2 ? undefined : String(requestedPage - 1) })}>← Anterior</Link> : <span aria-disabled="true">← Anterior</span>}
      <strong>Página {requestedPage} de {totalPages}</strong>
      {requestedPage < totalPages ? <Link prefetch={false} href={buildFilterUrl(params, { pagina: String(requestedPage + 1) })}>Próxima →</Link> : <span aria-disabled="true">Próxima →</span>}
    </nav> : null}
    {showSeoCopy ? <section className="catalog-seo-copy" aria-labelledby="catalog-seo-guide">
      <h2 id="catalog-seo-guide">{purpose === "RENT" ? "Aluguel" : "Compra"} de imóveis {seoPlace}</h2>
      <p>{resultCount > 0 ? `Atualmente há ${formatCount(resultCount, "imóvel", "imóveis")} ${purpose === "RENT" ? "para alugar" : "à venda"} ${seoPlace}.` : `Ainda não há anúncios ${purpose === "RENT" ? "de aluguel" : "de venda"} ${seoPlace}. Crie um alerta para receber novos imóveis por e-mail.`}</p>
      <p>Compare casas, apartamentos, kitnets e outros imóveis {purpose === "RENT" ? "disponíveis para aluguel" : "à venda"} {seoPlace}. Os anúncios reúnem preço, fotos, características e localização para facilitar sua busca.</p>
      <p>Ao encontrar uma opção interessante, você pode falar diretamente com o anunciante pelo WhatsApp. Antes de negociar ou fazer pagamentos, confira os dados do imóvel e siga as orientações de segurança do Achei no Vale.</p>
    </section> : null}
    <CityDiscovery category="imoveis" currentSlug={selectedCity?.slug} purpose={explicitPurpose === "RENT" ? "aluguel" : explicitPurpose === "SALE" ? "venda" : undefined} />
  </div></main><MobileNav citySlug={selectedCity?.slug}/></>;
}

const cachedRankedSearch = unstable_cache(async (...values: (string | number | boolean | null)[]) => {
  const rows = await prisma.$queryRaw<RankedPropertyRow[]>`
        SELECT id, relevancia, total_resultados
        FROM private.buscar_imoveis(
          ${values[0]}::text,
          ${values[1]}::text,
          ${values[2]}::text,
          ${values[3]}::text,
          ${values[4]}::text,
          ${values[5]}::integer,
          ${values[6]}::integer,
          ${values[7]}::integer,
          ${values[8]}::integer,
          ${values[9]}::integer,
          ${values[10]}::numeric,
          ${values[11]}::boolean,
          ${values[12]}::boolean,
          ${values[13]}::integer
        )
      `;
  return rows.map(row => ({ id: row.id, relevancia: Number(row.relevancia), total_resultados: Number(row.total_resultados) }));
}, ["ranked-property-search-v1"], { revalidate: 60, tags: ["public-listings"] });

import "server-only";

import { revalidateTag, unstable_cache } from "next/cache";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { measureServerOperation } from "@/lib/performance/timing";

export const PUBLIC_LOCATIONS_TAG = "public-locations";
export const PUBLIC_LISTINGS_TAG = "public-listings";
// Escritas invalidam esta tag imediatamente. O intervalo maior funciona como
// rede de segurança sem renovar o catálogo no banco a cada poucos minutos.
const PUBLIC_DATA_REVALIDATE_SECONDS = 60 * 60;
const LOCATION_REVALIDATE_SECONDS = 24 * 60 * 60;
const DATABASE_RECOVERY_DELAY_MS = 30 * 1000;
const MAX_LAST_KNOWN_GOOD_ENTRIES = 100;

type PublicCacheRuntimeState = {
  lastKnownGood: Map<string, unknown>;
  databaseUnavailableUntil: number;
};

const globalForPublicCache = globalThis as typeof globalThis & {
  acheiNoValePublicCache?: PublicCacheRuntimeState;
};

const runtimeState = globalForPublicCache.acheiNoValePublicCache ?? {
  lastKnownGood: new Map<string, unknown>(),
  databaseUnavailableUntil: 0,
};

globalForPublicCache.acheiNoValePublicCache = runtimeState;

function isTransientDatabaseError(error: unknown) {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String(error.code)
    : "";
  const message = error instanceof Error ? error.message : String(error);
  return code === "P1001" || code === "P2024" || /connection pool|can't reach database server/i.test(message);
}

function rememberLastKnownGood<T>(key: string, value: T) {
  if (!runtimeState.lastKnownGood.has(key) && runtimeState.lastKnownGood.size >= MAX_LAST_KNOWN_GOOD_ENTRIES) {
    const oldestKey = runtimeState.lastKnownGood.keys().next().value;
    if (oldestKey) runtimeState.lastKnownGood.delete(oldestKey);
  }
  runtimeState.lastKnownGood.set(key, value);
}

async function loadPublicData<T>(key: string, loader: () => Promise<T>, emptyValue: () => T): Promise<T> {
  const previousValue = runtimeState.lastKnownGood.get(key) as T | undefined;

  if (runtimeState.databaseUnavailableUntil > Date.now()) {
    return previousValue ?? emptyValue();
  }

  try {
    const value = await loader();
    rememberLastKnownGood(key, value);
    runtimeState.databaseUnavailableUntil = 0;
    return value;
  } catch (error) {
    if (!isTransientDatabaseError(error)) throw error;

    runtimeState.databaseUnavailableUntil = Date.now() + DATABASE_RECOVERY_DELAY_MS;
    console.warn(JSON.stringify({
      level: "warning",
      message: "serving_last_known_public_data",
      cacheKey: key,
      hasPreviousValue: previousValue !== undefined,
      retryAfterMs: DATABASE_RECOVERY_DELAY_MS,
    }));
    return previousValue ?? emptyValue();
  }
}

export const propertyCardSelect = {
  id: true,
  publicCode: true,
  slug: true,
  title: true,
  purpose: true,
  type: true,
  priceCents: true,
  bedrooms: true,
  bathrooms: true,
  areaM2: true,
  city: { select: { id: true, name: true, slug: true } },
  neighborhood: { select: { id: true, name: true, slug: true } },
  images: {
    orderBy: { position: "asc" as const },
    take: 1,
    select: { id: true, storageKey: true, altText: true },
  },
} satisfies Prisma.PropertySelect;

const freighterCardSelect = {
  id: true,
  publicCode: true,
  slug: true,
  displayName: true,
  description: true,
  priceNote: true,
  updatedAt: true,
  city: { select: { id: true, name: true, slug: true } },
  user: { select: { image: true } },
  images: {
    orderBy: { position: "asc" as const },
    take: 1,
    select: { id: true, storageKey: true, altText: true },
  },
  services: {
    orderBy: { name: "asc" as const },
    select: { id: true, name: true, slug: true },
  },
  reviews: {
    where: { isVisible: true },
    select: { rating: true },
  },
} satisfies Prisma.FreighterProfileSelect;

const getCachedActiveCityBySlug = unstable_cache(
  async (slug: string) => measureServerOperation("city.find_active_by_slug", () => prisma.city.findFirst({
    where: { slug, isActive: true },
    select: { id: true, name: true, slug: true },
  })),
  ["active-city-by-slug-v1"],
  { revalidate: LOCATION_REVALIDATE_SECONDS, tags: [PUBLIC_LOCATIONS_TAG] },
);

export function getActiveCityBySlug(slug: string) {
  return loadPublicData(`city:${slug}`, () => getCachedActiveCityBySlug(slug), () => null);
}

const getCachedActiveCityOptions = unstable_cache(
  async () => measureServerOperation("city.list_active", () => prisma.city.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true, slug: true, stateCode: true },
  })),
  ["active-city-options-v1"],
  { revalidate: LOCATION_REVALIDATE_SECONDS, tags: [PUBLIC_LOCATIONS_TAG] },
);

export function getActiveCityOptions() {
  return loadPublicData("city-options", getCachedActiveCityOptions, () => []);
}

const getCachedActiveLocations = unstable_cache(
  async () => measureServerOperation("city.list_with_neighborhoods", () => prisma.city.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      slug: true,
      stateCode: true,
      neighborhoods: {
        orderBy: { name: "asc" },
        select: { id: true, name: true, slug: true },
      },
    },
  })),
  ["active-locations-v1"],
  { revalidate: LOCATION_REVALIDATE_SECONDS, tags: [PUBLIC_LOCATIONS_TAG] },
);

export function getActiveLocations() {
  return loadPublicData("locations", getCachedActiveLocations, () => []);
}

const getCachedCitiesWithListings = unstable_cache(
  async (category: "imoveis" | "freteiros") => measureServerOperation("city.list_with_listings", () => prisma.city.findMany({
    where: {
      isActive: true,
      ...(category === "imoveis"
        ? { properties: { some: { status: "ACTIVE" } } }
        : { freighterProfiles: { some: { status: "ACTIVE" } } }),
    },
    select: { name: true, slug: true },
    orderBy: { name: "asc" },
    take: 50,
  })),
  ["cities-with-listings-v1"],
  // Depende dos anúncios e das cidades ativas, então é invalidado pelas duas tags.
  { revalidate: PUBLIC_DATA_REVALIDATE_SECONDS, tags: [PUBLIC_LISTINGS_TAG, PUBLIC_LOCATIONS_TAG] },
);

export function getCitiesWithListings(category: "imoveis" | "freteiros") {
  return loadPublicData(`cities-with-listings:${category}`, () => getCachedCitiesWithListings(category), () => []);
}

// Diretório regional: duas consultas agrupadas, sem consultar o banco cidade por cidade.
const getCachedPropertyCityDirectory = unstable_cache(
  async () => measureServerOperation("city.property_directory", async () => {
    const [cities, groups] = await Promise.all([
      prisma.city.findMany({
        where: { isActive: true },
        select: { id: true, name: true, slug: true, stateCode: true },
        orderBy: { name: "asc" },
      }),
      prisma.property.groupBy({
        by: ["cityId", "purpose"],
        where: { status: "ACTIVE", city: { isActive: true } },
        _count: { _all: true },
      }),
    ]);
    const counts = new Map(groups.map(group => [`${group.cityId}:${group.purpose}`, group._count._all]));
    return cities.map(city => ({
      name: city.name, slug: city.slug, stateCode: city.stateCode,
      rentals: counts.get(`${city.id}:RENT`) ?? 0,
      sales: counts.get(`${city.id}:SALE`) ?? 0,
    }));
  }),
  ["property-city-directory-v1"],
  { revalidate: PUBLIC_DATA_REVALIDATE_SECONDS, tags: [PUBLIC_LISTINGS_TAG, PUBLIC_LOCATIONS_TAG] },
);

export function getPropertyCityDirectory() {
  return loadPublicData<Awaited<ReturnType<typeof getCachedPropertyCityDirectory>>>(
    "property-city-directory", getCachedPropertyCityDirectory, () => [],
  );
}

const getCachedHomeListings = unstable_cache(
  async (cityId: string) => measureServerOperation("home.public_listings", async () => {
    // Duas consultas em paralelo cabem no pool de 2 conexões (lib/db.ts).
    return Promise.all([
      prisma.property.findMany({
        where: { status: "ACTIVE", cityId },
        select: propertyCardSelect,
        orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
        take: 3,
      }),
      prisma.freighterProfile.findMany({
        where: { status: "ACTIVE", cityId },
        select: freighterCardSelect,
        orderBy: { updatedAt: "desc" },
        take: 3,
      }),
    ]);
  }),
  ["home-public-listings-v1"],
  { revalidate: PUBLIC_DATA_REVALIDATE_SECONDS, tags: [PUBLIC_LISTINGS_TAG] },
);

export function getHomeListings(cityId: string) {
  return loadPublicData<Awaited<ReturnType<typeof getCachedHomeListings>>>(
    `home:${cityId}`,
    () => getCachedHomeListings(cityId),
    () => [[], []],
  );
}

const getCachedPublicPropertiesPage = unstable_cache(
  async (
    where: Prisma.PropertyWhereInput,
    orderBy: Prisma.PropertyOrderByWithRelationInput[],
    skip: number,
    take: number,
  ) => measureServerOperation("property.list_public", async () => {
    return Promise.all([
      prisma.property.findMany({
        where,
        select: propertyCardSelect,
        orderBy,
        skip,
        take,
      }),
      prisma.property.count({ where }),
    ]);
  }),
  ["public-properties-page-v1"],
  { revalidate: PUBLIC_DATA_REVALIDATE_SECONDS, tags: [PUBLIC_LISTINGS_TAG] },
);

export function getPublicPropertiesPage(
  where: Prisma.PropertyWhereInput,
  orderBy: Prisma.PropertyOrderByWithRelationInput[],
  skip: number,
  take: number,
) {
  const cacheKey = `properties:${JSON.stringify([where, orderBy, skip, take])}`;
  return loadPublicData<Awaited<ReturnType<typeof getCachedPublicPropertiesPage>>>(
    cacheKey,
    () => getCachedPublicPropertiesPage(where, orderBy, skip, take),
    () => [[], 0],
  );
}

const getCachedPublicPropertiesCount = unstable_cache(
  async (where: Prisma.PropertyWhereInput) => measureServerOperation("property.count_public", () => prisma.property.count({ where })),
  ["public-properties-count-v1"],
  { revalidate: PUBLIC_DATA_REVALIDATE_SECONDS, tags: [PUBLIC_LISTINGS_TAG] },
);

/** Total de imóveis públicos para um filtro, sem carregar os cards. */
export function getPublicPropertiesCount(where: Prisma.PropertyWhereInput) {
  return loadPublicData<number>(
    `properties-count:${JSON.stringify(where)}`,
    () => getCachedPublicPropertiesCount(where),
    () => 0,
  );
}

async function queryFreighters(cityId: string, citySlug: string, query: string, skip: number, take: number) {
  const cityMatch: Prisma.FreighterProfileWhereInput = {
    OR: [
      { cityId },
      { services: { some: { slug: `atende-${citySlug}` } } },
    ],
  };

  const profiles = await measureServerOperation("freighter.list_public", () => prisma.freighterProfile.findMany({
    where: {
      status: "ACTIVE",
      AND: [
        cityMatch,
        ...(query ? [{
          OR: [
            { displayName: { contains: query, mode: "insensitive" as const } },
            { description: { contains: query, mode: "insensitive" as const } },
            { services: { some: { name: { contains: query, mode: "insensitive" as const } } } },
          ],
        }] : []),
      ],
    },
    select: freighterCardSelect,
    orderBy: { updatedAt: "desc" },
    skip,
    take,
  }));

  return profiles.map(({ updatedAt, ...profile }) => ({
    ...profile,
    updatedAtMs: updatedAt.getTime(),
  }));
}

const getCachedFreighters = unstable_cache(
  (cityId: string, citySlug: string, skip: number, take: number) => queryFreighters(cityId, citySlug, "", skip, take),
  ["public-freighters-by-city-v1"],
  { revalidate: PUBLIC_DATA_REVALIDATE_SECONDS, tags: [PUBLIC_LISTINGS_TAG] },
);

const getCachedFreighterSearch = unstable_cache(queryFreighters, ["public-freighter-search-v1"], { revalidate: 60, tags: [PUBLIC_LISTINGS_TAG] });

export function getPublicFreighters(cityId: string, citySlug: string, query: string, skip: number, take: number) {
  const cacheKey = `freighters:${JSON.stringify([cityId, citySlug, query, skip, take])}`;
  return loadPublicData<Awaited<ReturnType<typeof queryFreighters>>>(
    cacheKey,
    () => query
      ? getCachedFreighterSearch(cityId, citySlug, query.trim(), skip, take)
      : getCachedFreighters(cityId, citySlug, skip, take),
    () => [],
  );
}

export function revalidatePublicListings() {
  revalidateTag(PUBLIC_LISTINGS_TAG, { expire: 0 });
}

export function revalidatePublicLocations() {
  revalidateTag(PUBLIC_LOCATIONS_TAG, "max");
}

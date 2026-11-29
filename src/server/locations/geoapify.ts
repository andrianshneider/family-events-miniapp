import "server-only";
import { createHmac } from "node:crypto";
import { z } from "zod";
import { db } from "../db/client";
import { setting } from "../config";
import { AppError } from "../errors";
import type { LocationOption } from "@/lib/location";
const props = z
  .object({
    lat: z.number().finite().min(-90).max(90),
    lon: z.number().finite().min(-180).max(180),
    place_id: z.string().optional(),
    name: z.string().optional(),
    formatted: z.string().optional(),
    address_line1: z.string().optional(),
    address_line2: z.string().optional(),
  })
  .passthrough();
const responseSchema = z.object({
  features: z.array(z.object({ properties: props })).max(100),
});
export function locationKey() {
  const key = process.env.GEOAPIFY_API_KEY;
  if (!key)
    throw new AppError(
      503,
      "LOCATION_UNAVAILABLE",
      "Поиск и карта временно недоступны. Введите адрес вручную.",
    );
  return key;
}
// Shared daily budget: 4 units per search, 1 per raster tile (2500 credits/day maximum).
// Atomic PostgreSQL increments work across all Vercel instances; do not store search text.
export async function locationBudget(units: number) {
  const key = createHmac("sha256", setting("RATE_LIMIT_SECRET"))
    .update("geoapify-daily-v1")
    .digest();
  const [row] =
    await db()`INSERT INTO app.rate_limits(key_hash,window_start,hits) VALUES(${key},date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',${units}) ON CONFLICT(key_hash,window_start) DO UPDATE SET hits=app.rate_limits.hits+excluded.hits RETURNING hits`;
  if (Number(row.hits) > 10000)
    throw new AppError(
      429,
      "LOCATION_QUOTA",
      "Сегодня лимит поиска исчерпан. Адрес можно ввести вручную.",
    );
}
export function locationOptions(raw: unknown): LocationOption[] {
  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success)
    throw new AppError(
      502,
      "LOCATION_RESPONSE",
      "Не удалось получить варианты адреса.",
    );
  return parsed.data.features.map(({ properties: p }) => {
    const name = (
      p.name ||
      p.address_line1 ||
      p.formatted ||
      "Точка на карте"
    ).slice(0, 200);
    let address =
      p.formatted ||
      [p.address_line1, p.address_line2].filter(Boolean).join(", ");
    if (p.name && address.startsWith(p.name + ", "))
      address = address.slice(p.name.length + 2);
    return {
      id: p.place_id ?? `${p.lat},${p.lon}`,
      name,
      address: address.slice(0, 500),
      latitude: p.lat,
      longitude: p.lon,
    };
  });
}
export async function geocode(
  mode: "suggest" | "search" | "reverse",
  params: Record<string, string>,
) {
  const key = locationKey();
  await locationBudget(4);
  const url = new URL(
    `https://api.geoapify.com/v1/geocode/${mode === "suggest" ? "autocomplete" : mode}`,
  );
  url.search = new URLSearchParams({
    ...params,
    lang: "ru",
    limit: mode === "reverse" ? "1" : "5",
    format: "geojson",
    apiKey: key,
  }).toString();
  try {
    const r = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
      redirect: "error",
    });
    if (!r.ok) throw new Error("upstream");
    return locationOptions(await r.json());
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      503,
      "LOCATION_UNAVAILABLE",
      "Поиск недоступен. Попробуйте ещё раз или введите адрес вручную.",
    );
  }
}

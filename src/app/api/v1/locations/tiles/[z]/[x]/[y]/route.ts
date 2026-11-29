import { z } from "zod";
import { endpoint } from "@/server/api";
import { organizer } from "@/server/auth/sessions";
import { limit } from "@/server/auth/rate-limit";
import { locationKey, locationBudget } from "@/server/locations/geoapify";
import { AppError } from "@/server/errors";
export const GET = endpoint(async (request) => {
  const p = await organizer();
  await limit(request, "location-tiles", 240, p.userId);
  const parsed = z
    .array(z.coerce.number().int().min(0))
    .length(3)
    .parse(new URL(request.url).pathname.split("/").slice(-3));
  const [zoom, x, y] = parsed;
  if (zoom > 19 || x >= 2 ** zoom || y >= 2 ** zoom)
    throw new AppError(422, "INVALID_TILE", "Некорректная область карты.");
  const key = locationKey();
  await locationBudget(1);
  try {
    const r = await fetch(
      `https://maps.geoapify.com/v1/tile/osm-carto/${zoom}/${x}/${y}.png?apiKey=${encodeURIComponent(key)}`,
      {
        signal: AbortSignal.timeout(10000),
        cache: "no-store",
        redirect: "error",
      },
    );
    if (!r.ok || !r.headers.get("content-type")?.startsWith("image/png"))
      throw Error("tile");
    return new Response(await r.arrayBuffer(), {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "private, max-age=3600",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    throw new AppError(
      503,
      "LOCATION_UNAVAILABLE",
      "Карта временно недоступна.",
    );
  }
});

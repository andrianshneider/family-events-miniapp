import { z } from "zod";
import { endpoint, reply } from "@/server/api";
import { organizer } from "@/server/auth/sessions";
import { limit } from "@/server/auth/rate-limit";
import { geocode } from "@/server/locations/geoapify";
const query = z.discriminatedUnion("mode", [
  z
    .object({
      mode: z.literal("suggest"),
      text: z.string().trim().min(3).max(200),
    })
    .strict(),
  z
    .object({
      mode: z.literal("search"),
      text: z.string().trim().min(3).max(500),
    })
    .strict(),
  z
    .object({
      mode: z.literal("reverse"),
      lat: z.coerce.number().finite().min(-90).max(90),
      lon: z.coerce.number().finite().min(-180).max(180),
    })
    .strict(),
]);
export const GET = endpoint(async (request, id) => {
  const p = await organizer();
  await limit(request, "location-search", 40, p.userId);
  const q = query.parse(Object.fromEntries(new URL(request.url).searchParams));
  const options = await geocode(
    q.mode,
    q.mode === "reverse"
      ? { lat: String(q.lat), lon: String(q.lon) }
      : { text: q.text },
  );
  return reply({ options }, id);
});

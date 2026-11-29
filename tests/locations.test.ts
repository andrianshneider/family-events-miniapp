import { afterEach, beforeEach, expect, it, vi } from "vitest";
const bridge = vi.hoisted(() => ({
  query: vi.fn(),
  organizer: vi.fn(),
  limit: vi.fn(),
}));
vi.mock("@/server/db/client", () => ({ db: () => bridge.query }));
vi.mock("@/server/auth/sessions", () => ({ organizer: bridge.organizer }));
vi.mock("@/server/auth/rate-limit", () => ({ limit: bridge.limit }));
import { GET } from "@/app/api/v1/locations/route";
import { locationOptions, geocode } from "@/server/locations/geoapify";
import { AppError } from "@/server/errors";
import { coordinateFields, fieldPoint } from "@/lib/location";
import { mapsUrl } from "@/lib/invitation";
beforeEach(() => {
  vi.stubEnv("GEOAPIFY_API_KEY", "test-server-only-key");
  vi.stubEnv("RATE_LIMIT_SECRET", "test-budget-secret");
  bridge.organizer.mockResolvedValue({ userId: "owner" });
  bridge.query.mockResolvedValue([{ hits: 4 }]);
  bridge.limit.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
it("requires a session before using or spending the provider quota", async () => {
  bridge.organizer.mockRejectedValue(
    new AppError(401, "AUTH_REQUIRED", "Войдите."),
  );
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const r = await GET(
    new Request("https://app.test/api/v1/locations?mode=suggest&text=Москва"),
  );
  expect(r.status).toBe(401);
  expect(fetcher).not.toHaveBeenCalled();
  expect(bridge.query).not.toHaveBeenCalled();
});
it("validates query lengths and coordinate ranges before any upstream request", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  for (const query of [
    "mode=reverse&lat=91&lon=2",
    "mode=suggest&text=ab",
    "mode=search&text=Москва&url=https://evil.test",
  ]) {
    expect(
      (await GET(new Request("https://app.test/api/v1/locations?" + query)))
        .status,
    ).toBe(422);
  }
  expect(fetcher).not.toHaveBeenCalled();
});
it("normalizes only safe location fields, preserves coordinates and never returns upstream extras", () => {
  const raw = {
    features: [
      {
        properties: {
          name: "Кафе",
          formatted: "Кафе, Москва, улица 1",
          lat: 55.75,
          lon: 37.61,
          place_id: "p",
          secret: "private",
        },
      },
    ],
  };
  expect(locationOptions(raw)).toEqual([
    {
      id: "p",
      name: "Кафе",
      address: "Москва, улица 1",
      latitude: 55.75,
      longitude: 37.61,
    },
  ]);
  expect(() =>
    locationOptions({ features: [{ properties: { lat: 100, lon: 1 } }] }),
  ).toThrow();
  const fields = coordinateFields({ latitude: 0, longitude: 0 });
  expect(fieldPoint(fields)).toEqual({ latitude: 0, longitude: 0 });
  expect(fieldPoint({ latitude: "", longitude: "2" })).toBeNull();
  expect(mapsUrl(null, 0, 0)).toContain("query=0%2C0");
});
it("shares a hard daily request budget and stops before fetching when exhausted", async () => {
  bridge.query.mockResolvedValue([{ hits: 10004 }]);
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await expect(geocode("suggest", { text: "Москва" })).rejects.toMatchObject({
    code: "LOCATION_QUOTA",
    status: 429,
  });
  expect(fetcher).not.toHaveBeenCalled();
});
it("returns an actionable fallback when the provider is down and strips credentials from client data", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response("unavailable", { status: 503 })),
  );
  const r = await GET(
    new Request("https://app.test/api/v1/locations?mode=suggest&text=Москва"),
  );
  expect(r.status).toBe(503);
  expect(await r.text()).not.toContain("test-server-only-key");
});

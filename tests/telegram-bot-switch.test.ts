import { expect, it, vi } from "vitest";
const bridge = vi.hoisted(() => ({ query: vi.fn(), decrypt: vi.fn() }));
vi.mock("postgres", () => ({
  default: () => Object.assign(bridge.query, { end: async () => {} }),
}));
vi.mock("@/server/auth/crypto", () => ({
  decrypt: bridge.decrypt,
  tokenHash: vi.fn(),
}));
import { processUpdates } from "@/server/telegram/updates";
it("retires the old bot inbox without reading its payload or granting the new bot permission", async () => {
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "222:new-token");
  vi.stubEnv("DATABASE_WORKER_URL", "postgres://test:test@localhost/test");
  bridge.query
    .mockResolvedValueOnce([
      {
        bot_id: "111",
        update_id: 7,
        lease: new Date().toISOString(),
        payload_ciphertext: new Uint8Array(),
      },
    ])
    .mockResolvedValueOnce([]);
  try {
    expect(await processUpdates()).toEqual({ processed: 0 });
    expect(bridge.decrypt).not.toHaveBeenCalled();
    expect(bridge.query).toHaveBeenCalledTimes(2);
    expect(bridge.query.mock.calls[1][0].join("")).toContain(
      "finish_telegram_update",
    );
    expect(bridge.query.mock.calls[1].at(-1)).toBe(true);
  } finally {
    vi.unstubAllEnvs();
  }
});

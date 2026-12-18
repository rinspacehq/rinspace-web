import { afterEach, beforeEach, expect, it, vi } from "vitest";

const user = {
  id: "reader", created_at: 1, last_login_date: 1, username: "reader", display_name: "Reader",
  avatar: { type: "custom", gravatar: "", custom: "" }, cover_url: "", mobile: "", bio: "",
  bio_html: "", website: "", location: "", about_html: "", language: "", color_scheme: "system",
  access_token: "", role_id: 1, role_name: "member", rank: 0, status: "available",
  have_password: false, visit_token: "", suspended_until: 0,
};
const authenticated = { status: "authenticated", user: { id: user.id } };

function reply(payload: unknown) {
  return new Response(JSON.stringify(payload), { headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  sessionStorage.clear();
  vi.stubGlobal("BroadcastChannel", undefined);
});
afterEach(() => vi.unstubAllGlobals());

it("shares one refresh and profile retry for concurrent navigation after access expiry", async () => {
  const calls: string[] = [];
  let refreshed = false;
  vi.stubGlobal("fetch", async (input: string) => {
    calls.push(input);
    if (input.endsWith("/user/info")) return reply(refreshed ? user : null);
    if (input.endsWith("/session/refresh")) refreshed = true;
    return reply(calls.length === 1 || refreshed
      ? authenticated : { status: "restoring", csrfToken: "synthetic" });
  });
  const { loadCurrentUserInfo } = await import("./feed");
  const results = await Promise.all([loadCurrentUserInfo(), loadCurrentUserInfo()]);
  expect(results.map(result => result?.id)).toEqual([user.id, user.id]);
  expect((await loadCurrentUserInfo())?.id).toBe(user.id);
  expect(calls.filter(url => url.endsWith("/user/info"))).toHaveLength(2);
  expect(calls.filter(url => url.endsWith("/session/refresh"))).toHaveLength(1);
});

it("never caches a second null as signed out or loops when the session is still valid", async () => {
  let reads = 0;
  vi.stubGlobal("fetch", async (input: string) =>
    reply(input.endsWith("/user/info") ? (++reads <= 2 ? null : user) : authenticated));
  const { loadCurrentUserInfo } = await import("./feed");
  await expect(loadCurrentUserInfo()).rejects.toThrow();
  expect(reads).toBe(2);
  expect((await loadCurrentUserInfo())?.id).toBe(user.id);
});

it("keeps a revoked session signed out without replaying the profile request", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(reply(authenticated))
    .mockResolvedValueOnce(reply(null)).mockResolvedValueOnce(reply({ status: "revoked" }));
  vi.stubGlobal("fetch", fetcher);
  const { loadCurrentUserInfo } = await import("./feed");
  expect(await loadCurrentUserInfo()).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it("rejects a response for another account and never caches it", async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(reply(authenticated))
    .mockResolvedValueOnce(reply({ ...user, id: "different" })).mockResolvedValueOnce(reply(user));
  vi.stubGlobal("fetch", fetcher);
  const { loadCurrentUserInfo } = await import("./feed");
  await expect(loadCurrentUserInfo()).rejects.toThrow();
  expect((await loadCurrentUserInfo())?.id).toBe(user.id);
});

it("propagates identity outages instead of returning a guest", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("offline")));
  const { loadCurrentUserInfo } = await import("./feed");
  await expect(loadCurrentUserInfo()).rejects.toThrow();
});

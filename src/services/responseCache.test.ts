import { afterEach, expect, it, vi } from "vitest";
import { responseCachePrefix, writeCachedSnapshot } from "./responseCache";

const key = (id: number) => responseCachePrefix + ":1:anonymous:content-detail:blog:" + id;

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

it("evicts oldest responses while preserving drafts and device settings", () => {
  localStorage.setItem("private-draft", "draft");
  localStorage.setItem("reading-place", "2");
  const body = "x".repeat(380000);
  const clock = vi.spyOn(Date, "now");
  for (const i of [3, 1, 2]) {
    clock.mockReturnValue(i);
    writeCachedSnapshot(key(i), body);
  }
  expect(localStorage.getItem(key(1))).toBeNull();
  expect(localStorage.getItem(key(2))).toBeTruthy();
  expect(localStorage.getItem(key(3))).toBeTruthy();
  expect(localStorage.getItem("private-draft")).toBe("draft");
  expect(localStorage.getItem("reading-place")).toBe("2");
});

it("does not keep an oversized work or a stale version of it", () => {
  writeCachedSnapshot(key(1), "earlier");
  writeCachedSnapshot(key(1), "x".repeat(600000));
  expect(localStorage.getItem(key(1))).toBeNull();
});

it("tolerates blocked writes and never stores arbitrary keys", () => {
  const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  writeCachedSnapshot("private-draft", "ignored");
  expect(setItem).not.toHaveBeenCalled();
  expect(() => writeCachedSnapshot(key(1), "body")).not.toThrow();
});

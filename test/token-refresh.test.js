import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import { makeSqliteEnv } from "./helpers/sqlite-d1.js";

// The 2-minute sweep renewed ServiceM8 access for every install it had ever seen, uninstalled ones included: 16 kept
// live access and 7 dead ones failed every run (found 31 Dec 2026).
const realFetch = globalThis.fetch;
let refreshed = [];
beforeEach(() => {
  refreshed = [];
  globalThis.fetch = async (url, init = {}) => {
    const token = new URLSearchParams(String(init.body ?? "")).get("refresh_token");
    if (token) {
      refreshed.push(token);
      return new Response(JSON.stringify({ access_token: "new", refresh_token: "next", expires_in: 3600 }));
    }
    return new Response("[]");
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("the sweep renews access for active installs only", async () => {
  const env = makeSqliteEnv();
  for (const [id, status] of [["mine", "active"], ["gone", "uninstalled"], ["paused", "suspended"]]) {
    env.db.prepare("INSERT INTO tenants (servicem8_account_uuid, status, backfill_complete, installed_at) VALUES (?, ?, 1, 1)").run(id, status);
    env.db.prepare("INSERT INTO oauth_tokens (tenant_id, access_token, refresh_token, access_token_expires_at, updated_at) VALUES (?, 'old', ?, 1, 1)").run(id, "refresh-" + id);
  }
  await worker.scheduled({ cron: "*/2 * * * *" }, env);
  assert.deepEqual(refreshed, ["refresh-mine"]);
  assert.equal(env.db.prepare("SELECT access_token FROM oauth_tokens WHERE tenant_id = 'gone'").get().access_token, "old");
});

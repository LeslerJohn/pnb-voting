import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";

const db = new PGlite();
const migrations = [
  "20261116000000_party_ballot.sql",
  "20261127000000_race_display.sql",
  "20261127010000_five_contestants.sql",
  "20261127020000_three_digit_codes.sql",
  "20261127030000_projector_reveal.sql",
  "20261127040000_reopen_voting.sql",
  "20261127050000_reopen_after_reveal.sql",
  "20261127060000_edit_nominees_when_closed.sql",
  "20261127070000_reset_race_play.sql",
  "20261127080000_race_reset_hold.sql",
];
const codeHash = "a".repeat(64);

before(async () => {
  await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
  for (const migration of migrations) {
    await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
  }
});
beforeEach(async () => {
  await db.exec("truncate public.party_ballots, public.party_passes, public.party_nominees; update public.party_poll set phase = 'setup', race_visible = false, stage_view = 'qr', stage_category = 'female', reveal_started = '{}'::jsonb, race_play_started = '{}'::jsonb, race_hold = false;");
});
after(() => db.close());

const numericCodeHashes = Array.from({ length: 1000 }, (_, value) => createHash("sha256").update(String(value).padStart(3, "0")).digest("hex"));

test("three-digit batches preserve leading zeros and never reuse codes", async () => {
  const first = await call("party_issue", { hashes: numericCodeHashes, count: 300 });
  const second = await call("party_issue", { hashes: numericCodeHashes, count: 300 });
  assert.equal(first.status, "ok");
  assert.equal(second.status, "ok");
  assert.equal(first.hashes.length, 300);
  assert.equal(second.hashes.length, 300);
  assert.equal(first.hashes[0], numericCodeHashes[0]);
  assert.equal(first.hashes[7], createHash("sha256").update("007").digest("hex"));
  assert.equal(new Set([...first.hashes, ...second.hashes]).size, 600);
  assert.equal((await call("party_snapshot", { view: "host" })).codesRemaining, 400);
  assert.equal((await call("party_snapshot", { view: "ballot" })).codesRemaining, null);
});

test("the 1,000-code limit rejects oversized batches atomically", async () => {
  await call("party_issue", { hashes: numericCodeHashes, count: 500 });
  const excess = await call("party_issue", { hashes: numericCodeHashes, count: 501 });
  assert.equal(excess.status, "invalid");
  await call("party_issue", { hashes: numericCodeHashes, count: 499 });
  const unavailable = await call("party_issue", { hashes: numericCodeHashes, count: 2 });
  assert.equal(unavailable.status, "capacity");
  assert.equal(unavailable.remaining, 1);
  assert.equal((await call("party_snapshot", { view: "host" })).issued, 999);
  assert.equal((await call("party_issue", { hashes: numericCodeHashes, count: 1 })).status, "ok");
  assert.equal((await call("party_issue", { hashes: numericCodeHashes, count: 1 })).remaining, 0);
});

test("duplicate candidates are not issued twice within a batch", async () => {
  const duplicate = await call("party_issue", { hashes: [numericCodeHashes[0], numericCodeHashes[0]], count: 2 });
  assert.equal(duplicate.status, "capacity");
  assert.equal((await call("party_snapshot", { view: "host" })).issued, 0);
});

async function call(routine, args = {}) {
  const { rows } = await db.query(`select public.${routine}($1::jsonb) as data`, [JSON.stringify(args)]);
  return rows[0].data;
}
async function add(category, name) {
  return call("party_nominee", { action: "save", category, name });
}
async function roster() {
  for (const category of ["female", "male"]) {
    for (let i = 1; i <= 5; i++) assert.equal((await add(category, `${category} ${i}`)).status, "ok");
  }
  return (await call("party_snapshot", { view: "host" })).nominees;
}

test("each category accepts five contestants and rejects a sixth", async () => {
  await roster();
  for (const category of ["female", "male"]) {
    assert.equal((await add(category, `${category} 6`)).status, "limit");
  }
  assert.equal((await call("party_snapshot", { view: "host" })).nominees.length, 10);
});

test("editing a full roster works, but moving into a full category is rejected", async () => {
  const nominees = await roster();
  const female = nominees.find((nominee) => nominee.category === "female");
  assert.equal((await call("party_nominee", { action: "save", id: female.id, category: "female", name: "Updated contestant" })).status, "ok");
  assert.equal((await call("party_nominee", { action: "save", id: female.id, category: "male", name: "Updated contestant" })).status, "limit");
  const saved = (await call("party_snapshot", { view: "host" })).nominees.find((nominee) => nominee.id === female.id);
  assert.equal(saved.category, "female");
  assert.equal(saved.name, "Updated contestant");
});

test("removing a contestant frees a slot for a replacement", async () => {
  const nominees = await roster();
  assert.equal((await call("party_nominee", { action: "delete", id: nominees[0].id })).status, "ok");
  assert.equal((await add(nominees[0].category, "Replacement")).status, "ok");
  assert.equal((await add(nominees[0].category, "Sixth contestant")).status, "limit");
});

test("opening requires exactly five per category and issued attendee codes", async () => {
  assert.equal((await call("party_phase", { phase: "open" })).status, "nominees");
  const nominees = await roster();
  assert.equal((await call("party_phase", { phase: "open" })).status, "passes");
  await call("party_issue", { hashes: [codeHash] });
  await call("party_nominee", { action: "delete", id: nominees[0].id });
  assert.equal((await call("party_phase", { phase: "open" })).status, "nominees");
  await add(nominees[0].category, "Replacement");
  assert.equal((await call("party_phase", { phase: "open" })).status, "ok");
  assert.equal((await add("female", "Late contestant")).status, "phase");
});

test("a closed or revealed poll can be reopened", async () => {
  const nominees = await roster();
  const secondHash = "c".repeat(64);
  await call("party_issue", { hashes: [codeHash, secondHash] });
  await call("party_phase", { phase: "open" });
  assert.equal((await call("party_phase", { phase: "closed" })).status, "ok");
  assert.equal((await call("party_phase", { phase: "open" })).status, "ok");
  assert.equal((await call("party_snapshot", { view: "host" })).phase, "open");
  const females = nominees.filter((nominee) => nominee.category === "female");
  const males = nominees.filter((nominee) => nominee.category === "male");
  assert.equal((await call("party_cast", { codeHash, femaleId: females[0].id, maleId: males[0].id })).status, "accepted");
  assert.equal((await call("party_phase", { phase: "closed" })).status, "ok");
  assert.equal((await call("party_reveal", { category: "female" })).status, "ok");
  let snapshot = await call("party_snapshot", { view: "host" });
  assert.equal(snapshot.phase, "revealed");
  assert.equal(typeof snapshot.revealStarted.female, "string");
  assert.equal(typeof snapshot.racePlayStarted.female, "string");
  assert.equal((await call("party_phase", { phase: "open" })).status, "ok");
  snapshot = await call("party_snapshot", { view: "host" });
  assert.equal(snapshot.phase, "open");
  assert.deepEqual(snapshot.revealStarted, {});
  assert.deepEqual(snapshot.racePlayStarted, {});
  assert.equal((await call("party_cast", { codeHash: secondHash, femaleId: females[1].id, maleId: males[1].id })).status, "accepted");
  assert.equal((await call("party_phase", { phase: "closed" })).status, "ok");
  assert.equal((await call("party_reveal", { category: "male" })).status, "ok");
  snapshot = await call("party_snapshot", { view: "host" });
  assert.equal(snapshot.phase, "revealed");
  assert.equal(typeof snapshot.racePlayStarted.male, "string");
  assert.equal((await call("party_phase", { phase: "open" })).status, "ok");
  snapshot = await call("party_snapshot", { view: "host" });
  assert.equal(snapshot.phase, "open");
  assert.deepEqual(snapshot.revealStarted, {});
  assert.deepEqual(snapshot.racePlayStarted, {});
});

test("nominees can be edited while closed but voted contestants are protected", async () => {
  const nominees = await roster();
  await call("party_issue", { hashes: [codeHash] });
  await call("party_phase", { phase: "open" });
  const females = nominees.filter((nominee) => nominee.category === "female");
  const males = nominees.filter((nominee) => nominee.category === "male");
  assert.equal((await call("party_cast", { codeHash, femaleId: females[0].id, maleId: males[0].id })).status, "accepted");
  assert.equal((await call("party_phase", { phase: "closed" })).status, "ok");
  assert.equal((await call("party_nominee", { action: "save", id: females[0].id, category: "female", name: "Updated while closed" })).status, "ok");
  assert.equal((await call("party_snapshot", { view: "host" })).nominees.find((nominee) => nominee.id === females[0].id).name, "Updated while closed");
  assert.equal((await call("party_nominee", { action: "delete", id: females[0].id })).status, "votes");
  assert.equal((await call("party_nominee", { action: "save", id: females[0].id, category: "male", name: "Updated while closed" })).status, "votes");
  assert.equal((await call("party_nominee", { action: "save", id: females[1].id, category: "female", name: "Edited no-vote" })).status, "ok");
  assert.equal((await call("party_nominee", { action: "delete", id: females[1].id })).status, "ok");
  assert.equal((await call("party_phase", { phase: "open" })).status, "nominees");
  assert.equal((await call("party_nominee", { action: "save", category: "female", name: "Replacement" })).status, "ok");
  assert.equal((await call("party_phase", { phase: "open" })).status, "ok");
  assert.equal((await call("party_snapshot", { view: "host" })).phase, "open");
});

test("the host controls the projector view and each award's reveal timing", async () => {
  await roster();
  await call("party_issue", { hashes: [codeHash] });
  await call("party_phase", { phase: "open" });
  assert.equal((await call("party_reveal", { category: "female" })).status, "phase");
  assert.equal((await call("party_display", { view: "nominees", category: "male" })).status, "ok");
  let snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.stageView, "nominees");
  assert.equal(snapshot.stageCategory, "male");
  assert.equal(snapshot.revealStarted.male, undefined);
  assert.equal(snapshot.racePlayStarted.male, undefined);
  assert.equal((await call("party_phase", { phase: "closed" })).status, "ok");
  assert.equal((await call("party_reveal", { category: "female" })).status, "ok");
  snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.phase, "revealed");
  assert.equal(snapshot.stageView, "race");
  assert.equal(snapshot.stageCategory, "female");
  assert.equal(typeof snapshot.revealStarted.female, "string");
  assert.equal(typeof snapshot.racePlayStarted.female, "string");
  assert.equal(snapshot.revealStarted.male, undefined);
  assert.equal((await call("party_reveal", { category: "male" })).status, "ok");
  snapshot = await call("party_snapshot", { view: "host" });
  assert.equal(typeof snapshot.revealStarted.male, "string");
  assert.equal(typeof snapshot.racePlayStarted.male, "string");
  const ballot = await call("party_snapshot", { view: "ballot" });
  assert.equal(ballot.stageView, null);
  assert.equal(ballot.revealStarted, null);
  assert.equal(ballot.racePlayStarted, null);
  assert.equal(ballot.turnout, null);
  assert.equal(ballot.results, null);
});

test("changing the projector view or award clears the played race", async () => {
  await roster();
  await call("party_issue", { hashes: [codeHash] });
  await call("party_phase", { phase: "open" });
  await call("party_phase", { phase: "closed" });
  assert.equal((await call("party_reveal", { category: "female" })).status, "ok");
  let snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(typeof snapshot.revealStarted.female, "string");
  assert.equal(typeof snapshot.racePlayStarted.female, "string");
  assert.equal((await call("party_display", { view: "nominees" })).status, "ok");
  snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.stageView, "nominees");
  assert.deepEqual(snapshot.racePlayStarted, {});
  assert.equal(typeof snapshot.revealStarted.female, "string");
  assert.equal((await call("party_display", { view: "race" })).status, "ok");
  snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.stageView, "race");
  assert.deepEqual(snapshot.racePlayStarted, {});
  assert.equal(typeof snapshot.revealStarted.female, "string");
  assert.equal((await call("party_reveal", { category: "female" })).status, "ok");
  snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(typeof snapshot.racePlayStarted.female, "string");
  assert.equal((await call("party_display", { category: "male" })).status, "ok");
  snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.stageCategory, "male");
  assert.deepEqual(snapshot.racePlayStarted, {});
  assert.equal(typeof snapshot.revealStarted.female, "string");
  assert.equal((await call("party_reveal", { category: "male" })).status, "ok");
  assert.equal((await call("party_display", { view: "results" })).status, "ok");
  snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.stageView, "results");
  assert.deepEqual(snapshot.racePlayStarted, {});
  assert.equal(typeof snapshot.revealStarted.female, "string");
  assert.equal(typeof snapshot.revealStarted.male, "string");
});

test("resetting the race holds the projector at zero until Show results", async () => {
  await roster();
  await call("party_issue", { hashes: [codeHash] });
  await call("party_phase", { phase: "open" });
  let snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.raceHold, false);
  assert.equal((await call("party_display", { reset: true })).status, "ok");
  snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.phase, "open");
  assert.equal(snapshot.stageView, "race");
  assert.equal(snapshot.raceHold, true);
  assert.deepEqual(snapshot.racePlayStarted, {});
  assert.equal((await call("party_display", { visible: true })).status, "ok");
  snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.raceHold, false);
  assert.equal((await call("party_phase", { phase: "closed" })).status, "ok");
  assert.equal((await call("party_reveal", { category: "female" })).status, "ok");
  snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.raceHold, false);
  assert.equal(typeof snapshot.racePlayStarted.female, "string");
  assert.equal((await call("party_display", { reset: true })).status, "ok");
  snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.raceHold, true);
  assert.deepEqual(snapshot.racePlayStarted, {});
  assert.equal(typeof snapshot.revealStarted.female, "string");
  assert.equal((await call("party_reveal", { category: "female" })).status, "ok");
  snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.raceHold, false);
  assert.equal(typeof snapshot.racePlayStarted.female, "string");
  assert.equal((await call("party_phase", { phase: "open" })).status, "ok");
  snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.raceHold, false);
});

test("one vote per category is recorded and tied leaders remain joint winners", async () => {
  const nominees = await roster();
  const females = nominees.filter((nominee) => nominee.category === "female");
  const males = nominees.filter((nominee) => nominee.category === "male");
  const secondHash = "b".repeat(64);
  await call("party_issue", { hashes: [codeHash, secondHash] });
  await call("party_phase", { phase: "open" });
  const firstBallot = { codeHash, femaleId: females[0].id, maleId: males[0].id };
  const first = await call("party_cast", firstBallot);
  assert.equal(first.status, "accepted");
  assert.equal((await call("party_cast", firstBallot)).receipt, first.receipt);
  assert.equal((await call("party_cast", { ...firstBallot, femaleId: females[1].id })).status, "used");
  assert.equal((await call("party_cast", { codeHash: secondHash, femaleId: females[1].id, maleId: males[0].id })).status, "accepted");
  assert.equal((await call("party_phase", { phase: "closed" })).status, "ok");
  assert.equal((await call("party_phase", { phase: "revealed" })).status, "ok");
  const snapshot = await call("party_snapshot", { view: "stage" });
  assert.equal(snapshot.turnout, 2);
  const ballot = await call("party_snapshot", { view: "ballot" });
  assert.equal(ballot.turnout, null);
  assert.equal(ballot.results, null);
  const winners = (category) => {
    const ids = new Set(nominees.filter((nominee) => nominee.category === category).map((nominee) => nominee.id));
    const results = snapshot.results.filter((result) => ids.has(result.id));
    return results.filter((result) => result.votes > 0 && result.votes === results[0].votes);
  };
  assert.deepEqual(new Set(winners("female").map((result) => result.id)), new Set([females[0].id, females[1].id]));
  assert.deepEqual(winners("male"), [{ id: males[0].id, votes: 2 }]);
});

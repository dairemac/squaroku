import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeProgress } from "../cloud-merge.js";

const C = "squaroku-completed-puzzles-v1", R = "squaroku-dot-results-v1", A = "squaroku-attempts-v1";
const G = "squaroku-guide-seen-v1", T = "squaroku-hide-rotation-tip";
const json = (value) => JSON.stringify(value);

test("progress from two devices combines without losing anything", () => {
  const phone = {
    [C]: json({ "a:3:1": true }), [R]: json({ "a:3:1": 2, "a:3:2": 4 }), [G]: "1",
    [A]: json([{ id: "x", puzzle: "a:3:1", dots: null, startDots: 3 }, { id: "y", puzzle: "a:3:2", dots: 4, startDots: 4 }]),
  };
  const laptop = {
    [C]: json({ "a:3:5": true }), [R]: json({ "a:3:2": 1 }), [T]: "1",
    [A]: json([{ id: "x", puzzle: "a:3:1", dots: 3, startDots: 3, completedDay: 20 }, { id: "z", puzzle: "a:3:5", dots: 0, startDots: 0 }]),
  };
  const { merged, localChanged, remoteChanged } = mergeProgress(phone, laptop);
  assert.ok(localChanged && remoteChanged);
  assert.deepEqual(JSON.parse(merged[C]), { "a:3:5": true, "a:3:1": true });
  assert.deepEqual(JSON.parse(merged[R]), { "a:3:1": 2, "a:3:2": 1 });
  assert.equal(merged[G], "1");
  assert.equal(merged[T], "1");
  const attempts = JSON.parse(merged[A]);
  assert.deepEqual(attempts.map((entry) => entry.id), ["x", "z", "y"]);
  assert.equal(attempts[0].completedDay, 20, "the finished copy of an attempt wins");

  // Either order gives the same progress, and syncing the result again changes nothing.
  const reverse = mergeProgress(laptop, phone).merged;
  for (const key of [C, R, G, T]) assert.deepEqual(JSON.parse(reverse[key]), JSON.parse(merged[key]));
  assert.deepEqual(JSON.parse(reverse[A]).sort((a, b) => a.id.localeCompare(b.id)), [...attempts].sort((a, b) => a.id.localeCompare(b.id)));
  assert.deepEqual(mergeProgress(merged, reverse), { merged, localChanged: false, remoteChanged: false });
});

test("a new account receives this device's progress, and a new device receives the account's", () => {
  const device = { [C]: json({ "a:3:1": true }), [G]: "1" };
  assert.deepEqual(mergeProgress(device, {}), { merged: device, localChanged: false, remoteChanged: true });
  assert.deepEqual(mergeProgress({}, device), { merged: device, localChanged: true, remoteChanged: false });
  assert.deepEqual(mergeProgress({}, {}), { merged: {}, localChanged: false, remoteChanged: false });
});

test("damaged progress on one side is replaced by the other side and never spreads", () => {
  const good = { [C]: json({ "a:3:1": true }), [A]: json([{ id: "x", dots: 1 }]), [R]: json({ "a:3:1": 1 }) };
  const bad = { [C]: "{oops", [A]: json([{ dots: 1 }]), [R]: json({ "a:3:1": -1 }), [G]: "yes" };
  const { merged, localChanged, remoteChanged } = mergeProgress(bad, good);
  assert.deepEqual(merged, { ...good, [G]: "yes" });
  assert.ok(localChanged && !remoteChanged);
  const both = mergeProgress({ [C]: "{oops" }, { [C]: "[]" });
  assert.deepEqual(both, { merged: { [C]: "{oops" }, localChanged: false, remoteChanged: false });
});

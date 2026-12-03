import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../src/" + p, import.meta.url));
test("sky: four WebP star fields are checked in, small, and used by the stylesheet", () => {
  const css = read("style.css").toString("utf8");
  for (const n of [1, 2, 3, 4]) {
    const b = read(`img/sky-${n}.webp`);
    assert.equal(b.subarray(8, 12).toString(), "WEBP");
    assert.ok(b.length < 120 * 1024);
    assert.ok(css.includes(`url("img/sky-${n}.webp")`));
  }
});
test("sky: one fixed layer behind the window and each tab picks one of four", () => {
  assert.match(read("style.css").toString("utf8"), /body::before \{ content: ""; position: fixed; inset: 0; z-index: -1;/);
  assert.match(read("main.js").toString("utf8"), /dataset\.sky = String\(\(TABS\.findIndex/);
});

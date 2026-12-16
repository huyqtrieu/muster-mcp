import assert from "node:assert/strict";
import { test } from "node:test";
import { legacyLibraryHash } from "../src/app/legacy-hash.ts";

test("an old standards address maps to the Library and keeps its query", () => {
  assert.equal(legacyLibraryHash("#/standards"), "#/library");
  assert.equal(legacyLibraryHash("#/standards?kind=rule"), "#/library?kind=rule");
  assert.equal(legacyLibraryHash("#/standards/items/rule%3Aa?kind=rule&page=2"), "#/library/items/rule%3Aa?kind=rule&page=2");
  assert.equal(legacyLibraryHash("#/standards/new"), "#/library/new");
});

test("other addresses are not rewritten", () => {
  assert.equal(legacyLibraryHash("#/workflows"), null);
  assert.equal(legacyLibraryHash("#/library"), null);
  assert.equal(legacyLibraryHash("#/standards-extra"), null);
});

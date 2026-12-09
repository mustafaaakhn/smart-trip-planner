import assert from "node:assert/strict";
import test from "node:test";
import parseWebUrl from "../js/web-url.js";

test("accepts valid http and https URLs", () => {
  assert.equal(parseWebUrl("https://example.com/path")?.href, "https://example.com/path");
  assert.equal(parseWebUrl("http://example.org")?.href, "http://example.org/");
});

test("rejects non-web protocols and invalid values", () => {
  for (const value of ["", null, 123, "not-a-url", "javascript:alert(1)", "ftp://files.example.com"]) {
    assert.equal(parseWebUrl(value), null);
  }
});

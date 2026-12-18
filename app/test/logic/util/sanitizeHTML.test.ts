// @vitest-environment happy-dom
// before DOMPurify loads
import "../../frontend/Util/happyDOMForDOMPurify";
import { sanitizeHTML } from "../../../logic/util/convertHTML";
import { expect, test } from "vitest";

/** The tooltip that a link in a mail gets */
function linkTitle(href: string): string {
  let html = sanitizeHTML(`<p><a href="${href}">link</a></p>`);
  return new DOMParser().parseFromString(html, "text/html").querySelector("a").getAttribute("title");
}

test("The tooltip of a web link shows the domain and the URL", () => {
  let title = linkTitle("https://a.b.d.foo.com/dtghdfhj");
  expect(title).toContain("foo.com");
  expect(title).toContain("https://a.b.d.foo.com/dtghdfhj");
});

test("The tooltip of a mailto: or tel: link shows the address, without \"null\" for the domain", () => {
  let mailTitle = linkTitle("mailto:fred@foo.com");
  expect(mailTitle).not.toContain("null");
  expect(mailTitle).toContain("fred@foo.com");

  let phoneTitle = linkTitle("tel:+491234567");
  expect(phoneTitle).not.toContain("null");
  expect(phoneTitle).toContain("+491234567");
});

/** The `srcset` of an image in a mail */
function srcset(value: string): string {
  let html = sanitizeHTML(`<p><img src="cid:a" srcset="${value}"></p>`);
  return new DOMParser().parseFromString(html, "text/html").querySelector("img").getAttribute("srcset") ?? "";
}

test.each([
  "https://evil.example/b",
  "cid:a 1x, https://evil.example/b 2x",
  "cid:a 1x ,https://evil.example/b",
  "cid:a 1x,https://evil.example/b",
  "cid:a 1x-y,https://evil.example/b",
  "cid:a -1x,https://evil.example/b",
  "cid:a 1x+,https://evil.example/b 2x",
  "cid:a (1x),https://evil.example/b",
])("srcset %s loads no remote image", value => {
  expect(srcset(value)).not.toContain("evil.example");
});

test.each([
  "cid:a 1x, cid:b 2x",
  "cid:a 1x,cid:b 2x",
  "cid:a 100w, data:image/png;base64,AAAA 200w",
])("srcset %s stays", value => {
  expect(srcset(value)).toBe(value);
});

import { describe, expect, it } from "vitest";
import { dataUriBytes, findDataUris, formatBytes, mostOverlapping, onOwnLines, snipMarkdown, webLink } from "../src/format";

const payload = "A".repeat(400);
const uri = `data:image/webp;base64,${payload}`;

describe("findDataUris", () => {
	it("finds long image data inside an embed", () => {
		const text = `before ![snip|420](${uri}) after`;
		expect(findDataUris(text)).toEqual([{ from: 19, to: 19 + uri.length }]);
	});

	it("finds several on one line", () => {
		expect(findDataUris(`![](${uri}) ![](${uri})`)).toHaveLength(2);
	});

	it("ignores short data URIs and other text", () => {
		expect(findDataUris("![](data:image/png;base64,iVBORw0KGgo=) data:text/plain;base64,QUJD")).toEqual([]);
	});
});

describe("dataUriBytes", () => {
	it("decodes the payload length, minus padding", () => {
		expect(dataUriBytes("data:image/png;base64,QUJD")).toBe(3);
		expect(dataUriBytes("data:image/png;base64,QUI=")).toBe(2);
		expect(dataUriBytes("data:image/png;base64,QQ==")).toBe(1);
	});
});

describe("formatBytes", () => {
	it("picks a unit", () => {
		expect(formatBytes(512)).toBe("512 B");
		expect(formatBytes(84 * 1024 + 100)).toBe("84 KB");
		expect(formatBytes(1.5 * 1024 * 1024)).toBe("1.5 MB");
	});
});

describe("snipMarkdown", () => {
	it("sizes the embed to its on-screen width and adds the caption below", () => {
		expect(snipMarkdown(uri, 419.6, "Source: [[book.pdf#page=71]]")).toBe(
			`![snip|420](${uri})\nSource: [[book.pdf#page=71]]`,
		);
	});

	it("leaves the caption out when there isn't one", () => {
		expect(snipMarkdown(uri, 10, null)).toBe(`![snip|10](${uri})`);
	});
});

describe("webLink", () => {
	it("escapes brackets in the title and spaces and parentheses in the URL", () => {
		expect(webLink("https://en.wikipedia.org/wiki/Cell_(biology)", "Cell [biology]")).toBe(
			"[Cell \\[biology\\]](https://en.wikipedia.org/wiki/Cell_%28biology%29)",
		);
		expect(webLink("https://example.com/a b", "")).toBe("[https://example.com/a b](https://example.com/a%20b)");
	});
});

describe("onOwnLines", () => {
	it("starts a new line after existing text and ends with a line break", () => {
		expect(onOwnLines("Some text", "SNIP")).toBe("\nSNIP\n");
		expect(onOwnLines("   ", "SNIP")).toBe("SNIP\n");
		expect(onOwnLines("", "SNIP")).toBe("SNIP\n");
	});
});

describe("mostOverlapping", () => {
	const pages = [
		{ left: 0, top: 0, right: 100, bottom: 100 },
		{ left: 0, top: 110, right: 100, bottom: 210 },
	];

	it("picks the box covering most of the region", () => {
		expect(mostOverlapping({ left: 10, top: 90, right: 50, bottom: 150 }, pages)).toBe(1);
		expect(mostOverlapping({ left: 10, top: 20, right: 50, bottom: 105 }, pages)).toBe(0);
	});

	it("returns -1 when nothing overlaps", () => {
		expect(mostOverlapping({ left: 200, top: 0, right: 300, bottom: 50 }, pages)).toBe(-1);
	});
});

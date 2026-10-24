import { FileView, type TFile, type View } from "obsidian";
import { type Box, mostOverlapping } from "./format";
import type { Region } from "./overlay";

/** Where a snip came from: a vault file (a PDF with its page), or a web page. */
export type SnipSource = { file: TFile; subpath: string } | { url: string; title: string };

/** Electron's `<webview>` element, which the web viewer shows pages in. */
interface WebviewElement extends HTMLElement {
	getURL(): string;
	getTitle(): string;
}

const boxOf = (el: Element): Box => el.getBoundingClientRect();

/** The web page or file shown under `region` in `view`, if there is one to link to. */
export function sourceOf(view: View, region: Region): SnipSource | null {
	const snipped: Box = {
		left: region.left,
		top: region.top,
		right: region.left + region.width,
		bottom: region.top + region.height,
	};

	const webviews = [...view.containerEl.querySelectorAll<WebviewElement>("webview")];
	const webview = webviews[mostOverlapping(snipped, webviews.map(boxOf))];
	if (webview) {
		try {
			const url = webview.getURL();
			if (url) return { url, title: webview.getTitle() };
		} catch {
			// Not attached yet; fall back to the view's saved state.
		}
		const { url } = view.getState() as { url?: unknown };
		if (typeof url === "string" && url) return { url, title: view.getDisplayText() };
	}

	if (view instanceof FileView && view.file) {
		if (view.file.extension !== "pdf") return { file: view.file, subpath: "" };
		const pages = [...view.containerEl.querySelectorAll<HTMLElement>(".page[data-page-number]")];
		const page = pages[mostOverlapping(snipped, pages.map(boxOf))];
		return { file: view.file, subpath: page ? `#page=${page.dataset.pageNumber}` : "" };
	}
	return null;
}

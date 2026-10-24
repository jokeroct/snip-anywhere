import { clipboard, remote } from "electron";
import { MIME_TYPES } from "./format";
import type { Region } from "./overlay";
import type { SnipSettings } from "./settings";

/** The web contents that render `doc`: the main window's, or a popout's. */
function contentsFor(doc: Document) {
	if (!remote) throw new Error("screen capture isn't available in this version of Obsidian");
	if (doc === document) return remote.getCurrentWebContents();
	// A popout window. The user just clicked in it, so it's the focused one.
	const focused = remote.BrowserWindow.getFocusedWindow();
	if (!focused) throw new Error("couldn't find the window to capture");
	return focused.webContents;
}

/** Waits until the window has painted twice, so a just-removed overlay is off the screen. */
async function afterRepaint(win: Window): Promise<void> {
	for (let i = 0; i < 2; i++) await new Promise((resolve) => win.requestAnimationFrame(resolve));
	await new Promise((resolve) => win.setTimeout(resolve, 50));
}

function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const image = createEl("img");
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error("couldn't read the captured image"));
		image.src = src;
	});
}

/**
 * Captures what the window shows in `region` (web pages included, since this is the composited
 * screen) and encodes it as a data URI in the chosen format.
 */
export async function captureRegion(doc: Document, region: Region, settings: SnipSettings): Promise<string> {
	const contents = contentsFor(doc);
	await afterRepaint(doc.defaultView ?? window);

	// capturePage takes device-independent pixels, which are CSS pixels times the window's zoom.
	const zoom = contents.getZoomFactor();
	const captured = await contents.capturePage({
		x: Math.round(region.left * zoom),
		y: Math.round(region.top * zoom),
		width: Math.max(1, Math.round(region.width * zoom)),
		height: Math.max(1, Math.round(region.height * zoom)),
	});
	if (captured.isEmpty()) throw new Error("the capture came back empty");
	const image = await loadImage(captured.toDataURL());

	const standard = settings.resolution === "standard";
	const canvas = createEl("canvas");
	canvas.width = standard ? Math.max(1, Math.round(region.width)) : image.naturalWidth;
	canvas.height = standard ? Math.max(1, Math.round(region.height)) : image.naturalHeight;
	const context = canvas.getContext("2d");
	if (!context) throw new Error("couldn't encode the image");
	context.imageSmoothingQuality = "high";
	context.drawImage(image, 0, 0, canvas.width, canvas.height);
	const lossy = settings.format !== "png";
	return canvas.toDataURL(MIME_TYPES[settings.format], lossy ? settings.quality : undefined);
}

export async function copyText(text: string): Promise<void> {
	// Electron's clipboard works even when the window isn't focused; navigator.clipboard doesn't.
	if (clipboard) clipboard.writeText(text);
	else await navigator.clipboard.writeText(text);
}

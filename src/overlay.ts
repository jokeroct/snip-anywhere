/** A rectangle in the window's viewport, in CSS pixels. */
export interface Region {
	left: number;
	top: number;
	width: number;
	height: number;
}

export interface RegionPick {
	/** Resolves with the dragged rectangle, or null when the pick is cancelled. */
	result: Promise<Region | null>;
	cancel(): void;
}

/** How the line around the dragged rectangle looks. */
export interface SelectionLine {
	/** In CSS pixels. */
	width: number;
	style: "dashed" | "solid";
	/** Any CSS color, or null for the theme's accent color. */
	color: string | null;
}

/** Smallest drag, in CSS pixels, that counts as a selection rather than a stray click. */
const MIN_SIZE = 4;

/**
 * Covers `area` with a crosshair layer and lets the user drag a rectangle on it. Esc, a right-click
 * or resizing the window cancels.
 */
export function pickRegion(area: HTMLElement, line: SelectionLine): RegionPick {
	const doc = area.ownerDocument;
	const win = doc.defaultView ?? window;
	const bounds = area.getBoundingClientRect();

	const overlay = doc.body.createDiv({ cls: "snip-overlay is-idle" });
	overlay.tabIndex = -1;
	overlay.setCssProps({
		"--snip-left": `${bounds.left}px`,
		"--snip-top": `${bounds.top}px`,
		"--snip-width": `${bounds.width}px`,
		"--snip-height": `${bounds.height}px`,
		"--snip-line-width": `${Math.min(Math.max(Math.round(line.width), 1), 10)}px`,
		"--snip-line-style": line.style,
	});
	if (line.color) overlay.setCssProps({ "--snip-line-color": line.color });
	overlay.createDiv({ cls: "snip-hint", text: "Drag to snip · Esc to cancel" });
	const box = overlay.createDiv({ cls: "snip-selection" });
	const size = box.createDiv({ cls: "snip-size" });

	const clampX = (x: number) => Math.min(Math.max(x, bounds.left), bounds.right);
	const clampY = (y: number) => Math.min(Math.max(y, bounds.top), bounds.bottom);
	let start: { x: number; y: number } | null = null;

	const regionTo = (event: MouseEvent): Region => {
		const x = clampX(event.clientX);
		const y = clampY(event.clientY);
		const from = start ?? { x, y };
		return {
			left: Math.min(from.x, x),
			top: Math.min(from.y, y),
			width: Math.abs(x - from.x),
			height: Math.abs(y - from.y),
		};
	};

	const show = (region: Region) => {
		box.setCssProps({
			"--snip-box-left": `${region.left - bounds.left}px`,
			"--snip-box-top": `${region.top - bounds.top}px`,
			"--snip-box-width": `${region.width}px`,
			"--snip-box-height": `${region.height}px`,
		});
		size.setText(`${Math.round(region.width)} × ${Math.round(region.height)}`);
	};

	let finish: (region: Region | null) => void = () => {};
	const result = new Promise<Region | null>((resolve) => {
		finish = (region) => {
			doc.removeEventListener("mousemove", onMove, true);
			doc.removeEventListener("mouseup", onUp, true);
			doc.removeEventListener("keydown", onKey, true);
			win.removeEventListener("resize", onResize);
			overlay.detach();
			finish = () => {};
			resolve(region);
		};
	});

	const onDown = (event: MouseEvent) => {
		if (event.button !== 0) return;
		event.preventDefault();
		start = { x: clampX(event.clientX), y: clampY(event.clientY) };
		overlay.removeClass("is-idle");
		overlay.addClass("is-dragging");
		show(regionTo(event));
	};
	const onMove = (event: MouseEvent) => {
		if (!start) return;
		event.preventDefault();
		show(regionTo(event));
	};
	const onUp = (event: MouseEvent) => {
		if (!start || event.button !== 0) return;
		const region = regionTo(event);
		start = null;
		if (region.width < MIN_SIZE || region.height < MIN_SIZE) {
			overlay.removeClass("is-dragging");
			overlay.addClass("is-idle");
			return;
		}
		finish(region);
	};
	const onKey = (event: KeyboardEvent) => {
		if (event.key !== "Escape") return;
		event.preventDefault();
		event.stopPropagation();
		finish(null);
	};
	const onResize = () => finish(null);

	overlay.addEventListener("mousedown", onDown);
	overlay.addEventListener("contextmenu", (event) => {
		event.preventDefault();
		finish(null);
	});
	doc.addEventListener("mousemove", onMove, true);
	doc.addEventListener("mouseup", onUp, true);
	doc.addEventListener("keydown", onKey, true);
	win.addEventListener("resize", onResize);
	// Take focus from a web page, so Esc reaches this document.
	overlay.focus();

	return { result, cancel: () => finish(null) };
}

import { type EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from "@codemirror/view";
import { setIcon } from "obsidian";
import { dataUriBytes, findDataUris, formatBytes } from "./format";

/** Stands in for a long `data:image/…` run. Clicking it puts the cursor inside, which shows the text. */
class ChipWidget extends WidgetType {
	constructor(private readonly bytes: number) {
		super();
	}

	eq(other: ChipWidget): boolean {
		return other.bytes === this.bytes;
	}

	toDOM(view: EditorView): HTMLElement {
		const chip = createSpan({ cls: "snip-chip", attr: { "aria-label": "Show the image data" } });
		setIcon(chip.createSpan({ cls: "snip-chip-icon" }), "image");
		chip.createSpan({ text: `snip · ${formatBytes(this.bytes)}` });
		chip.addEventListener("mousedown", (event) => {
			event.preventDefault();
			event.stopPropagation();
			view.dispatch({ selection: { anchor: view.posAtDOM(chip) + 1 } });
			view.focus();
		});
		return chip;
	}

	ignoreEvent(): boolean {
		return true;
	}
}

/** A selection reaching inside the run (not just touching or covering it) shows its text. */
function isOpen(state: EditorState, from: number, to: number): boolean {
	return state.selection.ranges.some(
		(range) => (range.from > from && range.from < to) || (range.to > from && range.to < to),
	);
}

function chips(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const { doc } = view.state;
	let lastLine = 0;
	for (const { from, to } of view.visibleRanges) {
		for (let n = Math.max(doc.lineAt(from).number, lastLine + 1); n <= doc.lineAt(to).number; n++) {
			const line = doc.line(n);
			lastLine = n;
			for (const span of findDataUris(line.text)) {
				const start = line.from + span.from;
				const end = line.from + span.to;
				if (isOpen(view.state, start, end)) continue;
				const bytes = dataUriBytes(line.text.slice(span.from, span.to));
				builder.add(start, end, Decoration.replace({ widget: new ChipWidget(bytes) }));
			}
		}
	}
	return builder.finish();
}

const chipPlugin = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;

		constructor(view: EditorView) {
			this.decorations = chips(view);
		}

		update(update: ViewUpdate): void {
			if (update.docChanged || update.viewportChanged || update.selectionSet) this.decorations = chips(update.view);
		}
	},
	{ decorations: (plugin) => plugin.decorations },
);

/** Folds inline image data into chips; the arrow keys step over a chip rather than into it. */
export const foldImageData = [
	chipPlugin,
	EditorView.atomicRanges.of((view) => view.plugin(chipPlugin)?.decorations ?? Decoration.none),
];

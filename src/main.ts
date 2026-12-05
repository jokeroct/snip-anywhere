import type { Extension } from "@codemirror/state";
import { ItemView, MarkdownView, Notice, Plugin, type View, type WorkspaceLeaf } from "obsidian";
import { captureRegion, copyText } from "./capture";
import { foldImageData } from "./fold";
import { dataUriBytes, formatBytes, onOwnLines, snipMarkdown, webLink } from "./format";
import { type RegionPick, pickRegion } from "./overlay";
import { DEFAULT_SETTINGS, type SnipSettings, SnipSettingTab } from "./settings";
import { type SnipSource, sourceOf } from "./source";

/** Views with nothing to snip. */
const SKIPPED_VIEWS = new Set(["empty"]);

export default class SnipAnywherePlugin extends Plugin {
	settings: SnipSettings = { ...DEFAULT_SETTINGS };
	/** Markdown tabs, most recently active first. A snip goes into the first one still open. */
	private recentNotes: WorkspaceLeaf[] = [];
	/** The snip button in each tab's header. */
	private buttons = new Map<View, HTMLElement>();
	private editorExtensions: Extension[] = [];
	private pick: RegionPick | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.addSettingTab(new SnipSettingTab(this.app, this));
		this.registerEditorExtension(this.editorExtensions);
		this.applyFold();

		const { workspace } = this.app;
		workspace.onLayoutReady(() => {
			const note = workspace.getActiveViewOfType(MarkdownView);
			if (note) this.remember(note.leaf);
			this.addButtons();
		});
		this.registerEvent(workspace.on("layout-change", () => this.addButtons()));
		this.registerEvent(
			workspace.on("active-leaf-change", (leaf) => {
				if (leaf?.view instanceof MarkdownView) this.remember(leaf);
				this.addButtons();
			}),
		);

		this.addCommand({
			id: "snip-region",
			name: "Snip a region of the current tab",
			checkCallback: (checking) => {
				const view = workspace.getActiveViewOfType(ItemView);
				if (!view || this.pick) return false;
				if (!checking) void this.snip(view.leaf);
				return true;
			},
		});
	}

	onunload(): void {
		this.pick?.cancel();
		for (const button of this.buttons.values()) button.detach();
		this.buttons.clear();
	}

	async loadSettings(): Promise<void> {
		this.settings = { ...DEFAULT_SETTINGS, ...((await this.loadData()) as Partial<SnipSettings> | null) };
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	/** Turns the editor's image-data chips on or off to match the setting. */
	applyFold(): void {
		this.editorExtensions.length = 0;
		if (this.settings.fold) this.editorExtensions.push(foldImageData);
		this.app.workspace.updateOptions();
	}

	/** Adds the snip button to every tab in the main area and popout windows that doesn't have one yet. */
	private addButtons(): void {
		const { workspace } = this.app;
		for (const [view, button] of this.buttons) {
			if (view.containerEl.isConnected) continue;
			button.detach();
			this.buttons.delete(view);
		}
		workspace.iterateAllLeaves((leaf) => {
			const { view } = leaf;
			if (!(view instanceof ItemView) || this.buttons.has(view) || SKIPPED_VIEWS.has(view.getViewType())) return;
			const root = leaf.getRoot();
			if (root === workspace.leftSplit || root === workspace.rightSplit) return;
			this.buttons.set(view, view.addAction("square-dashed", "Snip a region", () => void this.snip(view.leaf)));
		});
	}

	private remember(leaf: WorkspaceLeaf): void {
		this.recentNotes = [leaf, ...this.recentNotes.filter((l) => l !== leaf)].slice(0, 20);
	}

	/** The note most recently worked in that's still open, other than the tab being snipped. */
	private targetNote(snipped: WorkspaceLeaf): MarkdownView | null {
		const open = new Set<WorkspaceLeaf>();
		this.app.workspace.iterateAllLeaves((leaf) => void open.add(leaf));
		for (const leaf of this.recentNotes) {
			if (leaf !== snipped && open.has(leaf) && leaf.view instanceof MarkdownView && leaf.view.file) return leaf.view;
		}
		return null;
	}

	/** Lets the user drag a rectangle on the tab, then copies the snip and pastes it into the last note. */
	async snip(leaf: WorkspaceLeaf): Promise<void> {
		const { view } = leaf;
		if (this.pick || !(view instanceof ItemView)) return;
		const { lineWidth, lineStyle, lineColor, customColor } = this.settings;
		this.pick = pickRegion(view.contentEl, {
			width: lineWidth,
			style: lineStyle,
			color: lineColor === "custom" ? customColor : null,
		});
		const region = await this.pick.result;
		this.pick = null;
		if (!region) return;

		try {
			const source = sourceOf(view, region);
			const dataUri = await captureRegion(view.contentEl.ownerDocument, region, this.settings);
			const target = this.settings.autoInsert ? this.targetNote(leaf) : null;
			const caption = this.settings.caption ? this.caption(source, target?.file?.path ?? "") : null;
			const text = snipMarkdown(dataUri, region.width, caption);
			await copyText(text);
			const size = formatBytes(dataUriBytes(dataUri));
			if (!this.settings.autoInsert) {
				new Notice(`Snip copied (${size}).`);
				return;
			}
			if (!target?.file) {
				new Notice(`Snip copied (${size}). Open a note and paste it there.`);
				return;
			}
			await this.insert(target, text);
			new Notice(`Snip added to “${target.file.basename}” and copied (${size}).`);
		} catch (error) {
			new Notice(`Couldn't snip: ${error instanceof Error ? error.message : String(error)}`);
		}
	}

	/** "Source: …" linking back to the web page, PDF page or file the snip came from. */
	private caption(source: SnipSource | null, notePath: string): string | null {
		if (!source) return null;
		if ("url" in source) return `Source: ${webLink(source.url, source.title)}`;
		// A plain link, not an embed of the whole file.
		const link = this.app.fileManager.generateMarkdownLink(source.file, notePath, source.subpath).replace(/^!/, "");
		return `Source: ${link}`;
	}

	/** Inserts at the note's cursor, like a paste, without replacing any selected text. */
	private async insert(note: MarkdownView, text: string): Promise<void> {
		if (note.getMode() === "source") {
			const { editor } = note;
			const at = editor.getCursor("to");
			const insert = onOwnLines(editor.getLine(at.line).slice(0, at.ch), text);
			editor.replaceRange(insert, at);
			// The next snip goes after this one.
			editor.setCursor(editor.offsetToPos(editor.posToOffset(at) + insert.length));
			return;
		}
		// Reading view has no cursor, so the snip goes at the end.
		if (!note.file) return;
		await this.app.vault.process(note.file, (data) => `${data}${data === "" || data.endsWith("\n") ? "" : "\n"}${text}\n`);
	}
}

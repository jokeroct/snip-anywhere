// The parts of Electron this plugin uses. Obsidian's desktop app provides the module at runtime,
// including `remote`, so the full Electron typings aren't needed.
declare module "electron" {
	interface Rectangle {
		x: number;
		y: number;
		width: number;
		height: number;
	}

	interface NativeImage {
		isEmpty(): boolean;
		toDataURL(): string;
	}

	interface WebContents {
		capturePage(rect?: Rectangle): Promise<NativeImage>;
		getZoomFactor(): number;
	}

	export const remote:
		| {
				getCurrentWebContents(): WebContents;
				BrowserWindow: { getFocusedWindow(): { webContents: WebContents } | null };
		  }
		| undefined;

	export const clipboard: { writeText(text: string): void } | undefined;
}

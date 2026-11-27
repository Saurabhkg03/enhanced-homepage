import { AbstractInputSuggest, App, TAbstractFile, TFile, TFolder } from "obsidian";

export type FileSuggestFilter = "all" | "markdown" | "folder" | "file";

export class VaultPathSuggest extends AbstractInputSuggest<TAbstractFile> {
    private filter: FileSuggestFilter;
    private onSelectValue?: (path: string) => void;

    constructor(
        app: App,
        inputEl: HTMLInputElement,
        filter: FileSuggestFilter = "all",
        onSelectValue?: (path: string) => void
    ) {
        super(app, inputEl);
        this.filter = filter;
        this.onSelectValue = onSelectValue;
        this.limit = 40;
    }

    protected getSuggestions(query: string): TAbstractFile[] {
        const q = query.trim().toLowerCase();
        const all = this.app.vault.getAllLoadedFiles();
        const results: TAbstractFile[] = [];

        for (let i = 0; i < all.length; i++) {
            const entry = all[i];
            if (entry.path === "/") continue;

            if (this.filter === "folder" && !(entry instanceof TFolder)) continue;
            if (this.filter === "file" && !(entry instanceof TFile)) continue;
            if (this.filter === "markdown" && (!(entry instanceof TFile) || entry.extension !== "md")) continue;

            if (!q || entry.path.toLowerCase().includes(q)) {
                results.push(entry);
                if (results.length >= this.limit) break;
            }
        }
        return results;
    }

    renderSuggestion(item: TAbstractFile, el: HTMLElement): void {
        el.setText(item.path);
    }

    selectSuggestion(item: TAbstractFile): void {
        this.setValue(item.path);
        this.onSelectValue?.(item.path);
        this.close();
    }
}

export class NoteHeadingSuggest extends AbstractInputSuggest<string> {
    private getNotePath: () => string;
    private onSelectValue?: (heading: string) => void;

    constructor(
        app: App,
        inputEl: HTMLInputElement,
        getNotePath: () => string,
        onSelectValue?: (heading: string) => void
    ) {
        super(app, inputEl);
        this.getNotePath = getNotePath;
        this.onSelectValue = onSelectValue;
        this.limit = 40;
    }

    protected getSuggestions(query: string): string[] {
        const notePath = this.getNotePath().trim();
        if (!notePath) return [];
        const file = this.app.vault.getAbstractFileByPath(notePath);
        if (!(file instanceof TFile)) return [];
        const cache = this.app.metadataCache.getFileCache(file);
        const headings = cache?.headings || [];
        const q = query.trim().toLowerCase();
        return headings
            .map((h) => h.heading)
            .filter((h) => !q || h.toLowerCase().includes(q));
    }

    renderSuggestion(item: string, el: HTMLElement): void {
        el.setText(item);
    }

    selectSuggestion(item: string): void {
        this.setValue(item);
        this.onSelectValue?.(item);
        this.close();
    }
}

import { BaseWidget } from "./BaseWidget";
import { setIcon, TFile } from "obsidian";
import { AppWithInternals, BookmarkItem } from "../types/obsidian-internal";

interface ResolvedBookmark {
    title: string;
    path: string;
    file: TFile | null;
    metaText: string;
}

export class PinnedWidget extends BaseWidget {
    private lastSignature = "";

    constructor() {
        super({
            id: "pinned",
            kind: "pinned",
            name: "Pinned",
            description: "Shows your bookmarked notes",
            icon: "pin",
            defaultW: 4,
            defaultH: 6,
            minW: 3,
            minH: 4
        });
    }

    protected hasViewAllAction(): boolean {
        return true;
    }

    protected onViewAllClick(): void {
        (this.app as AppWithInternals).commands?.executeCommandById?.("bookmarks:open");
    }

    refresh(): void {
        this.renderIntoContainer(true);
    }

    render(): void {
        this.lastSignature = "";
        this.renderIntoContainer(false);
    }

    private renderIntoContainer(isRefresh: boolean): void {
        const cfg = this.getPlacementConfig<{ limit?: number }>();
        const limit = Math.max(1, Math.min(30, Number(cfg.limit) || 6));

        const bookmarks: Array<BookmarkItem & { path: string }> = [];
        const bookmarksPlugin = (this.app as AppWithInternals).internalPlugins?.plugins?.bookmarks?.instance;

        if (bookmarksPlugin && bookmarksPlugin.getBookmarks) {
            const all = bookmarksPlugin.getBookmarks();
            for (let i = 0; i < all.length && bookmarks.length < limit; i++) {
                const b = all[i];
                if (b.type === "file" && b.path) {
                    bookmarks.push({ ...b, path: b.path });
                }
            }
        }

        const resolved: ResolvedBookmark[] = bookmarks.map((bookmark) => {
            const title = bookmark.title || bookmark.path.split("/").pop()?.replace(".md", "") || bookmark.path;
            const abstractFile = this.app.vault.getAbstractFileByPath(bookmark.path);
            const file = abstractFile instanceof TFile ? abstractFile : null;
            let metaText = "#pinned";

            if (file) {
                const cache = this.app.metadataCache.getFileCache(file);
                metaText = cache?.tags && cache.tags.length > 0 ? cache.tags[0].tag : "Note";
            }

            return { title, path: bookmark.path, file, metaText };
        });

        const signature = `${limit}:${resolved.map((r) => `${r.path}:${r.title}:${r.metaText}`).join("|")}`;
        if (isRefresh && signature === this.lastSignature) {
            return;
        }
        this.lastSignature = signature;

        this.bodyEl.empty();
        const listEl = this.bodyEl.createDiv({ cls: "hometab-recent-notes-list" });

        if (resolved.length === 0) {
            const emptyEl = listEl.createDiv({ cls: "hometab-rich-empty-state" });
            const iconBadge = emptyEl.createDiv({ cls: "hometab-empty-icon-badge" });
            setIcon(iconBadge, "bookmark");
            emptyEl.createDiv({ cls: "hometab-empty-title", text: "No pinned notes" });
            emptyEl.createDiv({
                cls: "hometab-empty-guidance",
                text: "Right-click any file in your file explorer and choose 'Bookmark' to pin it here."
            });
            return;
        }

        const frag = createFragment();
        for (const item of resolved) {
            const itemEl = createDiv({ cls: "hometab-list-item" });
            const iconEl = itemEl.createDiv({ cls: "hometab-list-item-icon" });
            setIcon(iconEl, "pin");

            const infoEl = itemEl.createDiv({ cls: "hometab-list-item-info" });
            infoEl.createDiv({ cls: "hometab-list-item-title", text: item.title });
            infoEl.createDiv({ cls: "hometab-list-item-meta hometab-tag-meta", text: item.metaText });

            if (item.file) {
                const targetFile = item.file;
                itemEl.addEventListener("click", () => {
                    void this.app.workspace.getLeaf(false).openFile(targetFile);
                });
            }
            frag.appendChild(itemEl);
        }

        listEl.appendChild(frag);
    }
}

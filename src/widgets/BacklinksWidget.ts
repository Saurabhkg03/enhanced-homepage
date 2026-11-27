import { BaseWidget } from "./BaseWidget";
import { TFile, setIcon } from "obsidian";
import { selectTopK, yieldToMain } from "../utils/performance";
import { AppWithInternals } from "../types/obsidian-internal";

interface BacklinkEntry {
    path: string;
    count: number;
}

export class BacklinksWidget extends BaseWidget {
    private lastSignature = "";

    constructor() {
        super({
            id: "backlinks",
            kind: "backlinks",
            name: "Most Connected Notes",
            description: "Notes with the highest number of backlinks",
            icon: "link",
            defaultW: 6,
            defaultH: 5,
            minW: 3,
            minH: 4
        });
    }

    protected hasViewAllAction(): boolean {
        return true;
    }

    protected onViewAllClick(): void {
        (this.app as AppWithInternals).commands?.executeCommandById?.("backlink:open");
    }

    refresh(): void {
        void this.renderIntoContainer(true);
    }

    async render(): Promise<void> {
        this.lastSignature = "";
        await this.renderIntoContainer(false);
    }

    private async renderIntoContainer(isRefresh: boolean): Promise<void> {
        this.showLoading("Loading backlinks...");
        await yieldToMain();
        const cfg = this.getPlacementConfig<{ limit?: number }>();
        const limit = Math.max(1, Math.min(30, Number(cfg.limit) || 5));

        const resolvedLinks = this.app.metadataCache?.resolvedLinks || {};
        const backlinkCounts = new Map<string, number>();

        for (const sourcePath in resolvedLinks) {
            const targets = resolvedLinks[sourcePath];
            if (!targets) continue;
            for (const targetPath in targets) {
                const count = targets[targetPath];
                if (count > 0) {
                    backlinkCounts.set(targetPath, (backlinkCounts.get(targetPath) || 0) + count);
                }
            }
        }

        const topEntries = selectTopK(
            Array.from(backlinkCounts.entries()).map(([path, count]): BacklinkEntry => ({ path, count })),
            limit,
            (a, b) => b.count - a.count
        );

        const items: { file: TFile; count: number }[] = [];
        for (const entry of topEntries) {
            const file = this.app.vault.getAbstractFileByPath(entry.path);
            if (file instanceof TFile) {
                items.push({ file, count: entry.count });
            }
        }

        let signature = "";
        let fallbackFiles: TFile[] = [];

        if (items.length > 0) {
            signature = `${limit}:links:` + items.map((i) => `${i.file.path}:${i.count}`).join("|");
        } else {
            const allMd = this.app.vault.getMarkdownFiles();
            fallbackFiles = selectTopK(allMd, limit, (a, b) => b.stat.mtime - a.stat.mtime);
            signature = `${limit}:fallback:` + fallbackFiles.map((f) => f.path).join("|");
        }

        if (isRefresh && signature === this.lastSignature) return;
        this.lastSignature = signature;

        this.bodyEl.empty();
        const listEl = this.bodyEl.createDiv({ cls: "hometab-backlinks-list" });
        const frag = createFragment();

        if (items.length === 0) {
            if (fallbackFiles.length === 0) {
                const emptyEl = listEl.createDiv({ cls: "hometab-rich-empty-state" });
                const iconBadge = emptyEl.createDiv({ cls: "hometab-empty-icon-badge" });
                setIcon(iconBadge, "link-2-off");
                emptyEl.createDiv({ cls: "hometab-empty-title", text: "No connections found" });
                emptyEl.createDiv({ cls: "hometab-empty-guidance", text: "Use `[[Note Name]]` wikilinks inside your notes to build connections." });
                return;
            }

            for (const file of fallbackFiles) {
                const itemEl = createDiv({ cls: "hometab-backlink-item" });
                const iconEl = itemEl.createDiv({ cls: "hometab-backlink-icon" });
                setIcon(iconEl, "file-text");
                itemEl.createDiv({ cls: "hometab-backlink-title", text: file.basename });
                const badgeEl = itemEl.createDiv({ cls: "hometab-backlink-badge" });
                badgeEl.createSpan({ text: "0 links" });
                itemEl.addEventListener("click", () => void this.app.workspace.getLeaf(false).openFile(file));
                frag.appendChild(itemEl);
            }
            listEl.appendChild(frag);
            return;
        }

        for (const item of items) {
            const itemEl = createDiv({ cls: "hometab-backlink-item" });
            const iconEl = itemEl.createDiv({ cls: "hometab-backlink-icon" });
            setIcon(iconEl, "file-text");
            itemEl.createDiv({ cls: "hometab-backlink-title", text: item.file.basename });

            const badgeEl = itemEl.createDiv({ cls: "hometab-backlink-badge" });
            const badgeIcon = badgeEl.createDiv({ cls: "hometab-backlink-badge-icon" });
            setIcon(badgeIcon, "link");
            badgeEl.createSpan({ text: `${item.count} ${item.count === 1 ? "link" : "links"}` });

            itemEl.addEventListener("click", () => void this.app.workspace.getLeaf(false).openFile(item.file));
            frag.appendChild(itemEl);
        }

        listEl.appendChild(frag);
    }
}

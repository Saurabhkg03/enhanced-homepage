import { BaseWidget } from "./BaseWidget";
import { setIcon, TFile } from "obsidian";
import { selectTopK, yieldToMain } from "../utils/performance";
import { AppWithInternals } from "../types/obsidian-internal";

interface RecentNotesConfig {
    limit?: number;
    sortBy?: "mtime" | "ctime";
    includeFolders?: string[];
    excludeFolders?: string[];
    showFolder?: boolean;
}

export class RecentNotesWidget extends BaseWidget {
    private lastSignature = "";

    constructor() {
        super({
            id: "recent-notes",
            kind: "recent-notes",
            name: "Recent Notes",
            description: "Fast access to recently modified or newly created notes",
            icon: "clock",
            defaultW: 4,
            defaultH: 7,
            minW: 3,
            minH: 4
        });
    }

    protected hasViewAllAction(): boolean {
        return true;
    }

    protected onViewAllClick(): void {
        (this.app as AppWithInternals).commands?.executeCommandById?.("file-explorer:open");
    }

    refresh(): void {
        void this.renderIntoContainer(true);
    }

    async render(): Promise<void> {
        this.lastSignature = "";
        await this.renderIntoContainer(false);
    }

    private async renderIntoContainer(isRefresh: boolean): Promise<void> {
        this.showLoading("Loading notes...");
        await yieldToMain();
        const cfg = this.getPlacementConfig<RecentNotesConfig>();
        const limit = Math.max(1, Math.min(30, Number(cfg.limit) || 6));
        const sortBy = cfg.sortBy === "ctime" ? "ctime" : "mtime";
        const showFolder = cfg.showFolder !== false;
        const includes = (cfg.includeFolders || []).map((f) => f.replace(/^\/+|\/+$/g, "")).filter(Boolean);
        const excludes = (cfg.excludeFolders || []).map((f) => f.replace(/^\/+|\/+$/g, "")).filter(Boolean);

        const allFiles = this.app.vault.getMarkdownFiles();
        const filtered = (includes.length === 0 && excludes.length === 0)
            ? allFiles
            : allFiles.filter((file) => {
                if (includes.length > 0 && !includes.some((inc) => file.path.startsWith(inc + "/") || file.parent?.path === inc)) {
                    return false;
                }
                if (excludes.some((exc) => file.path.startsWith(exc + "/") || file.parent?.path === exc)) {
                    return false;
                }
                return true;
            });

        const recentFiles = selectTopK(filtered, limit, (a, b) => b.stat[sortBy] - a.stat[sortBy]);
        const now = Date.now();
        const items: { file: TFile; timeAgo: string; folder: string }[] = recentFiles.map((file) => ({
            file,
            timeAgo: this.formatTimeAgo(file.stat[sortBy], now),
            folder: file.parent && file.parent.path !== "/" ? file.parent.path : ""
        }));

        const signature = `${limit}:${sortBy}:${showFolder}:${items.map((i) => `${i.file.path}:${i.timeAgo}`).join("|")}`;
        if (isRefresh && signature === this.lastSignature) {
            return;
        }
        this.lastSignature = signature;

        this.bodyEl.empty();
        const listEl = this.bodyEl.createDiv({ cls: "hometab-recent-notes-list" });

        if (items.length === 0) {
            const emptyEl = listEl.createDiv({ cls: "hometab-rich-empty-state" });
            const iconBadge = emptyEl.createDiv({ cls: "hometab-empty-icon-badge" });
            setIcon(iconBadge, "file-plus");
            emptyEl.createDiv({ cls: "hometab-empty-title", text: "No matching notes" });
            emptyEl.createDiv({
                cls: "hometab-empty-guidance",
                text: includes.length > 0
                    ? "No notes found in your included folders. Adjust filters in settings."
                    : "Create your first note to start building your digital garden."
            });
            return;
        }

        const frag = createFragment();
        for (const { file, timeAgo, folder } of items) {
            const itemEl = createDiv({ cls: "hometab-list-item" });

            const iconEl = itemEl.createDiv({ cls: "hometab-list-item-icon" });
            setIcon(iconEl, "file-text");

            const infoEl = itemEl.createDiv({ cls: "hometab-list-item-info" });
            const titleCol = infoEl.createDiv({ cls: "hometab-list-item-text-col" });
            titleCol.createDiv({ cls: "hometab-list-item-title", text: file.basename });
            if (showFolder && folder) {
                titleCol.createDiv({ cls: "hometab-list-item-folder", text: folder });
            }
            infoEl.createDiv({ cls: "hometab-list-item-meta", text: timeAgo });

            itemEl.addEventListener("click", () => {
                void this.app.workspace.getLeaf(false).openFile(file);
            });
            frag.appendChild(itemEl);
        }

        listEl.appendChild(frag);
    }

    private formatTimeAgo(timestamp: number, now: number): string {
        const diff = Math.max(0, now - timestamp);
        const minutes = Math.floor(diff / 60000);
        if (minutes < 1) return "Now";
        if (minutes < 60) return `${minutes}m`;
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return `${hours}h`;
        const days = Math.floor(hours / 24);
        if (days === 1) return "Yesterday";
        return `${days}d`;
    }
}

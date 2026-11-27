import { BaseWidget } from "./BaseWidget";
import { Notice, setIcon, TFile, TFolder } from "obsidian";
import { AppWithInternals, FileExplorerPluginInstance } from "../types/obsidian-internal";

export interface QuickAccessTile {
    id: string;
    path: string;
    label: string;
    icon: string;
}

interface QuickAccessConfig {
    columns?: number;
    items?: QuickAccessTile[];
}

export class QuickAccessWidget extends BaseWidget {
    constructor() {
        super({
            id: "quick-access",
            kind: "quick-access",
            name: "Quick Access",
            description: "Pinned notes, folders, or attachments as interactive icon tiles",
            icon: "zap",
            defaultW: 4,
            defaultH: 6,
            minW: 3,
            minH: 3
        });
    }

    render(): void {
        const cfg = this.getPlacementConfig<QuickAccessConfig>();
        const cols = Math.max(2, Math.min(6, Number(cfg.columns) || 3));
        const items = (cfg.items || []).filter((i) => i.path?.trim());

        if (items.length === 0) {
            const emptyEl = this.bodyEl.createDiv({ cls: "hometab-rich-empty-state" });
            const iconBadge = emptyEl.createDiv({ cls: "hometab-empty-icon-badge" });
            setIcon(iconBadge, "zap");
            emptyEl.createDiv({ cls: "hometab-empty-title", text: "No Quick Access tiles yet" });
            emptyEl.createDiv({
                cls: "hometab-empty-guidance",
                text: "Pin your favorite notes, folders, or attachments for 1-click access."
            });
            const btn = emptyEl.createDiv({ cls: "hometab-empty-action-btn" });
            setIcon(btn.createSpan({ cls: "hometab-btn-icon" }), "plus");
            btn.createSpan({ text: "Add Tiles" });
            btn.addEventListener("click", () => this.context?.openConfigModal());
            return;
        }

        const gridEl = this.bodyEl.createDiv({ cls: "hometab-qa-tiles-grid" });
        gridEl.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;

        const frag = createFragment();
        for (const item of items) {
            const target = this.app.vault.getAbstractFileByPath(item.path);
            const isFolder = target instanceof TFolder;
            const exists = !!target;

            const tile = createDiv({
                cls: `hometab-qa-tile${exists ? "" : " is-missing"}`,
                attr: { title: item.path }
            });

            const iconEl = tile.createDiv({ cls: "hometab-qa-tile-icon" });
            setIcon(iconEl, item.icon || (isFolder ? "folder" : "file-text"));

            const displayName =
                item.label?.trim() ||
                item.path.split("/").pop()?.replace(/\.md$/i, "") ||
                item.path;

            tile.createDiv({ text: displayName, cls: "hometab-qa-tile-label" });

            tile.addEventListener("click", () => {
                if (target instanceof TFile) {
                    void this.app.workspace.getLeaf(false).openFile(target);
                } else if (target instanceof TFolder) {
                    const fileExplorer = (this.app as AppWithInternals).internalPlugins?.getPluginById?.<FileExplorerPluginInstance>("file-explorer")?.instance;
                    if (fileExplorer?.revealInFolder) {
                        fileExplorer.revealInFolder(target);
                    } else {
                        new Notice(`Folder: ${target.path}`);
                    }
                } else {
                    new Notice(`Path not found: ${item.path}`);
                }
            });

            frag.appendChild(tile);
        }

        gridEl.appendChild(frag);
    }
}

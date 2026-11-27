import { BaseWidget } from "./BaseWidget";
import { Notice, setIcon } from "obsidian";
import { selectTopK } from "../utils/performance";
import { AppWithInternals, GlobalSearchPluginInstance, MetadataCacheWithTags } from "../types/obsidian-internal";

const TAG_COLORS = [
    { bg: "rgba(139, 92, 246, 0.12)", border: "rgba(139, 92, 246, 0.3)", text: "#a78bfa" },
    { bg: "rgba(16, 185, 129, 0.12)", border: "rgba(16, 185, 129, 0.3)", text: "#34d399" },
    { bg: "rgba(249, 115, 22, 0.12)", border: "rgba(249, 115, 22, 0.3)", text: "#fb923c" },
    { bg: "rgba(59, 130, 246, 0.12)", border: "rgba(59, 130, 246, 0.3)", text: "#60a5fa" },
    { bg: "rgba(236, 72, 153, 0.12)", border: "rgba(236, 72, 153, 0.3)", text: "#f472b6" },
    { bg: "rgba(20, 184, 166, 0.12)", border: "rgba(20, 184, 166, 0.3)", text: "#2dd4bf" }
];

export class TagsWidget extends BaseWidget {
    private lastSignature = "";

    constructor() {
        super({
            id: "tags",
            kind: "tags",
            name: "Recently Used Tags",
            description: "Shows your most used tags",
            icon: "tag",
            defaultW: 6,
            defaultH: 5,
            minW: 3,
            minH: 3
        });
    }

    protected hasViewAllAction(): boolean {
        return true;
    }

    protected onViewAllClick(): void {
        (this.app as AppWithInternals).commands?.executeCommandById?.("tag-pane:open");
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
        const limit = Math.max(1, Math.min(40, Number(cfg.limit) || 14));

        const tags: Record<string, number> = (this.app.metadataCache as MetadataCacheWithTags).getTags?.() || {};
        const sortedTags = selectTopK(Object.entries(tags), limit, (a, b) => b[1] - a[1]);

        const signature = `${limit}:${sortedTags.map(([tag, count]) => `${tag}:${count}`).join("|")}`;
        if (isRefresh && signature === this.lastSignature) return;
        this.lastSignature = signature;

        this.bodyEl.empty();
        const tagsContainer = this.bodyEl.createDiv({ cls: "hometab-tags-grid" });

        if (sortedTags.length === 0) {
            const emptyEl = tagsContainer.createDiv({ cls: "hometab-rich-empty-state" });
            const iconBadge = emptyEl.createDiv({ cls: "hometab-empty-icon-badge" });
            setIcon(iconBadge, "tag");
            emptyEl.createDiv({ cls: "hometab-empty-title", text: "No tags found" });
            emptyEl.createDiv({ cls: "hometab-empty-guidance", text: "Add `#tag` keywords inside your notes to discover them here." });
            return;
        }

        const frag = createFragment();
        let colorIdx = 0;
        for (const [tag, count] of sortedTags) {
            const color = TAG_COLORS[colorIdx % TAG_COLORS.length];
            colorIdx++;

            const tagEl = createDiv({ cls: "hometab-tag-pill" });
            tagEl.style.backgroundColor = color.bg;
            tagEl.style.borderColor = color.border;

            const iconEl = tagEl.createDiv({ cls: "hometab-tag-icon" });
            setIcon(iconEl, "hashtag");
            iconEl.style.color = color.text;

            const cleanTagName = tag.replace(/^#/, "");
            const nameEl = tagEl.createSpan({ cls: "hometab-tag-name", text: cleanTagName });
            nameEl.style.color = color.text;

            tagEl.createSpan({ cls: "hometab-tag-count", text: `${count}` });

            tagEl.addEventListener("click", () => {
                const searchPlugin = (this.app as AppWithInternals).internalPlugins?.getPluginById?.<GlobalSearchPluginInstance>("global-search");
                if (searchPlugin?.enabled && searchPlugin?.instance) {
                    searchPlugin.instance.openGlobalSearch?.(`tag:${tag}`);
                } else {
                    new Notice("The core Search plugin is currently disabled.");
                }
            });
            frag.appendChild(tagEl);
        }

        tagsContainer.appendChild(frag);
    }
}

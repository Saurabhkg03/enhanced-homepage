import { BaseWidget } from "./BaseWidget";
import { MarkdownRenderer, setIcon, TFile } from "obsidian";

interface NoteEmbedConfig {
    notePath?: string;
    sectionHeading?: string;
    hideFrontmatter?: boolean;
}

export class NoteEmbedWidget extends BaseWidget {
    private renderSeq = 0;

    constructor() {
        super({
            id: "note-embed",
            kind: "note-embed",
            name: "Note Embed",
            description: "Render any note or specific heading section directly inside your dashboard",
            icon: "file-code-2",
            defaultW: 6,
            defaultH: 7,
            minW: 3,
            minH: 4
        });
    }

    protected renderHeaderActions(actionsEl: HTMLElement): void {
        const openBtn = actionsEl.createEl("button", {
            cls: "hometab-widget-icon-btn clickable-icon",
            attr: { title: "Open note", "aria-label": "Open note" }
        });
        setIcon(openBtn, "external-link");
        openBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const cfg = this.getPlacementConfig<NoteEmbedConfig>();
            if (!cfg.notePath) return;
            const file = this.app.vault.getAbstractFileByPath(cfg.notePath);
            if (file instanceof TFile) {
                void this.app.workspace.getLeaf(false).openFile(file);
            }
        });
    }

    refresh(changedPaths?: ReadonlySet<string>): void {
        if (changedPaths) {
            const cfg = this.getPlacementConfig<NoteEmbedConfig>();
            const path = cfg.notePath?.trim() || "";
            if (!path || !changedPaths.has(path)) {
                return;
            }
        }
        super.refresh(changedPaths);
    }

    async render(): Promise<void> {
        const seq = ++this.renderSeq;
        const cfg = this.getPlacementConfig<NoteEmbedConfig>();
        const path = cfg.notePath?.trim() || "";

        if (!path) {
            const emptyEl = this.bodyEl.createDiv({ cls: "hometab-rich-empty-state" });
            setIcon(emptyEl.createDiv({ cls: "hometab-empty-icon-badge" }), "file-code-2");
            emptyEl.createDiv({ cls: "hometab-empty-title", text: "No note selected" });
            emptyEl.createDiv({ cls: "hometab-empty-guidance", text: "Choose a note (and optional heading section) in widget settings." });
            const btn = emptyEl.createDiv({ cls: "hometab-empty-action-btn" });
            setIcon(btn.createSpan({ cls: "hometab-btn-icon" }), "settings");
            btn.createSpan({ text: "Select Note" });
            btn.addEventListener("click", () => this.context?.openConfigModal());
            return;
        }

        const file = this.app.vault.getAbstractFileByPath(path);
        if (!(file instanceof TFile)) {
            const emptyEl = this.bodyEl.createDiv({ cls: "hometab-rich-empty-state" });
            setIcon(emptyEl.createDiv({ cls: "hometab-empty-icon-badge" }), "file-warning");
            emptyEl.createDiv({ cls: "hometab-empty-title", text: "Note not found" });
            emptyEl.createDiv({ cls: "hometab-empty-guidance", text: path });
            return;
        }

        let content = await this.app.vault.cachedRead(file);
        if (seq !== this.renderSeq) return;

        if (cfg.sectionHeading?.trim()) {
            const extracted = this.extractSection(file, content, cfg.sectionHeading.trim());
            if (extracted !== null) {
                content = extracted;
            }
        } else if (cfg.hideFrontmatter !== false) {
            content = content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
        }

        const mdEl = this.bodyEl.createDiv({ cls: "hometab-note-embed-body markdown-rendered" });
        await MarkdownRenderer.render(this.app, content, mdEl, file.path, this);
    }

    private extractSection(file: TFile, content: string, headingQuery: string): string | null {
        const cache = this.app.metadataCache.getFileCache(file);
        const headings = cache?.headings;
        if (!headings || headings.length === 0) return null;

        const normalizedQuery = headingQuery.replace(/^#+\s*/, "").trim().toLowerCase();
        const idx = headings.findIndex((h) => h.heading.trim().toLowerCase() === normalizedQuery);
        if (idx === -1) return null;

        const target = headings[idx];
        const startOffset = target.position.start.offset;
        let endOffset = content.length;
        for (let i = idx + 1; i < headings.length; i++) {
            if (headings[i].level <= target.level) {
                endOffset = headings[i].position.start.offset;
                break;
            }
        }
        return content.slice(startOffset, endOffset).trim();
    }
}

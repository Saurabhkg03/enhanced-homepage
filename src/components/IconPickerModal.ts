import { App, getIconIds, Modal, setIcon } from "obsidian";

const POPULAR_ICONS = [
    "file-text", "folder", "star", "bookmark", "pin", "zap", "rocket",
    "calendar", "check-square", "flame", "clock", "timer", "compass",
    "book-open", "lightbulb", "code", "terminal", "music", "video",
    "image", "link", "tag", "home", "briefcase", "heart", "award",
    "target", "layers", "database", "globe", "rss", "sparkles"
];

export class IconPickerModal extends Modal {
    private onSelect: (iconId: string) => void;
    private allIcons: string[] = [];

    constructor(app: App, onSelect: (iconId: string) => void) {
        super(app);
        this.onSelect = onSelect;
        try {
            const ids = getIconIds();
            this.allIcons = Array.isArray(ids) && ids.length > 0 ? ids : POPULAR_ICONS;
        } catch {
            this.allIcons = POPULAR_ICONS;
        }
    }

    onOpen(): void {
        const { contentEl, containerEl } = this;
        containerEl.addClass("hometab-icon-picker-modal-wrapper");
        contentEl.empty();
        contentEl.addClass("hometab-icon-picker-modal");

        contentEl.createEl("h3", { text: "Choose Icon", cls: "hometab-prompt-title" });

        const searchEl = contentEl.createEl("input", {
            type: "text",
            placeholder: "Search Lucide icons (e.g. calendar, star, book)...",
            cls: "hometab-prompt-input"
        });

        const gridEl = contentEl.createDiv({ cls: "hometab-icon-picker-grid" });

        const renderIcons = (query: string) => {
            gridEl.empty();
            const q = query.trim().toLowerCase();
            const matches = q
                ? this.allIcons.filter((id) => id.toLowerCase().includes(q)).slice(0, 120)
                : [...POPULAR_ICONS, ...this.allIcons.filter((id) => !POPULAR_ICONS.includes(id))].slice(0, 96);

            if (matches.length === 0) {
                gridEl.createDiv({ text: "No icons matched.", cls: "hometab-empty-text" });
                return;
            }

            const frag = document.createDocumentFragment();
            for (const iconId of matches) {
                const btn = createEl("button", {
                    cls: "hometab-icon-picker-item",
                    attr: { title: iconId, "aria-label": iconId }
                });
                setIcon(btn, iconId);
                btn.addEventListener("click", () => {
                    this.close();
                    this.onSelect(iconId);
                });
                frag.appendChild(btn);
            }
            gridEl.appendChild(frag);
        };

        renderIcons("");
        searchEl.addEventListener("input", () => renderIcons(searchEl.value));
        window.setTimeout(() => searchEl.focus(), 30);
    }

    onClose(): void {
        this.contentEl.empty();
    }
}

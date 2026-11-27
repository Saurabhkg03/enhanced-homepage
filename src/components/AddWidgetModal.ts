import { App, Modal, setIcon } from "obsidian";
import { WidgetCatalogEntry, WidgetKind } from "../types/widget";
import { WIDGET_CATALOG } from "../widgets/WidgetCatalog";

const CATEGORIES: Array<"All" | WidgetCatalogEntry["category"]> = [
    "All",
    "Productivity",
    "Knowledge",
    "Workspace"
];

export class AddWidgetModal extends Modal {
    private onAdd: (kind: WidgetKind) => void;
    private activeCategory: "All" | WidgetCatalogEntry["category"] = "All";

    constructor(app: App, onAdd: (kind: WidgetKind) => void) {
        super(app);
        this.onAdd = onAdd;
    }

    onOpen(): void {
        const { contentEl, containerEl } = this;
        containerEl.addClass("hometab-add-widget-modal-wrapper");
        contentEl.empty();
        contentEl.addClass("hometab-add-widget-modal");

        const headerEl = contentEl.createDiv({ cls: "hometab-add-widget-header" });
        headerEl.createEl("h2", { text: "Add Widget", cls: "hometab-prompt-title" });

        const searchEl = contentEl.createEl("input", {
            type: "text",
            placeholder: "Search widgets...",
            cls: "hometab-prompt-input hometab-add-widget-search"
        });

        const tabsEl = contentEl.createDiv({ cls: "hometab-add-widget-cats" });
        const listEl = contentEl.createDiv({ cls: "hometab-add-widget-grid" });

        const renderTabs = () => {
            tabsEl.empty();
            for (const cat of CATEGORIES) {
                const btn = tabsEl.createEl("button", {
                    text: cat,
                    cls: `hometab-cat-pill${this.activeCategory === cat ? " is-active" : ""}`
                });
                btn.addEventListener("click", () => {
                    this.activeCategory = cat;
                    renderTabs();
                    renderGrid();
                });
            }
        };

        const renderGrid = () => {
            listEl.empty();
            const q = searchEl.value.trim().toLowerCase();
            const entries = Object.values(WIDGET_CATALOG).filter((entry) => {
                if (this.activeCategory !== "All" && entry.category !== this.activeCategory) {
                    return false;
                }
                if (!q) return true;
                return (
                    entry.name.toLowerCase().includes(q) ||
                    entry.description.toLowerCase().includes(q) ||
                    entry.category.toLowerCase().includes(q)
                );
            });

            if (entries.length === 0) {
                listEl.createDiv({ text: "No matching widgets found.", cls: "hometab-empty-text" });
                return;
            }

            const frag = document.createDocumentFragment();
            for (const entry of entries) {
                const card = createDiv({ cls: "hometab-catalog-card" });
                card.style.setProperty("--hometab-widget-accent", entry.accent);

                const topRow = card.createDiv({ cls: "hometab-catalog-card-top" });
                const iconWrap = topRow.createDiv({ cls: "hometab-catalog-icon" });
                setIcon(iconWrap, entry.icon);

                const titleWrap = topRow.createDiv({ cls: "hometab-catalog-title-wrap" });
                titleWrap.createDiv({ text: entry.name, cls: "hometab-catalog-name" });
                titleWrap.createSpan({
                    text: `${entry.category} · ${entry.defaultW}×${entry.defaultH}`,
                    cls: "hometab-catalog-meta"
                });

                card.createDiv({ text: entry.description, cls: "hometab-catalog-desc" });

                const addBtn = card.createEl("button", {
                    text: "Add to page",
                    cls: "hometab-catalog-add-btn"
                });
                addBtn.addEventListener("click", () => {
                    this.close();
                    this.onAdd(entry.kind);
                });

                frag.appendChild(card);
            }
            listEl.appendChild(frag);
        };

        renderTabs();
        renderGrid();
        searchEl.addEventListener("input", renderGrid);
        window.setTimeout(() => searchEl.focus(), 40);
    }

    onClose(): void {
        this.contentEl.empty();
    }
}

import { App, Modal, setIcon } from "obsidian";
import { WidgetCatalogEntry, WidgetKind, WidgetPlacement } from "../types/widget";
import { WIDGET_CATALOG } from "../widgets/WidgetCatalog";

const CATEGORIES: Array<"All" | WidgetCatalogEntry["category"]> = [
    "All",
    "Productivity",
    "Knowledge",
    "Workspace"
];

export interface AddWidgetModalCallbacks {
    onAdd: (kind: WidgetKind) => void;
    onRemove: (kind: WidgetKind) => void;
    onConfigure?: (placement: WidgetPlacement) => void;
    getPageWidgets: () => WidgetPlacement[];
}

export class AddWidgetModal extends Modal {
    private callbacks: AddWidgetModalCallbacks;
    private activeCategory: "All" | WidgetCatalogEntry["category"] = "All";
    private modalKeydownHandler: ((e: KeyboardEvent) => void) | null = null;

    constructor(app: App, callbacks: AddWidgetModalCallbacks) {
        super(app);
        this.callbacks = callbacks;
    }

    onOpen(): void {
        const { contentEl, containerEl } = this;
        containerEl.addClass("hometab-add-widget-modal-wrapper");
        contentEl.empty();
        contentEl.addClass("hometab-add-widget-modal");

        const headerEl = contentEl.createDiv({ cls: "hometab-add-widget-header" });
        headerEl.createEl("h2", { text: "Add Widget", cls: "hometab-prompt-title" });
        const activeCountEl = headerEl.createSpan({ cls: "hometab-add-widget-active-badge" });

        const searchEl = contentEl.createEl("input", {
            type: "text",
            placeholder: "Search widgets... (Press Enter to add top match)",
            cls: "hometab-prompt-input hometab-add-widget-search"
        });

        const tabsEl = contentEl.createDiv({ cls: "hometab-add-widget-cats" });
        const listEl = contentEl.createDiv({ cls: "hometab-add-widget-grid" });

        const allEntries = Object.values(WIDGET_CATALOG);
        const categoryCounts = new Map<string, number>();
        categoryCounts.set("All", allEntries.length);
        for (const entry of allEntries) {
            categoryCounts.set(entry.category, (categoryCounts.get(entry.category) || 0) + 1);
        }

        let visibleEntries: WidgetCatalogEntry[] = [];

        const renderHeaderCount = () => {
            const count = this.callbacks.getPageWidgets().length;
            activeCountEl.setText(`Active on page: ${count}`);
        };

        const renderTabs = () => {
            tabsEl.empty();
            for (const cat of CATEGORIES) {
                const count = categoryCounts.get(cat) || 0;
                const btn = tabsEl.createEl("button", {
                    text: `${cat} (${count})`,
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
            renderHeaderCount();
            listEl.empty();
            const q = searchEl.value.trim().toLowerCase();
            visibleEntries = allEntries.filter((entry) => {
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

            if (visibleEntries.length === 0) {
                listEl.createDiv({ text: "No matching widgets found.", cls: "hometab-empty-text" });
                return;
            }

            const placementsByKind = new Map<WidgetKind, WidgetPlacement[]>();
            for (const placement of this.callbacks.getPageWidgets()) {
                const list = placementsByKind.get(placement.kind);
                if (list) list.push(placement);
                else placementsByKind.set(placement.kind, [placement]);
            }

            const frag = createFragment();
            for (const entry of visibleEntries) {
                const matchingPlacements = placementsByKind.get(entry.kind) || [];
                const instanceCount = matchingPlacements.length;

                const card = createDiv({
                    cls: `hometab-catalog-card${instanceCount > 0 ? " is-added" : ""}`
                });
                card.style.setProperty("--hometab-widget-accent", entry.accent);

                const topRow = card.createDiv({ cls: "hometab-catalog-card-top" });
                const iconWrap = topRow.createDiv({ cls: "hometab-catalog-icon" });
                setIcon(iconWrap, entry.icon);

                const titleWrap = topRow.createDiv({ cls: "hometab-catalog-title-wrap" });
                const nameRow = titleWrap.createDiv({ cls: "hometab-catalog-name-row" });
                nameRow.createDiv({ text: entry.name, cls: "hometab-catalog-name" });
                if (instanceCount > 0) {
                    nameRow.createSpan({
                        text: instanceCount > 1 ? `Added (${instanceCount})` : "Added",
                        cls: "hometab-catalog-added-badge"
                    });
                }
                titleWrap.createSpan({
                    text: `${entry.category} · ${entry.defaultW}×${entry.defaultH}`,
                    cls: "hometab-catalog-meta"
                });

                card.createDiv({ text: entry.description, cls: "hometab-catalog-desc" });

                const actionsRow = card.createDiv({ cls: "hometab-catalog-actions" });

                if (instanceCount === 0) {
                    const addBtn = actionsRow.createEl("button", {
                        text: "Add to page",
                        cls: "hometab-catalog-add-btn"
                    });
                    addBtn.addEventListener("click", () => {
                        this.callbacks.onAdd(entry.kind);
                        renderGrid();
                    });
                } else {
                    const addAnotherBtn = actionsRow.createEl("button", {
                        text: "+ Add",
                        cls: "hometab-catalog-add-btn hometab-catalog-add-another-btn",
                        attr: { title: "Add another instance to page" }
                    });
                    addAnotherBtn.addEventListener("click", () => {
                        this.callbacks.onAdd(entry.kind);
                        renderGrid();
                    });

                    const removeBtn = actionsRow.createEl("button", {
                        text: "Remove",
                        cls: "hometab-catalog-add-btn hometab-catalog-remove-btn",
                        attr: { title: "Remove one instance from page" }
                    });
                    removeBtn.addEventListener("click", () => {
                        this.callbacks.onRemove(entry.kind);
                        renderGrid();
                    });

                    if (this.callbacks.onConfigure) {
                        const latestPlacement = matchingPlacements[matchingPlacements.length - 1];
                        const configBtn = actionsRow.createEl("button", {
                            cls: "hometab-catalog-config-btn clickable-icon",
                            attr: {
                                "aria-label": `Configure ${entry.name}`,
                                title: `Configure ${entry.name}`
                            }
                        });
                        setIcon(configBtn, "settings");
                        configBtn.addEventListener("click", () => {
                            this.callbacks.onConfigure?.(latestPlacement);
                        });
                    }
                }

                frag.appendChild(card);
            }
            listEl.appendChild(frag);
        };

        renderTabs();
        renderGrid();
        searchEl.addEventListener("input", renderGrid);
        searchEl.addEventListener("keydown", (e) => {
            if (e.key === "Enter" && visibleEntries.length > 0) {
                e.preventDefault();
                this.callbacks.onAdd(visibleEntries[0].kind);
                renderGrid();
            }
        });

        this.modalKeydownHandler = (e: KeyboardEvent) => {
            if (e.key === "/" && document.activeElement !== searchEl) {
                e.preventDefault();
                searchEl.focus();
                searchEl.select();
            }
        };
        containerEl.addEventListener("keydown", this.modalKeydownHandler);

        window.setTimeout(() => searchEl.focus(), 40);
    }

    onClose(): void {
        if (this.modalKeydownHandler) {
            this.containerEl.removeEventListener("keydown", this.modalKeydownHandler);
            this.modalKeydownHandler = null;
        }
        this.contentEl.empty();
    }
}

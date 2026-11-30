import { App, Component, Menu, Notice, setIcon, TFile } from "obsidian";
import { AppWithInternals, WorkspaceWithCustomEvents } from "../types/obsidian-internal";
import { WidgetManager } from "./WidgetManager";
import { SearchBar } from "../components/SearchBar";
import { SettingsManager } from "./SettingsManager";
import { LayoutManager } from "./LayoutManager";
import { PomodoroManager } from "./PomodoroManager";
import { WidgetKind, WidgetPlacement } from "../types/widget";
import { createWidgetPlacement, generateUid, WIDGET_CATALOG } from "../widgets/WidgetCatalog";
import { AddWidgetModal } from "../components/AddWidgetModal";
import { WidgetConfigModal } from "../components/WidgetConfigModal";
import { PageModal } from "../components/PageModal";
import { SetupModal } from "../components/SetupModal";
import { GRID_COLUMNS } from "../constants";
import { computeBalancedGridSpans } from "../utils/gridLayout";
import { applyWallpaperToElement, GRADIENT_PRESETS, resolveWallpaperUrl, saveUploadedWallpaper, SCENIC_PRESETS } from "../utils/wallpapers";
import { cloneRecord } from "../utils/data";
import logoUrl from "../assets/logo.webp";

const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
});

const TIME_FORMATTER = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit"
});

export class DashboardEngine extends Component {
    private app: App;
    private containerEl: HTMLElement;
    private settingsManager: SettingsManager;
    private pomodoroManager: PomodoroManager;

    private scrollWrapperEl: HTMLElement;
    private contentWrapperEl: HTMLElement;
    private topBarEl: HTMLElement;
    private pageTabsEl: HTMLElement;
    private editMenuCheckbox: HTMLInputElement | null = null;
    private settingsBtnEl: HTMLButtonElement | null = null;

    private headerEl: HTMLElement;
    private greetingHeadingEl: HTMLElement | null = null;
    private dateEl: HTMLElement | null = null;
    private lastDateText = "";
    private lastGreetingText = "";

    private searchAreaEl: HTMLElement;
    private gridShellEl: HTMLElement;
    private widgetsGridEl: HTMLElement;
    private bgEl: HTMLElement | null = null;

    public widgetManager: WidgetManager;
    private layoutManager: LayoutManager;
    private searchBar: SearchBar | null = null;
    private clockInterval: number | null = null;
    private vaultTimer: number | null = null;

    private dirtyKinds = new Set<WidgetKind>();
    private dirtyPaths = new Set<string>();
    private fullScanDirty = false;
    private wasShown = true;
    private settingsMenuRendered = false;
    private galleryRenderer: (() => void) | null = null;

    private renderedPageSig = "";
    private renderedHeaderSig = "";
    private gridResizeObserver: ResizeObserver | null = null;
    private resizeRafId: number | null = null;
    private lastObservedWidth = 0;
    private editBannerEl: HTMLElement | null = null;

    constructor(
        app: App,
        containerEl: HTMLElement,
        settingsManager: SettingsManager,
        pomodoroManager: PomodoroManager
    ) {
        super();
        this.app = app;
        this.containerEl = containerEl;
        this.settingsManager = settingsManager;
        this.pomodoroManager = pomodoroManager;

        this.widgetManager = new WidgetManager(this.app, {
            settingsManager: this.settingsManager,
            pomodoroManager: this.pomodoroManager
        });

        this.layoutManager = new LayoutManager(this.app, this.settingsManager, {
            onMoveWidget: (id, delta) => void this.moveWidget(id, delta),
            onDuplicateWidget: (id) => void this.duplicateWidget(id),
            onDeleteWidget: (id) => void this.deleteWidget(id),
            onPreviewResize: (id, w, minH) => this.previewWidgetResize(id, w, minH),
            onResizeWidget: (id, w, minH) => void this.resizeWidget(id, w, minH),
            onReorderWidgets: (ids) => void this.reorderWidgets(ids)
        });

        this.addChild(this.widgetManager);
        this.addChild(this.layoutManager);
    }

    onload() {
        this.render();
        this.wasShown = this.containerEl.isShown();
        this.registerVaultObservers();

        this.registerEvent(
            (this.app.workspace as WorkspaceWithCustomEvents).on("enhanced-homepage:settings-updated", () => {
                this.handleSettingsUpdated();
            })
        );

        if (!this.settingsManager.settings.hasCompletedSetup && !this.settingsManager.setupModalShown) {
            this.settingsManager.setupModalShown = true;
            window.setTimeout(() => {
                if (!this.settingsManager.settings.hasCompletedSetup) {
                    new SetupModal(this.app, this.settingsManager, () => {
                        this.handleSettingsUpdated();
                    }).open();
                }
            }, 150);
        }
    }

    onunload() {
        this.stopClockInterval();
        if (this.vaultTimer !== null) {
            window.clearTimeout(this.vaultTimer);
            this.vaultTimer = null;
        }
        if (this.searchBar) {
            this.searchBar.destroy();
            this.searchBar = null;
        }
        if (this.resizeRafId !== null) {
            window.cancelAnimationFrame(this.resizeRafId);
            this.resizeRafId = null;
        }
        if (this.gridResizeObserver) {
            this.gridResizeObserver.disconnect();
            this.gridResizeObserver = null;
        }
        this.dirtyKinds.clear();
        this.dirtyPaths.clear();
        this.fullScanDirty = false;
        this.galleryRenderer = null;
        this.editBannerEl = null;
        this.containerEl.empty();
    }

    private computePageSignature(): string {
        const page = this.settingsManager.getActivePage();
        return `${page.id}::${page.widgets.map((w) => `${w.id}:${w.kind}:${w.w}:${w.minHeight || 0}:${w.title || ""}`).join(",")}`;
    }

    private computeHeaderSignature(): string {
        const s = this.settingsManager.settings;
        return `${s.greetingName || "User"}::${s.showDate ? 1 : 0}::${s.showHeaderBar !== false ? 1 : 0}::${s.showSearchBar !== false ? 1 : 0}`;
    }

    private markKindsDirty(kinds: WidgetKind[], filePath?: string | null) {
        for (const k of kinds) this.dirtyKinds.add(k);
        if (filePath === null) {
            this.fullScanDirty = true;
            this.dirtyPaths.clear();
        } else if (typeof filePath === "string" && !this.fullScanDirty) {
            this.dirtyPaths.add(filePath);
        }

        if (!this.containerEl.isShown()) return;

        if (this.vaultTimer !== null) {
            window.clearTimeout(this.vaultTimer);
        }
        this.vaultTimer = window.setTimeout(() => {
            this.vaultTimer = null;
            this.flushDirtyKinds();
        }, 950);
    }

    private flushDirtyKinds() {
        if (this.dirtyKinds.size === 0) return;
        const paths = this.fullScanDirty ? null : this.dirtyPaths;
        this.widgetManager.refreshByKinds(this.dirtyKinds, paths);
        this.dirtyKinds.clear();
        this.dirtyPaths.clear();
        this.fullScanDirty = false;
    }

    private registerVaultObservers() {
        this.registerEvent(
            this.app.vault.on("modify", (file) => {
                if (!(file instanceof TFile)) return;
                if (file.extension === "md") {
                    this.markKindsDirty(
                        ["recent-notes", "continue-working", "daily-note", "task-kanban", "note-embed", "vault-stats", "habit-tracker"],
                        file.path
                    );
                } else if (file.extension === "canvas") {
                    this.markKindsDirty(["continue-working"], file.path);
                }
            })
        );

        const onStructureChange = () => {
            this.markKindsDirty(
                [
                    "recent-notes",
                    "daily-note",
                    "continue-working",
                    "backlinks",
                    "tags",
                    "pinned",
                    "task-kanban",
                    "vault-stats",
                    "on-this-day",
                    "note-embed"
                ],
                null
            );
        };
        this.registerEvent(this.app.vault.on("create", onStructureChange));
        this.registerEvent(this.app.vault.on("delete", onStructureChange));
        this.registerEvent(this.app.vault.on("rename", onStructureChange));

        this.registerEvent(
            this.app.metadataCache.on("changed", (file) => {
                this.markKindsDirty(
                    ["tags", "backlinks", "pinned", "daily-note", "task-kanban", "on-this-day"],
                    file instanceof TFile ? file.path : undefined
                );
            })
        );

        this.registerEvent(
            this.app.metadataCache.on("resolved", () => {
                this.markKindsDirty(["tags", "backlinks", "on-this-day"]);
            })
        );

        const bookmarksInstance = (this.app as AppWithInternals).internalPlugins?.plugins?.bookmarks?.instance;
        if (bookmarksInstance && typeof bookmarksInstance.on === "function") {
            this.registerEvent(
                bookmarksInstance.on("changed", () => {
                    this.markKindsDirty(["pinned"], null);
                })
            );
        }

        this.registerEvent(
            this.app.workspace.on("file-open", () => {
                this.markKindsDirty(["continue-working"], null);
            })
        );

        this.registerEvent(
            this.app.workspace.on("active-leaf-change", () => {
                const isShown = this.containerEl.isShown();
                if (isShown && !this.wasShown) {
                    this.updateClockDisplay();
                    this.startClockInterval();
                    this.dirtyKinds.add("pinned");
                    this.dirtyKinds.add("continue-working");
                    if (this.vaultTimer !== null) {
                        window.clearTimeout(this.vaultTimer);
                        this.vaultTimer = null;
                    }
                    this.flushDirtyKinds();
                } else if (!isShown && this.wasShown) {
                    this.stopClockInterval();
                }
                this.wasShown = isShown;
            })
        );
    }

    private applyGridCssVars() {
        const s = this.settingsManager.settings;
        this.containerEl.style.setProperty("--hometab-row-height", `${s.rowHeight || 40}px`);
        this.containerEl.style.setProperty("--hometab-grid-gap", `${s.gridGap || 16}px`);
        this.containerEl.style.setProperty(
            "--hometab-max-width",
            s.maxContentWidth && s.maxContentWidth > 0 ? `${s.maxContentWidth}px` : "none"
        );
        this.containerEl.style.setProperty("--hometab-glass-tint", String(s.glassTintOpacity ?? 0.45));
        this.containerEl.style.setProperty("--hometab-glass-blur", `${s.glassBlur ?? 24}px`);
    }

    private handleSettingsUpdated() {
        this.containerEl.toggleClass("hometab-glass-mode", !!this.settingsManager.settings.enableGlassmorphism);
        this.applyGridCssVars();

        const bgVal = this.settingsManager.settings.backgroundImage;
        if (this.bgEl) {
            if (bgVal && bgVal !== "preset:none") {
                applyWallpaperToElement(
                    this.bgEl,
                    bgVal,
                    this.settingsManager.settings.backgroundOpacity,
                    this.settingsManager.settings.wallpaperFit || "cover",
                    this.app.vault.adapter
                );
            } else {
                this.bgEl.remove();
                this.bgEl = null;
            }
        } else if (bgVal && bgVal !== "preset:none") {
            this.renderBackground();
        }

        this.renderPageTabs();

        const nextHeaderSig = this.computeHeaderSignature();
        if (nextHeaderSig !== this.renderedHeaderSig) {
            this.renderHeader();
            this.renderSearchArea();
        }

        const nextPageSig = this.computePageSignature();
        if (nextPageSig !== this.renderedPageSig) {
            this.renderActivePageGrid();
        }
    }

    private render() {
        if (this.clockInterval !== null) {
            window.clearInterval(this.clockInterval);
            this.clockInterval = null;
        }
        this.containerEl.empty();
        this.containerEl.addClass("hometab-dashboard-container");
        this.containerEl.toggleClass("hometab-glass-mode", !!this.settingsManager.settings.enableGlassmorphism);
        this.applyGridCssVars();

        this.renderBackground();
        this.renderSettingsMenu();

        this.scrollWrapperEl = this.containerEl.createDiv({ cls: "hometab-dashboard-scroll-wrapper" });
        this.contentWrapperEl = this.scrollWrapperEl.createDiv({ cls: "hometab-dashboard-content" });

        // Top Multi-Page Tabs
        this.topBarEl = this.contentWrapperEl.createDiv({ cls: "hometab-topbar" });
        this.pageTabsEl = this.topBarEl.createDiv({ cls: "hometab-page-tabs-bar" });
        this.renderPageTabs();

        this.headerEl = this.contentWrapperEl.createDiv({ cls: "hometab-header" });
        this.renderHeader();

        this.searchAreaEl = this.contentWrapperEl.createDiv({ cls: "hometab-search-area" });
        this.renderSearchArea();

        this.gridShellEl = this.contentWrapperEl.createDiv({ cls: "hometab-grid-shell" });
        const guidesEl = this.gridShellEl.createDiv({ cls: "hometab-grid-guides" });
        for (let c = 0; c < GRID_COLUMNS; c++) {
            guidesEl.createDiv({ cls: "hometab-grid-guide-col" });
        }

        this.widgetsGridEl = this.gridShellEl.createDiv({ cls: "hometab-widgets-grid" });
        this.setupGridResizeObserver();
        this.renderActivePageGrid();
        this.renderEditBanner();
    }

    private setupGridResizeObserver() {
        if (this.resizeRafId !== null) {
            window.cancelAnimationFrame(this.resizeRafId);
            this.resizeRafId = null;
        }
        if (this.gridResizeObserver) {
            this.gridResizeObserver.disconnect();
            this.gridResizeObserver = null;
        }
        if (typeof ResizeObserver !== "undefined" && this.widgetsGridEl) {
            this.gridResizeObserver = new ResizeObserver((entries) => {
                const width = entries[0]?.contentRect?.width ?? this.widgetsGridEl.clientWidth;
                if (width > 0 && Math.abs(width - this.lastObservedWidth) >= 4) {
                    this.lastObservedWidth = width;
                    if (this.resizeRafId !== null) {
                        window.cancelAnimationFrame(this.resizeRafId);
                    }
                    this.resizeRafId = window.requestAnimationFrame(() => {
                        this.resizeRafId = null;
                        this.applyBalancedRowLayout();
                    });
                }
            });
            this.gridResizeObserver.observe(this.widgetsGridEl);
        }
    }

    private applyBalancedRowLayout() {
        if (!this.widgetsGridEl) return;
        const page = this.settingsManager.getActivePage();
        const width = this.widgetsGridEl.clientWidth || window.innerWidth;
        const spans = computeBalancedGridSpans(page.widgets, width);
        for (const placement of page.widgets) {
            const effectiveSpan = spans.get(placement.id) ?? placement.w;
            this.widgetManager.syncWidgetVisual(placement.id, placement, effectiveSpan);
        }
    }

    private toggleEditMode(forceState?: boolean) {
        const next = forceState ?? !this.layoutManager.getEditMode();
        this.layoutManager.setEditMode(next);
        this.gridShellEl?.toggleClass("is-editing", next);
        this.contentWrapperEl?.toggleClass("is-editing", next);
        this.editBannerEl?.toggleClass("is-visible", next);
        if (this.editMenuCheckbox) {
            this.editMenuCheckbox.checked = next;
        }
        this.settingsBtnEl?.toggleClass("is-editing", next);
        this.renderPageTabs();
    }

    private renderEditBanner() {
        const banner = this.containerEl.createDiv({
            cls: `hometab-edit-banner${this.layoutManager.getEditMode() ? " is-visible" : ""}`
        });
        this.editBannerEl = banner;

        const statusEl = banner.createDiv({ cls: "hometab-edit-banner-status" });
        statusEl.createSpan({ cls: "hometab-edit-banner-dot" });
        statusEl.createSpan({ text: "Editing Layout", cls: "hometab-edit-banner-label" });

        const actionsEl = banner.createDiv({ cls: "hometab-edit-banner-actions" });

        const addBtn = actionsEl.createEl("button", {
            cls: "hometab-edit-banner-btn hometab-edit-banner-add"
        });
        setIcon(addBtn.createSpan({ cls: "hometab-edit-banner-btn-icon" }), "plus");
        addBtn.createSpan({ text: "Add Widget" });
        addBtn.addEventListener("click", () => {
            this.openAddWidgetModal();
        });

        const doneBtn = actionsEl.createEl("button", {
            text: "Done",
            cls: "hometab-edit-banner-btn hometab-edit-banner-done"
        });
        doneBtn.addEventListener("click", () => {
            this.toggleEditMode(false);
        });
    }

    private openAddWidgetModal() {
        new AddWidgetModal(this.app, {
            onAdd: (kind) => void this.addWidgetToActivePage(kind),
            onRemove: (kind) => void this.removeLastWidgetByKind(kind),
            onConfigure: (placement) => this.openWidgetConfig(placement),
            getPageWidgets: () => this.settingsManager.getActivePage().widgets
        }).open();
    }

    private renderPageTabs() {
        if (!this.pageTabsEl) return;
        this.pageTabsEl.empty();

        const pages = this.settingsManager.settings.pages;
        const activeId = this.settingsManager.getActivePage().id;
        const showTabs = pages.length > 1 || this.settingsManager.settings.alwaysShowPageTabs;

        this.pageTabsEl.toggleClass("hometab-hidden", !showTabs);
        if (!showTabs) return;

        const isEditing = this.layoutManager.getEditMode();
        let draggedPageId: string | null = null;

        for (let i = 0; i < pages.length; i++) {
            const page = pages[i];
            const tab = this.pageTabsEl.createEl("button", {
                cls: `hometab-page-tab${page.id === activeId ? " is-active" : ""}`,
                attr: { "data-page-id": page.id }
            });
            tab.createSpan({ text: page.name, cls: "hometab-page-tab-label" });

            tab.addEventListener("click", () => {
                if (page.id === this.settingsManager.settings.activePageId) return;
                void (async () => {
                    await this.settingsManager.setActivePage(page.id, true);
                    this.renderPageTabs();
                    this.renderActivePageGrid();
                })();
            });

            tab.addEventListener("contextmenu", (e) => {
                e.preventDefault();
                const menu = new Menu();
                menu.addItem((item) =>
                    item.setTitle("Rename").setIcon("pencil").onClick(() => {
                        new PageModal(this.app, {
                            title: "Rename Page",
                            subtitle: "Enter a new name for this dashboard page:",
                            initialValue: page.name,
                            confirmLabel: "Rename",
                            onSubmit: (val) => this.settingsManager.renamePage(page.id, val)
                        }).open();
                    })
                );
                menu.addItem((item) =>
                    item.setTitle("Duplicate").setIcon("copy").onClick(() => {
                        void this.settingsManager.duplicatePage(page.id);
                    })
                );
                if (i > 0) {
                    menu.addItem((item) =>
                        item.setTitle("Move left").setIcon("arrow-left").onClick(() => {
                            void this.settingsManager.movePage(page.id, -1);
                        })
                    );
                }
                if (i < pages.length - 1) {
                    menu.addItem((item) =>
                        item.setTitle("Move right").setIcon("arrow-right").onClick(() => {
                            void this.settingsManager.movePage(page.id, 1);
                        })
                    );
                }
                if (pages.length > 1) {
                    menu.addSeparator();
                    menu.addItem((item) =>
                        item.setTitle("Delete").setIcon("trash-2").onClick(() => {
                            void this.settingsManager.deletePage(page.id);
                        })
                    );
                }
                menu.showAtMouseEvent(e);
            });

            if (isEditing) {
                tab.setAttribute("draggable", "true");
                tab.addEventListener("dragstart", (e) => {
                    draggedPageId = page.id;
                    tab.addClass("is-dragging");
                    e.dataTransfer?.setData("text/plain", page.id);
                });
                tab.addEventListener("dragend", () => {
                    tab.removeClass("is-dragging");
                    draggedPageId = null;
                    this.pageTabsEl.querySelectorAll(".hometab-page-tab").forEach((el) => el.removeClass("is-drag-over"));
                });
                tab.addEventListener("dragover", (e) => {
                    e.preventDefault();
                    if (draggedPageId && draggedPageId !== page.id) tab.addClass("is-drag-over");
                });
                tab.addEventListener("dragleave", () => tab.removeClass("is-drag-over"));
                tab.addEventListener("drop", (e) => {
                    e.preventDefault();
                    tab.removeClass("is-drag-over");
                    if (draggedPageId && draggedPageId !== page.id) {
                        void this.settingsManager.reorderPage(draggedPageId, page.id);
                    }
                });
            }
        }

        const addPageBtn = this.pageTabsEl.createEl("button", {
            cls: "hometab-page-add-btn clickable-icon",
            attr: { title: "Create new page", "aria-label": "Create new page" }
        });
        setIcon(addPageBtn, "plus");
        addPageBtn.addEventListener("click", () => {
            new PageModal(this.app, {
                title: "New Dashboard Page",
                subtitle: "Create a new page (e.g. Work Dashboard, Life Log, Project Hub):",
                initialValue: "",
                confirmLabel: "Create Page",
                onSubmit: async (name) => {
                    await this.settingsManager.addPage(name, false);
                }
            }).open();
        });
    }

    private renderActivePageGrid() {
        const page = this.settingsManager.getActivePage();
        this.widgetManager.renderPage(
            this.widgetsGridEl,
            page,
            (placement) => {
                this.openWidgetConfig(placement);
            },
            {
                onDelete: (placement) => void this.deleteWidget(placement.id),
                onDuplicate: (placement) => void this.duplicateWidget(placement.id)
            }
        );

        this.layoutManager.bindGrid(this.widgetsGridEl, this.scrollWrapperEl);
        this.applyBalancedRowLayout();
        this.renderedPageSig = this.computePageSignature();
        this.dirtyKinds.clear();
        this.dirtyPaths.clear();
        this.fullScanDirty = false;
    }

    private openWidgetConfig(placement: WidgetPlacement) {
        new WidgetConfigModal(this.app, {
            placement,
            settingsManager: this.settingsManager,
            pomodoroManager: this.pomodoroManager,
            onSave: async (updated) => {
                placement.title = updated.title;
                placement.w = updated.w;
                placement.minHeight = updated.minHeight;
                placement.config = updated.config;
                await this.settingsManager.saveSettings(true);
                this.applyBalancedRowLayout();
                this.widgetManager.refreshWidget(placement.id);
                this.renderedPageSig = this.computePageSignature();
                new Notice("Widget settings saved");
            },
            onDelete: () => this.deleteWidget(placement.id)
        }).open();
    }

    private async addWidgetToActivePage(kind: WidgetKind) {
        const page = this.settingsManager.getActivePage();
        const placement = createWidgetPlacement(kind);
        page.widgets.push(placement);
        await this.settingsManager.saveSettings(true);
        this.renderActivePageGrid();
    }

    private async moveWidget(widgetId: string, delta: -1 | 1) {
        const page = this.settingsManager.getActivePage();
        const idx = page.widgets.findIndex((w) => w.id === widgetId);
        if (idx === -1) return;
        const targetIdx = idx + delta;
        if (targetIdx < 0 || targetIdx >= page.widgets.length) return;
        const [moved] = page.widgets.splice(idx, 1);
        page.widgets.splice(targetIdx, 0, moved);
        await this.settingsManager.saveSettings(true);
        this.renderActivePageGrid();
    }

    private async duplicateWidget(widgetId: string) {
        const page = this.settingsManager.getActivePage();
        const idx = page.widgets.findIndex((w) => w.id === widgetId);
        if (idx === -1) return;
        const src = page.widgets[idx];
        const copy: WidgetPlacement = {
            ...src,
            id: generateUid(src.kind),
            config: cloneRecord(src.config || {})
        };
        page.widgets.splice(idx + 1, 0, copy);
        await this.settingsManager.saveSettings(true);
        this.renderActivePageGrid();
    }

    private async deleteWidget(widgetId: string) {
        const page = this.settingsManager.getActivePage();
        const idx = page.widgets.findIndex((w) => w.id === widgetId);
        if (idx === -1) return;
        page.widgets.splice(idx, 1);
        await this.settingsManager.saveSettings(true);
        this.renderActivePageGrid();
    }

    private async removeLastWidgetByKind(kind: WidgetKind) {
        const page = this.settingsManager.getActivePage();
        let idx = -1;
        for (let i = page.widgets.length - 1; i >= 0; i--) {
            if (page.widgets[i].kind === kind) {
                idx = i;
                break;
            }
        }
        if (idx === -1) return;
        page.widgets.splice(idx, 1);
        await this.settingsManager.saveSettings(true);
        this.renderActivePageGrid();
    }

    private previewWidgetResize(widgetId: string, w: number, minHeight?: number) {
        const page = this.settingsManager.getActivePage();
        const item = page.widgets.find((x) => x.id === widgetId);
        if (!item) return;
        item.w = w;
        item.minHeight = minHeight;
        this.applyBalancedRowLayout();
    }

    private async resizeWidget(widgetId: string, w: number, minHeight?: number) {
        const page = this.settingsManager.getActivePage();
        const item = page.widgets.find((x) => x.id === widgetId);
        if (!item) return;
        item.w = w;
        item.minHeight = minHeight;
        this.applyBalancedRowLayout();
        this.renderedPageSig = this.computePageSignature();
        await this.settingsManager.saveSettings(true);
    }

    private async reorderWidgets(newOrderIds: string[]) {
        const page = this.settingsManager.getActivePage();
        const map = new Map(page.widgets.map((w) => [w.id, w]));
        const next: WidgetPlacement[] = [];
        for (const id of newOrderIds) {
            const w = map.get(id);
            if (w) {
                next.push(w);
                map.delete(id);
            }
        }
        for (const leftover of map.values()) {
            next.push(leftover);
        }
        page.widgets = next;
        this.applyBalancedRowLayout();
        this.renderedPageSig = this.computePageSignature();
        await this.settingsManager.saveSettings(true);
    }

    private renderBackground() {
        const bgVal = this.settingsManager.settings.backgroundImage;
        if (!bgVal || bgVal === "preset:none") return;

        this.bgEl = this.containerEl.createDiv({ cls: "hometab-dashboard-background" });
        applyWallpaperToElement(
            this.bgEl,
            bgVal,
            this.settingsManager.settings.backgroundOpacity,
            this.settingsManager.settings.wallpaperFit || "cover",
            this.app.vault.adapter
        );
        if (this.containerEl.firstChild && this.containerEl.firstChild !== this.bgEl) {
            this.containerEl.insertBefore(this.bgEl, this.containerEl.firstChild);
        }
    }

    private getGreetingText(now: Date): string {
        const greetingName = this.settingsManager.settings.greetingName || "User";
        const hour = now.getHours();
        let greetingPrefix = "Good night";
        if (hour >= 5 && hour < 12) greetingPrefix = "Good morning";
        else if (hour >= 12 && hour < 17) greetingPrefix = "Good afternoon";
        else if (hour >= 17 && hour < 22) greetingPrefix = "Good evening";
        return `${greetingPrefix}, ${greetingName} 👋`;
    }

    private updateClockDisplay() {
        const now = new Date();
        if (this.greetingHeadingEl) {
            const greeting = this.getGreetingText(now);
            if (greeting !== this.lastGreetingText) {
                this.lastGreetingText = greeting;
                this.greetingHeadingEl.setText(greeting);
            }
        }
        if (this.dateEl) {
            const nextText = `${DATE_FORMATTER.format(now)} • ${TIME_FORMATTER.format(now)}`;
            if (nextText !== this.lastDateText) {
                this.lastDateText = nextText;
                this.dateEl.setText(nextText);
            }
        }
    }

    private startClockInterval() {
        if (this.clockInterval !== null) return;
        if (!this.settingsManager.settings.showDate || !this.dateEl || !this.containerEl.isShown()) return;
        this.clockInterval = window.setInterval(() => {
            if (!this.containerEl.isShown()) {
                this.stopClockInterval();
                return;
            }
            this.updateClockDisplay();
        }, 1000);
    }

    private stopClockInterval() {
        if (this.clockInterval !== null) {
            window.clearInterval(this.clockInterval);
            this.clockInterval = null;
        }
    }

    private renderHeader() {
        this.stopClockInterval();
        this.headerEl.empty();
        this.lastDateText = "";
        this.lastGreetingText = "";
        this.renderedHeaderSig = this.computeHeaderSignature();

        if (this.settingsManager.settings.showHeaderBar === false) {
            this.headerEl.addClass("hometab-hidden");
            this.greetingHeadingEl = null;
            this.dateEl = null;
            return;
        }
        this.headerEl.removeClass("hometab-hidden");

        const titleContainer = this.headerEl.createDiv({ cls: "hometab-greeting-container" });
        titleContainer.createEl("img", {
            cls: "hometab-greeting-logo",
            attr: {
                src: logoUrl,
                alt: "Obsidian Logo",
                width: "44",
                height: "44",
                decoding: "async"
            }
        });

        const now = new Date();
        this.lastGreetingText = this.getGreetingText(now);
        this.greetingHeadingEl = titleContainer.createEl("h1", {
            text: this.lastGreetingText,
            cls: "hometab-greeting"
        });

        if (this.settingsManager.settings.showDate) {
            this.dateEl = this.headerEl.createEl("p", { cls: "hometab-date" });
            this.updateClockDisplay();
            this.startClockInterval();
        } else {
            this.dateEl = null;
        }
    }

    private renderSearchArea() {
        if (this.searchBar) {
            this.searchBar.destroy();
            this.searchBar = null;
        }
        this.searchAreaEl.empty();
        if (this.settingsManager.settings.showSearchBar === false) {
            this.searchAreaEl.addClass("hometab-hidden");
            return;
        }
        this.searchAreaEl.removeClass("hometab-hidden");
        this.searchBar = new SearchBar(this.app, this.searchAreaEl, this.settingsManager);
        this.searchBar.render();
    }

    private renderSettingsMenu() {
        const settingsBtnEl = this.containerEl.createEl("button", {
            cls: "hometab-quick-settings-btn clickable-icon",
            attr: { "aria-label": "Dashboard menu" }
        });
        this.settingsBtnEl = settingsBtnEl;
        setIcon(settingsBtnEl, "more-horizontal");

        const dropdownEl = this.containerEl.createDiv({ cls: "hometab-quick-settings-dropdown hidden" });
        this.settingsMenuRendered = false;

        settingsBtnEl.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!this.settingsMenuRendered) {
                this.populateSettingsDropdown(dropdownEl);
                this.settingsMenuRendered = true;
            } else if (dropdownEl.hasClass("hidden")) {
                this.galleryRenderer?.();
            }
            if (this.editMenuCheckbox) {
                this.editMenuCheckbox.checked = this.layoutManager.getEditMode();
            }
            const isOpen = !dropdownEl.classList.toggle("hidden");
            settingsBtnEl.classList.toggle("is-active", isOpen);
        });

        this.registerDomEvent(document, "click", (e: MouseEvent) => {
            if (dropdownEl.hasClass("hidden")) return;
            const target = e.target as Node;
            if (!dropdownEl.contains(target) && !settingsBtnEl.contains(target)) {
                dropdownEl.classList.add("hidden");
                settingsBtnEl.classList.remove("is-active");
            }
        });
    }

    private populateSettingsDropdown(dropdownEl: HTMLElement) {
        dropdownEl.createDiv({ cls: "hometab-quick-settings-header", text: "Layout & Widgets" });

        const addWidgetRow = dropdownEl.createDiv({ cls: "hometab-quick-settings-item hometab-quick-settings-action" });
        const addLabel = addWidgetRow.createDiv({ cls: "hometab-quick-settings-item-label" });
        setIcon(addLabel.createSpan({ cls: "hometab-quick-settings-item-icon" }), "plus");
        addLabel.createSpan({ text: "Add Widget" });
        addWidgetRow.addEventListener("click", () => {
            dropdownEl.classList.add("hidden");
            this.settingsBtnEl?.classList.remove("is-active");
            this.openAddWidgetModal();
        });

        const editRow = dropdownEl.createDiv({ cls: "hometab-quick-settings-item" });
        const editLabel = editRow.createDiv({ cls: "hometab-quick-settings-item-label" });
        setIcon(editLabel.createSpan({ cls: "hometab-quick-settings-item-icon" }), "layout-grid");
        editLabel.createSpan({ text: "Edit Layout" });
        const editToggleWrapper = editRow.createDiv({ cls: "hometab-toggle-wrapper" });
        const editCheckbox = editToggleWrapper.createEl("input", { type: "checkbox", cls: "hometab-toggle-checkbox" });
        editCheckbox.checked = this.layoutManager.getEditMode();
        this.editMenuCheckbox = editCheckbox;
        editCheckbox.addEventListener("change", () => {
            this.toggleEditMode(editCheckbox.checked);
            if (editCheckbox.checked) {
                dropdownEl.classList.add("hidden");
                this.settingsBtnEl?.classList.remove("is-active");
            }
        });
        editRow.addEventListener("click", (e) => {
            if (e.target !== editCheckbox) editCheckbox.click();
        });

        dropdownEl.createEl("hr", { cls: "hometab-settings-divider" });
        dropdownEl.createDiv({ cls: "hometab-quick-settings-header", text: "Wallpaper" });

        const bgUrlWrapper = dropdownEl.createDiv({ cls: "hometab-settings-input-wrapper hometab-wallpaper-input-wrapper" });
        const curBg = this.settingsManager.settings.backgroundImage || "";
        const bgUrlInput = bgUrlWrapper.createEl("input", {
            type: "text",
            placeholder: "Image URL...",
            value: curBg.startsWith("preset:") ? "" : curBg,
            cls: "hometab-settings-text-input"
        });

        const setBgBtn = bgUrlWrapper.createEl("button", { text: "Set", cls: "hometab-wallpaper-set-btn" });
        const localPickerBtn = bgUrlWrapper.createEl("button", { cls: "hometab-wallpaper-local-btn", title: "Upload Local Image" });
        setIcon(localPickerBtn, "image-plus");
        const fileInput = bgUrlWrapper.createEl("input", {
            type: "file",
            attr: { accept: "image/*" },
            cls: "hometab-wallpaper-file-input hidden"
        });

        localPickerBtn.addEventListener("click", () => fileInput.click());

        const presetsRow = dropdownEl.createDiv({ cls: "hometab-wallpaper-presets-row" });
        const scenicRow = dropdownEl.createDiv({ cls: "hometab-wallpaper-gallery" });
        const galleryContainer = dropdownEl.createDiv({ cls: "hometab-wallpaper-gallery" });

        const renderPresetChips = () => {
            presetsRow.empty();
            for (const preset of GRADIENT_PRESETS) {
                const chip = presetsRow.createEl("button", {
                    cls: `hometab-preset-chip${this.settingsManager.settings.backgroundImage === preset.id ? " is-active" : ""}`,
                    attr: { title: preset.name }
                });
                if (preset.id === "preset:none") {
                    setIcon(chip, "ban");
                } else {
                    chip.setCssStyles({ backgroundImage: preset.css });
                }
                chip.addEventListener("click", () => {
                    void (async () => {
                        this.settingsManager.settings.backgroundImage = preset.id;
                        bgUrlInput.value = "";
                        await this.settingsManager.saveSettings();
                        renderPresetChips();
                        renderScenicThumbs();
                        this.renderWallpaperGallery(galleryContainer, bgUrlInput);
                    })();
                });
            }
        };

        const renderScenicThumbs = () => {
            scenicRow.empty();
            for (const scenic of SCENIC_PRESETS) {
                const thumb = scenicRow.createDiv({
                    cls: `hometab-wallpaper-thumbnail${this.settingsManager.settings.backgroundImage === scenic.id ? " active" : ""}`,
                    attr: { title: scenic.name }
                });
                if (scenic.imageUrl) {
                    thumb.setCssStyles({ backgroundImage: `url("${scenic.imageUrl}")` });
                }
                thumb.addEventListener("click", () => {
                    void (async () => {
                        this.settingsManager.settings.backgroundImage = scenic.id;
                        bgUrlInput.value = "";
                        await this.settingsManager.saveSettings();
                        renderPresetChips();
                        renderScenicThumbs();
                        this.renderWallpaperGallery(galleryContainer, bgUrlInput);
                    })();
                });
            }
        };

        renderPresetChips();
        renderScenicThumbs();

        const addWallpaperToHistory = async (url: string) => {
            if (!url) return;
            const settings = this.settingsManager.settings;
            settings.backgroundImage = url;
            settings.recentWallpapers = settings.recentWallpapers.filter((w) => w !== url);
            settings.recentWallpapers.unshift(url);
            if (settings.recentWallpapers.length > 9) {
                settings.recentWallpapers = settings.recentWallpapers.slice(0, 9);
            }
            await this.settingsManager.saveSettings();
            this.renderWallpaperGallery(galleryContainer, bgUrlInput);
        };

        setBgBtn.addEventListener("click", () => void addWallpaperToHistory(bgUrlInput.value.trim()));
        bgUrlInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") void addWallpaperToHistory(bgUrlInput.value.trim());
        });

        fileInput.addEventListener("change", (e) => {
            const files = (e.target as HTMLInputElement).files;
            if (files && files.length > 0) {
                void (async () => {
                    const localRef = await saveUploadedWallpaper(
                        this.app.vault.adapter,
                        this.settingsManager.getWallpaperDir(),
                        files[0]
                    );
                    bgUrlInput.value = "";
                    await addWallpaperToHistory(localRef);
                    renderPresetChips();
                    renderScenicThumbs();
                })();
            }
        });

        const fitWrapper = dropdownEl.createDiv({ cls: "hometab-settings-dropdown-wrapper" });
        fitWrapper.createSpan({ text: "Fit:", cls: "hometab-settings-label" });
        const fitSelect = fitWrapper.createEl("select", { cls: "hometab-settings-select" });
        fitSelect.createEl("option", { value: "cover", text: "Cover" });
        fitSelect.createEl("option", { value: "contain", text: "Contain" });
        fitSelect.value = this.settingsManager.settings.wallpaperFit || "cover";
        fitSelect.addEventListener("change", () => {
            this.settingsManager.settings.wallpaperFit = fitSelect.value;
            void this.settingsManager.saveSettings();
        });

        const bgOpacityWrapper = dropdownEl.createDiv({ cls: "hometab-settings-slider-wrapper" });
        bgOpacityWrapper.createSpan({ text: "Opacity:", cls: "hometab-settings-label" });
        const bgOpacityInput = bgOpacityWrapper.createEl("input", {
            type: "range",
            attr: { min: "0", max: "1", step: "0.05" },
            cls: "hometab-settings-slider"
        });
        bgOpacityInput.value = this.settingsManager.settings.backgroundOpacity.toString();
        bgOpacityInput.addEventListener("change", () => {
            this.settingsManager.settings.backgroundOpacity = parseFloat(bgOpacityInput.value);
            void this.settingsManager.saveSettings();
        });

        const glassTintWrapper = dropdownEl.createDiv({ cls: "hometab-settings-slider-wrapper" });
        glassTintWrapper.createSpan({ text: "Glass Tint:", cls: "hometab-settings-label" });
        const glassTintInput = glassTintWrapper.createEl("input", {
            type: "range",
            attr: { min: "0.15", max: "0.85", step: "0.05" },
            cls: "hometab-settings-slider"
        });
        glassTintInput.value = String(this.settingsManager.settings.glassTintOpacity ?? 0.45);
        glassTintInput.addEventListener("input", () => {
            this.containerEl.style.setProperty("--hometab-glass-tint", glassTintInput.value);
        });
        glassTintInput.addEventListener("change", () => {
            this.settingsManager.settings.glassTintOpacity = parseFloat(glassTintInput.value);
            void this.settingsManager.saveSettings();
        });

        const glassBlurWrapper = dropdownEl.createDiv({ cls: "hometab-settings-slider-wrapper" });
        glassBlurWrapper.createSpan({ text: "Glass Blur:", cls: "hometab-settings-label" });
        const glassBlurInput = glassBlurWrapper.createEl("input", {
            type: "range",
            attr: { min: "0", max: "40", step: "2" },
            cls: "hometab-settings-slider"
        });
        glassBlurInput.value = String(this.settingsManager.settings.glassBlur ?? 24);
        glassBlurInput.addEventListener("input", () => {
            this.containerEl.style.setProperty("--hometab-glass-blur", `${glassBlurInput.value}px`);
        });
        glassBlurInput.addEventListener("change", () => {
            this.settingsManager.settings.glassBlur = parseFloat(glassBlurInput.value);
            void this.settingsManager.saveSettings();
        });

        dropdownEl.appendChild(scenicRow);
        dropdownEl.appendChild(galleryContainer);
        this.galleryRenderer = () => {
            renderPresetChips();
            renderScenicThumbs();
            this.renderWallpaperGallery(galleryContainer, bgUrlInput);
        };
        this.galleryRenderer();

        dropdownEl.createEl("hr", { cls: "hometab-settings-divider" });
        dropdownEl.createDiv({ cls: "hometab-quick-settings-header", text: "Display" });

        const addToggleRow = (label: string, initial: boolean, onChange: (val: boolean) => Promise<void>) => {
            const itemEl = dropdownEl.createDiv({ cls: "hometab-quick-settings-item" });
            itemEl.createSpan({ text: label });
            const toggleWrapper = itemEl.createDiv({ cls: "hometab-toggle-wrapper" });
            const toggleEl = toggleWrapper.createEl("input", { type: "checkbox", cls: "hometab-toggle-checkbox" });
            toggleEl.checked = initial;
            toggleEl.addEventListener("change", () => void onChange(toggleEl.checked));
            itemEl.addEventListener("click", (e) => {
                if (e.target !== toggleEl) toggleEl.click();
            });
        };

        addToggleRow("Glassmorphism UI", !!this.settingsManager.settings.enableGlassmorphism, async (val) => {
            this.settingsManager.settings.enableGlassmorphism = val;
            await this.settingsManager.saveSettings();
        });

        addToggleRow("Show Greeting Header", this.settingsManager.settings.showHeaderBar !== false, async (val) => {
            this.settingsManager.settings.showHeaderBar = val;
            await this.settingsManager.saveSettings();
        });

        addToggleRow("Show Search Bar", this.settingsManager.settings.showSearchBar !== false, async (val) => {
            this.settingsManager.settings.showSearchBar = val;
            await this.settingsManager.saveSettings();
        });
    }

    private renderWallpaperGallery(container: HTMLElement, urlInput: HTMLInputElement) {
        container.empty();
        const wallpapers = this.settingsManager.settings.recentWallpapers || [];
        if (wallpapers.length === 0) return;

        const frag = createFragment();
        wallpapers.forEach((url) => {
            const thumb = createDiv({ cls: "hometab-wallpaper-thumbnail" });
            if (url === this.settingsManager.settings.backgroundImage) thumb.addClass("active");
            thumb.setCssStyles({ backgroundImage: `url("${resolveWallpaperUrl(url, this.app.vault.adapter)}")` });

            thumb.addEventListener("click", () => {
                void (async () => {
                    const settings = this.settingsManager.settings;
                    settings.backgroundImage = url;
                    settings.recentWallpapers = settings.recentWallpapers.filter((w) => w !== url);
                    settings.recentWallpapers.unshift(url);
                    urlInput.value = url.startsWith("data:") ? "" : url;
                    await this.settingsManager.saveSettings();
                    this.renderWallpaperGallery(container, urlInput);
                })();
            });

            const deleteBtn = thumb.createDiv({ cls: "hometab-wallpaper-delete-btn" });
            setIcon(deleteBtn, "x");
            deleteBtn.addEventListener("click", (e) => {
                e.stopPropagation();
                void (async () => {
                    const settings = this.settingsManager.settings;
                    settings.recentWallpapers = settings.recentWallpapers.filter((w) => w !== url);
                    if (settings.backgroundImage === url) {
                        settings.backgroundImage = "";
                        urlInput.value = "";
                    }
                    await this.settingsManager.saveSettings();
                    this.renderWallpaperGallery(container, urlInput);
                })();
            });
            frag.appendChild(thumb);
        });
        container.appendChild(frag);
    }
}

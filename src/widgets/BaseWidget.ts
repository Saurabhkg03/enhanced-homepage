import { App, Component, Menu, setIcon } from "obsidian";
import { IWidget, WidgetConfig, WidgetInstanceContext } from "../types/widget";
import { WIDGET_CATALOG } from "./WidgetCatalog";

export abstract class BaseWidget extends Component implements IWidget {
    public config: WidgetConfig;
    public containerEl: HTMLElement;
    protected bodyEl: HTMLElement;
    protected app: App;
    protected context?: WidgetInstanceContext;
    private titleEl: HTMLElement | null = null;
    private sizeLabelEl: HTMLElement | null = null;
    private renderRetryTimer: number | null = null;
    private renderRunId = 0;
    private renderRetryCount = 0;

    constructor(config: WidgetConfig) {
        super();
        this.config = config;
    }

    protected getPlacementConfig<T extends object>(): T {
        return (this.context?.placement?.config || {}) as T;
    }

    protected showLoading(text = "Loading..."): void {
        this.bodyEl.empty();
        this.bodyEl.createDiv({ cls: "hometab-loading", text });
    }

    mount(app: App, parentEl: HTMLElement, context?: WidgetInstanceContext): void {
        this.app = app;
        this.context = context;

        const placement = context?.placement;
        const catalogEntry = WIDGET_CATALOG[this.config.kind];
        const w = placement?.w ?? this.config.defaultW;
        const h = placement?.h ?? this.config.defaultH;
        const minW = this.config.minW ?? catalogEntry?.minW ?? 3;
        const minH = this.config.minH ?? catalogEntry?.minH ?? 2;
        const accent = this.config.accent ?? catalogEntry?.accent ?? "#8b5cf6";

        this.containerEl = parentEl.createDiv({
            cls: `hometab-widget hometab-widget-${this.config.kind}`,
            attr: {
                "data-widget-id": placement?.id || this.config.id,
                "data-widget-kind": this.config.kind,
                "data-w": String(w),
                "data-h": String(h),
                "data-min-w": String(minW),
                "data-min-h": String(minH)
            }
        });

        this.containerEl.setCssProps({
            "--hometab-col-span": String(w),
            "--hometab-widget-accent": accent
        });
        if (placement?.minHeight && placement.minHeight > 0) {
            this.containerEl.setCssStyles({ minHeight: `${placement.minHeight}px` });
            this.containerEl.setAttribute("data-min-height", String(placement.minHeight));
        }

        this.renderHeader(w);
        this.bodyEl = this.containerEl.createDiv({ cls: "hometab-widget-body" });
        this.renderEditChrome(w, minW, placement?.minHeight);
        this.renderSafely();
    }

    onunload(): void {
        this.renderRunId++;
        if (this.renderRetryTimer !== null) {
            window.clearTimeout(this.renderRetryTimer);
            this.renderRetryTimer = null;
        }
        if (this.containerEl) {
            this.containerEl.empty();
            this.containerEl.remove();
        }
    }

    public syncSizeDisplay(requestedW: number, effectiveSpan?: number, minHeight?: number) {
        const span = effectiveSpan ?? requestedW;
        this.containerEl?.setAttribute("data-w", String(requestedW));
        this.containerEl?.setCssProps({ "--hometab-col-span": String(span) });

        if (minHeight && minHeight > 0) {
            this.containerEl.setCssStyles({ minHeight: `${minHeight}px` });
            this.containerEl.setAttribute("data-min-height", String(minHeight));
        } else if (this.containerEl) {
            this.containerEl.setCssStyles({ minHeight: "" });
            this.containerEl.removeAttribute("data-min-height");
        }

        if (this.sizeLabelEl) {
            this.sizeLabelEl.setText(`${formatColLabel(requestedW)}${minHeight ? ` · ${minHeight}px` : " · Auto"}`);
        }
    }

    protected renderHeader(_initialW = 4): void {
        const headerEl = this.containerEl.createDiv({ cls: "hometab-widget-header" });

        const titleContainer = headerEl.createDiv({ cls: "hometab-widget-title-container" });

        const gripEl = titleContainer.createSpan({
            cls: "hometab-drag-grip",
            attr: { title: "Drag to reorder", "aria-label": "Drag to reorder" }
        });
        setIcon(gripEl, "grip-vertical");

        const iconEl = titleContainer.createDiv({ cls: "hometab-widget-header-icon" });
        if (this.config.icon) {
            setIcon(iconEl, this.config.icon);
        }

        const displayTitle = this.context?.placement?.title?.trim() || this.config.name;
        this.titleEl = titleContainer.createEl("h3", {
            text: displayTitle,
            cls: "hometab-widget-title"
        });

        const rightEl = headerEl.createDiv({ cls: "hometab-widget-header-right" });
        const customActionsEl = rightEl.createDiv({ cls: "hometab-widget-custom-actions" });

        headerEl.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const menu = new Menu();
            menu.addItem((item) =>
                item
                    .setTitle("Configure widget")
                    .setIcon("settings")
                    .onClick(() => this.context?.openConfigModal())
            );
            if (this.context?.onDuplicate) {
                menu.addItem((item) =>
                    item
                        .setTitle("Duplicate widget")
                        .setIcon("copy")
                        .onClick(() => this.context?.onDuplicate?.())
                );
            }
            if (this.context?.onDelete) {
                menu.addSeparator();
                menu.addItem((item) =>
                    item
                        .setTitle("Remove widget")
                        .setIcon("trash-2")
                        .onClick(() => this.context?.onDelete?.())
                );
            }
            menu.showAtMouseEvent(e);
        });
        this.renderHeaderActions(customActionsEl);

        if (this.hasViewAllAction()) {
            const viewAllEl = rightEl.createEl("a", {
                text: "View all",
                cls: "hometab-widget-action-link",
                href: "#"
            });
            viewAllEl.addEventListener("click", (e) => {
                e.preventDefault();
                this.onViewAllClick();
            });
        }

        const gearBtn = rightEl.createEl("button", {
            cls: "hometab-widget-icon-btn hometab-widget-gear-btn clickable-icon",
            attr: { "aria-label": "Configure widget", title: "Configure widget" }
        });
        setIcon(gearBtn, "settings");
        gearBtn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.context?.openConfigModal();
        });

        const editToolbar = rightEl.createDiv({ cls: "hometab-widget-edit-toolbar" });
        const addCtrlBtn = (icon: string, label: string, action: string) => {
            const btn = editToolbar.createEl("button", {
                cls: "hometab-widget-icon-btn clickable-icon",
                attr: {
                    "aria-label": label,
                    title: label,
                    "data-edit-action": action
                }
            });
            setIcon(btn, icon);
            return btn;
        };

        addCtrlBtn("arrow-left", "Move backward", "move-back");
        addCtrlBtn("arrow-right", "Move forward", "move-forward");
        addCtrlBtn("copy", "Duplicate widget", "duplicate");
        addCtrlBtn("trash-2", "Remove widget", "delete").addClass("is-danger");
    }

    private renderEditChrome(w: number, minW: number, minHeight?: number) {
        const footerEl = this.containerEl.createDiv({ cls: "hometab-widget-edit-footer" });

        const widthGroup = footerEl.createDiv({ cls: "hometab-size-stepper" });
        widthGroup.createSpan({ text: "Width", cls: "hometab-size-stepper-label" });
        const wDec = widthGroup.createEl("button", {
            text: "−",
            cls: "hometab-size-step-btn",
            attr: { "data-size-step": "w:-1", title: "Decrease width" }
        });
        const wInc = widthGroup.createEl("button", {
            text: "+",
            cls: "hometab-size-step-btn",
            attr: { "data-size-step": "w:1", title: "Increase width" }
        });
        wDec.setAttribute("data-min-w", String(minW));
        wInc.setAttribute("data-min-w", String(minW));

        this.sizeLabelEl = footerEl.createSpan({
            text: `${formatColLabel(w)}${minHeight ? ` · ${minHeight}px` : " · Auto"}`,
            cls: "hometab-size-footer-readout"
        });

        const resetHBtn = footerEl.createEl("button", {
            text: "Auto H",
            cls: "hometab-size-step-btn hometab-auto-h-btn",
            attr: { "data-reset-height": "1", title: "Reset height to auto" }
        });
        void resetHBtn;

        const resizeHandle = this.containerEl.createDiv({
            cls: "hometab-resize-handle",
            attr: {
                tabindex: "0",
                role: "slider",
                "aria-label": "Drag to resize width or height (double-click to reset height)",
                title: "Drag to resize · Double-click to reset height"
            }
        });
        setIcon(resizeHandle, "scaling");
    }

    protected renderHeaderActions(_actionsEl: HTMLElement): void {
        // Optional hook for subclass header buttons
    }

    protected hasViewAllAction(): boolean {
        return false;
    }

    protected onViewAllClick(): void {
        // Subclasses can override this
    }

    abstract render(): void | Promise<void>;

    refresh(_changedPaths?: ReadonlySet<string>): void {
        if (!this.bodyEl) return;
        this.bodyEl.empty();
        this.renderSafely();
    }

    private renderSafely(): void {
        const runId = ++this.renderRunId;
        this.renderRetryCount = 0;
        this.invokeRender(runId);
    }

    private invokeRender(runId: number): void {
        try {
            const result = this.render();
            if (result) {
                void result.catch((error: unknown) => this.handleRenderError(runId, error));
            }
        } catch (error: unknown) {
            this.handleRenderError(runId, error);
        }
    }

    private handleRenderError(runId: number, error: unknown): void {
        if (runId !== this.renderRunId) return;
        if (this.renderRetryCount < 1) {
            this.renderRetryCount++;
            this.bodyEl?.empty();
            this.renderRetryTimer = window.setTimeout(() => {
                this.renderRetryTimer = null;
                if (runId === this.renderRunId) this.invokeRender(runId);
            }, 250);
            return;
        }
        console.error(`Enhanced Homepage: Failed to render widget ${this.config.kind}`, error);
    }

    public updateTitleDisplay(newTitle?: string) {
        if (this.titleEl) {
            this.titleEl.setText(newTitle?.trim() || this.config.name);
        }
    }
}

export function formatColLabel(w: number): string {
    if (w >= 12) return "Full";
    if (w === 8) return "2 cols";
    if (w === 6) return "½ row";
    if (w === 4) return "1 col";
    return `${w}/12`;
}

import { App, Component } from "obsidian";
import { SettingsManager } from "./SettingsManager";
import { GRID_COLUMNS } from "../constants";
import { formatColLabel } from "../widgets/BaseWidget";

const DRAG_THRESHOLD_PX = 4;
const AUTO_SCROLL_EDGE_PX = 68;
const AUTO_SCROLL_MAX_SPEED = 14;

export interface LayoutActionCallbacks {
    onMoveWidget: (widgetId: string, delta: -1 | 1) => void;
    onDuplicateWidget: (widgetId: string) => void;
    onDeleteWidget: (widgetId: string) => void;
    onPreviewResize: (widgetId: string, w: number, minHeight?: number) => void;
    onResizeWidget: (widgetId: string, w: number, minHeight?: number) => void;
    onReorderWidgets: (newOrderIds: string[]) => void;
}

export class LayoutManager extends Component {
    private app: App;
    private settingsManager: SettingsManager;
    private callbacks: LayoutActionCallbacks;

    private activeContainer: HTMLElement | null = null;
    private scrollContainer: HTMLElement | null = null;
    private isEditing = false;

    private pointerDownHandler: ((e: PointerEvent) => void) | null = null;
    private clickHandler: ((e: MouseEvent) => void) | null = null;
    private dblClickHandler: ((e: MouseEvent) => void) | null = null;
    private keyDownHandler: ((e: KeyboardEvent) => void) | null = null;
    private cleanupActiveSession: (() => void) | null = null;

    constructor(app: App, settingsManager: SettingsManager, callbacks: LayoutActionCallbacks) {
        super();
        this.app = app;
        this.settingsManager = settingsManager;
        this.callbacks = callbacks;
    }

    public setEditMode(editing: boolean) {
        this.isEditing = editing;
        if (!editing) {
            this.cleanupActiveSession?.();
        }
        if (this.activeContainer) {
            this.activeContainer.toggleClass("is-editing", editing);
        }
    }

    public getEditMode(): boolean {
        return this.isEditing;
    }

    public bindGrid(gridEl: HTMLElement, scrollEl: HTMLElement | null) {
        this.unbind();
        this.activeContainer = gridEl;
        this.scrollContainer = scrollEl;
        gridEl.toggleClass("is-editing", this.isEditing);

        this.pointerDownHandler = (e: PointerEvent) => {
            if (!this.isEditing) return;
            if (e.button !== 0 && e.pointerType === "mouse") return;
            const target = e.target as HTMLElement | null;
            if (!target) return;

            // Corner resize handle in Edit Layout mode
            const resizeHandle = target.closest(".hometab-resize-handle") as HTMLElement | null;
            if (resizeHandle && gridEl.contains(resizeHandle)) {
                const widgetEl = resizeHandle.closest(".hometab-widget") as HTMLElement | null;
                if (widgetEl && widgetEl.parentElement === gridEl) {
                    e.preventDefault();
                    e.stopPropagation();
                    this.startResizeSession(gridEl, widgetEl, e);
                }
                return;
            }

            // Never steal clicks from buttons, links, or inputs
            if (target.closest("a, button, input, select, textarea, .hometab-size-step-btn")) {
                return;
            }

            const isTouch = e.pointerType === "touch";
            const dragSource = isTouch
                ? target.closest(".hometab-drag-grip, .hometab-widget-title-container")
                : target.closest(".hometab-widget-header");

            if (!dragSource || !gridEl.contains(dragSource)) return;

            const widgetEl = dragSource.closest(".hometab-widget") as HTMLElement | null;
            if (!widgetEl || widgetEl.parentElement !== gridEl) return;

            this.startDragSession(gridEl, widgetEl, e);
        };

        this.clickHandler = (e: MouseEvent) => {
            const target = e.target as HTMLElement | null;
            if (!target) return;

            const resetHBtn = target.closest("[data-reset-height]") as HTMLElement | null;
            if (resetHBtn && gridEl.contains(resetHBtn)) {
                e.preventDefault();
                e.stopPropagation();
                const widgetEl = resetHBtn.closest(".hometab-widget") as HTMLElement | null;
                const widgetId = widgetEl?.getAttribute("data-widget-id");
                if (!widgetEl || !widgetId) return;
                const curW = Number(widgetEl.getAttribute("data-w")) || 4;
                this.callbacks.onResizeWidget(widgetId, curW, undefined);
                return;
            }

            if (!this.isEditing) return;

            const actionBtn = target.closest("[data-edit-action]") as HTMLElement | null;
            if (actionBtn && gridEl.contains(actionBtn)) {
                e.preventDefault();
                e.stopPropagation();
                const widgetEl = actionBtn.closest(".hometab-widget") as HTMLElement | null;
                const widgetId = widgetEl?.getAttribute("data-widget-id");
                if (!widgetId) return;

                const action = actionBtn.getAttribute("data-edit-action");
                if (action === "move-back") this.callbacks.onMoveWidget(widgetId, -1);
                else if (action === "move-forward") this.callbacks.onMoveWidget(widgetId, 1);
                else if (action === "duplicate") this.callbacks.onDuplicateWidget(widgetId);
                else if (action === "delete") this.callbacks.onDeleteWidget(widgetId);
                return;
            }

            const stepBtn = target.closest("[data-size-step]") as HTMLElement | null;
            if (stepBtn && gridEl.contains(stepBtn)) {
                e.preventDefault();
                e.stopPropagation();
                const widgetEl = stepBtn.closest(".hometab-widget") as HTMLElement | null;
                const widgetId = widgetEl?.getAttribute("data-widget-id");
                if (!widgetEl || !widgetId) return;

                const spec = stepBtn.getAttribute("data-size-step") || "";
                const [, deltaStr] = spec.split(":");
                const delta = parseInt(deltaStr, 10) || 0;
                this.stepWidgetWidth(gridEl, widgetEl, widgetId, delta);
            }
        };

        this.dblClickHandler = (e: MouseEvent) => {
            const target = e.target as HTMLElement | null;
            const handle = target?.closest(".hometab-resize-handle") as HTMLElement | null;
            if (!handle || !gridEl.contains(handle)) return;
            const widgetEl = handle.closest(".hometab-widget") as HTMLElement | null;
            const widgetId = widgetEl?.getAttribute("data-widget-id");
            if (!widgetEl || !widgetId) return;
            e.preventDefault();
            e.stopPropagation();
            const curW = Number(widgetEl.getAttribute("data-w")) || 4;
            this.callbacks.onResizeWidget(widgetId, curW, undefined);
        };

        this.keyDownHandler = (e: KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            if (!target || !target.hasClass("hometab-resize-handle")) return;

            const widgetEl = target.closest(".hometab-widget") as HTMLElement | null;
            const widgetId = widgetEl?.getAttribute("data-widget-id");
            if (!widgetEl || !widgetId) return;

            if (e.key === "ArrowRight") {
                e.preventDefault();
                this.stepWidgetWidth(gridEl, widgetEl, widgetId, 1);
            } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                this.stepWidgetWidth(gridEl, widgetEl, widgetId, -1);
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const curW = Number(widgetEl.getAttribute("data-w")) || 4;
                const curMinH = Number(widgetEl.getAttribute("data-min-height")) || widgetEl.getBoundingClientRect().height;
                const nextMinH = clamp(Math.round(curMinH + (e.key === "ArrowDown" ? 24 : -24)), 140, 900);
                this.callbacks.onResizeWidget(widgetId, curW, nextMinH);
            }
        };

        gridEl.addEventListener("pointerdown", this.pointerDownHandler);
        gridEl.addEventListener("click", this.clickHandler);
        gridEl.addEventListener("dblclick", this.dblClickHandler);
        gridEl.addEventListener("keydown", this.keyDownHandler);
    }

    private isNarrowViewport(gridEl: HTMLElement): boolean {
        return gridEl.clientWidth < 680 || window.innerWidth <= 768 || document.body.hasClass("is-phone");
    }

    private stepWidgetWidth(gridEl: HTMLElement, widgetEl: HTMLElement, widgetId: string, dw: number) {
        if (this.isNarrowViewport(gridEl)) return;
        const minW = Number(widgetEl.getAttribute("data-min-w")) || 3;
        const curW = Number(widgetEl.getAttribute("data-w")) || 4;
        const nextW = clamp(curW + dw, minW, GRID_COLUMNS);
        if (nextW === curW) return;
        const curMinH = Number(widgetEl.getAttribute("data-min-height")) || undefined;
        this.callbacks.onResizeWidget(widgetId, nextW, curMinH);
    }

    private startResizeSession(gridEl: HTMLElement, widgetEl: HTMLElement, downEvent: PointerEvent) {
        this.cleanupActiveSession?.();

        const widgetId = widgetEl.getAttribute("data-widget-id");
        if (!widgetId) return;

        const pointerId = downEvent.pointerId;
        const startX = downEvent.clientX;
        const startY = downEvent.clientY;
        const startRect = widgetEl.getBoundingClientRect();
        const origW = Number(widgetEl.getAttribute("data-w")) || 4;
        const origMinHAttr = widgetEl.getAttribute("data-min-height");
        const origMinH = origMinHAttr ? Number(origMinHAttr) : undefined;
        const minW = Number(widgetEl.getAttribute("data-min-w")) || 3;

        const narrow = this.isNarrowViewport(gridEl);
        const gridWidth = Math.max(300, gridEl.clientWidth);
        const gap = this.settingsManager.settings.gridGap || 16;
        const colStep = (gridWidth - (GRID_COLUMNS - 1) * gap) / GRID_COLUMNS + gap;

        let curW = origW;
        let curMinH = origMinH;

        widgetEl.addClass("hometab-widget-resizing");
        document.body.addClass("hometab-is-resizing");

        const badgeEl = widgetEl.createDiv({
            cls: "hometab-size-badge",
            text: formatBadgeText(origW, origMinH, narrow)
        });

        const onPointerMove = (moveEvent: PointerEvent) => {
            if (moveEvent.pointerId !== pointerId) return;
            moveEvent.preventDefault();

            const dx = moveEvent.clientX - startX;
            const dy = moveEvent.clientY - startY;

            const rawW = narrow ? origW : clamp(origW + Math.round(dx / colStep), minW, GRID_COLUMNS);
            // Snap cleanly near standard grid widths (4 = 1 col, 6 = 1/2, 8 = 2 cols, 12 = Full)
            const nextW = narrow ? origW : snapFriendlyWidth(rawW, minW);

            let nextMinH = origMinH;
            if (Math.abs(dy) >= 20 || origMinH !== undefined) {
                nextMinH = clamp(Math.round(startRect.height + dy), 140, 900);
            }

            if (nextW !== curW || nextMinH !== curMinH) {
                curW = nextW;
                curMinH = nextMinH;
                this.callbacks.onPreviewResize(widgetId, curW, curMinH);
                badgeEl.setText(formatBadgeText(curW, curMinH, narrow));
            }
        };

        const cleanup = (commit: boolean) => {
            window.removeEventListener("pointermove", onPointerMove);
            window.removeEventListener("pointerup", onPointerUp);
            window.removeEventListener("pointercancel", onPointerCancel);
            window.removeEventListener("keydown", onEscKey, true);

            widgetEl.removeClass("hometab-widget-resizing");
            document.body.removeClass("hometab-is-resizing");
            badgeEl.remove();
            this.cleanupActiveSession = null;

            if (!commit) {
                this.callbacks.onPreviewResize(widgetId, origW, origMinH);
                return;
            }

            if (curW !== origW || curMinH !== origMinH) {
                this.callbacks.onResizeWidget(widgetId, curW, curMinH);
            }
        };

        const onPointerUp = (upEvent: PointerEvent) => {
            if (upEvent.pointerId !== pointerId) return;
            cleanup(true);
        };

        const onPointerCancel = (cancelEvent: PointerEvent) => {
            if (cancelEvent.pointerId !== pointerId) return;
            cleanup(false);
        };

        const onEscKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                cleanup(false);
            }
        };

        this.cleanupActiveSession = () => cleanup(false);

        window.addEventListener("pointermove", onPointerMove, { passive: false });
        window.addEventListener("pointerup", onPointerUp);
        window.addEventListener("pointercancel", onPointerCancel);
        window.addEventListener("keydown", onEscKey, true);
    }

    private startDragSession(gridEl: HTMLElement, widgetEl: HTMLElement, downEvent: PointerEvent) {
        this.cleanupActiveSession?.();

        const startX = downEvent.clientX;
        const startY = downEvent.clientY;
        const pointerId = downEvent.pointerId;
        const originalNextSibling = widgetEl.nextSibling;

        let draggingStarted = false;
        let cloneEl: HTMLElement | null = null;
        let markerEl: HTMLElement | null = null;
        let rafId: number | null = null;
        let autoScrollRafId: number | null = null;
        let pendingX = startX;
        let pendingY = startY;
        let targetInsertBefore: Node | null = null;

        const beginDrag = () => {
            draggingStarted = true;
            const rect = widgetEl.getBoundingClientRect();

            document.body.addClass("hometab-is-dragging");

            cloneEl = widgetEl.cloneNode(true) as HTMLElement;
            cloneEl.addClass("hometab-widget-drag");
            cloneEl.addClass("hometab-widget-fallback");
            cloneEl.setCssStyles({
                left: `${rect.left}px`,
                top: `${rect.top}px`,
                width: `${rect.width}px`,
                height: `${rect.height}px`
            });
            cloneEl.setCssProps({
                "--hometab-drag-dx": "0px",
                "--hometab-drag-dy": "0px"
            });
            document.body.appendChild(cloneEl);

            markerEl = document.body.createDiv({ cls: "hometab-drop-marker hometab-hidden" });

            widgetEl.addClass("hometab-widget-ghost");
            widgetEl.addClass("hometab-widget-chosen");

            startAutoScroll();
        };

        const startAutoScroll = () => {
            const stepScroll = () => {
                autoScrollRafId = null;
                if (!draggingStarted || !this.scrollContainer) return;

                const scrollRect = this.scrollContainer.getBoundingClientRect();
                let dyScroll = 0;
                if (pendingY < scrollRect.top + AUTO_SCROLL_EDGE_PX) {
                    const ratio = 1 - Math.max(0, pendingY - scrollRect.top) / AUTO_SCROLL_EDGE_PX;
                    dyScroll = -Math.ceil(ratio * AUTO_SCROLL_MAX_SPEED);
                } else if (pendingY > scrollRect.bottom - AUTO_SCROLL_EDGE_PX) {
                    const ratio = 1 - Math.max(0, scrollRect.bottom - pendingY) / AUTO_SCROLL_EDGE_PX;
                    dyScroll = Math.ceil(ratio * AUTO_SCROLL_MAX_SPEED);
                }

                if (dyScroll !== 0) {
                    this.scrollContainer.scrollTop += dyScroll;
                    updateDropTarget();
                }
                autoScrollRafId = window.requestAnimationFrame(stepScroll);
            };
            autoScrollRafId = window.requestAnimationFrame(stepScroll);
        };

        const updateDropTarget = () => {
            if (!markerEl) return;
            const widgets = Array.from(gridEl.querySelectorAll(".hometab-widget")) as HTMLElement[];
            let bestTarget: HTMLElement | null = null;
            let insertAfter = false;
            let bestDist = Infinity;

            for (const cand of widgets) {
                if (cand === widgetEl) continue;
                const r = cand.getBoundingClientRect();
                const cx = r.left + r.width / 2;
                const cy = r.top + r.height / 2;
                const inside = pendingX >= r.left && pendingX <= r.right && pendingY >= r.top && pendingY <= r.bottom;
                const dist = inside ? 0 : Math.hypot(pendingX - cx, pendingY - cy);

                if (dist < bestDist) {
                    bestDist = dist;
                    bestTarget = cand;
                    const sameRowBias = r.width < gridEl.clientWidth * 0.75;
                    insertAfter = sameRowBias ? pendingX > cx : pendingY > cy;
                }
            }

            if (!bestTarget) {
                markerEl.addClass("hometab-hidden");
                targetInsertBefore = null;
                return;
            }

            const tr = bestTarget.getBoundingClientRect();
            const isVerticalLayout = tr.width >= gridEl.clientWidth * 0.75;

            markerEl.removeClass("hometab-hidden");
            markerEl.toggleClass("is-horizontal", isVerticalLayout);
            markerEl.toggleClass("is-vertical", !isVerticalLayout);
            if (isVerticalLayout) {
                markerEl.setCssStyles({
                    left: `${tr.left}px`,
                    width: `${tr.width}px`,
                    height: "",
                    top: insertAfter ? `${tr.bottom + 4}px` : `${tr.top - 8}px`
                });
            } else {
                markerEl.setCssStyles({
                    top: `${tr.top}px`,
                    height: `${tr.height}px`,
                    width: "",
                    left: insertAfter ? `${tr.right + 4}px` : `${tr.left - 8}px`
                });
            }

            targetInsertBefore = insertAfter ? bestTarget.nextSibling : bestTarget;
        };

        const applyFrame = () => {
            rafId = null;
            if (!cloneEl) return;
            const dx = pendingX - startX;
            const dy = pendingY - startY;
            cloneEl.setCssProps({
                "--hometab-drag-dx": `${dx}px`,
                "--hometab-drag-dy": `${dy}px`
            });
            updateDropTarget();
        };

        const onPointerMove = (moveEvent: PointerEvent) => {
            if (moveEvent.pointerId !== pointerId) return;
            pendingX = moveEvent.clientX;
            pendingY = moveEvent.clientY;

            if (!draggingStarted) {
                if (Math.hypot(pendingX - startX, pendingY - startY) < DRAG_THRESHOLD_PX) return;
                beginDrag();
            }

            moveEvent.preventDefault();
            if (rafId === null) {
                rafId = window.requestAnimationFrame(applyFrame);
            }
        };

        const cleanup = (persist: boolean) => {
            window.removeEventListener("pointermove", onPointerMove);
            window.removeEventListener("pointerup", onPointerUp);
            window.removeEventListener("pointercancel", onPointerCancel);
            window.removeEventListener("keydown", onEscKey, true);

            if (rafId !== null) {
                window.cancelAnimationFrame(rafId);
                rafId = null;
            }
            if (autoScrollRafId !== null) {
                window.cancelAnimationFrame(autoScrollRafId);
                autoScrollRafId = null;
            }

            cloneEl?.remove();
            cloneEl = null;
            markerEl?.remove();
            markerEl = null;

            widgetEl.removeClass("hometab-widget-ghost");
            widgetEl.removeClass("hometab-widget-chosen");
            document.body.removeClass("hometab-is-dragging");
            this.cleanupActiveSession = null;

            if (!persist) {
                if (draggingStarted) {
                    gridEl.insertBefore(widgetEl, originalNextSibling);
                }
                return;
            }

            if (draggingStarted && targetInsertBefore !== undefined) {
                if (targetInsertBefore !== widgetEl && targetInsertBefore !== widgetEl.nextSibling) {
                    gridEl.insertBefore(widgetEl, targetInsertBefore);
                }
                const newOrder: string[] = [];
                gridEl.querySelectorAll(".hometab-widget").forEach((w) => {
                    const id = w.getAttribute("data-widget-id");
                    if (id) newOrder.push(id);
                });
                this.callbacks.onReorderWidgets(newOrder);
            }
        };

        const onPointerUp = (upEvent: PointerEvent) => {
            if (upEvent.pointerId !== pointerId) return;
            cleanup(true);
        };

        const onPointerCancel = (cancelEvent: PointerEvent) => {
            if (cancelEvent.pointerId !== pointerId) return;
            cleanup(false);
        };

        const onEscKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                cleanup(false);
            }
        };

        this.cleanupActiveSession = () => cleanup(false);

        window.addEventListener("pointermove", onPointerMove, { passive: false });
        window.addEventListener("pointerup", onPointerUp);
        window.addEventListener("pointercancel", onPointerCancel);
        window.addEventListener("keydown", onEscKey, true);
    }

    private unbind() {
        this.cleanupActiveSession?.();
        if (this.activeContainer) {
            if (this.pointerDownHandler) this.activeContainer.removeEventListener("pointerdown", this.pointerDownHandler);
            if (this.clickHandler) this.activeContainer.removeEventListener("click", this.clickHandler);
            if (this.dblClickHandler) this.activeContainer.removeEventListener("dblclick", this.dblClickHandler);
            if (this.keyDownHandler) this.activeContainer.removeEventListener("keydown", this.keyDownHandler);
        }
        this.activeContainer = null;
        this.scrollContainer = null;
        this.pointerDownHandler = null;
        this.clickHandler = null;
        this.dblClickHandler = null;
        this.keyDownHandler = null;
    }

    onunload(): void {
        this.unbind();
    }
}

function snapFriendlyWidth(rawW: number, minW: number): number {
    // Allow full 3..12 precision while keeping standard snaps (4, 6, 8, 12) crisp
    return clamp(rawW, minW, GRID_COLUMNS);
}

function formatBadgeText(w: number, minH: number | undefined, narrow: boolean): string {
    if (narrow) {
        return minH ? `${minH}px` : "Auto height";
    }
    return `${formatColLabel(w)} (${w}/12)${minH ? ` · ${minH}px` : ""}`;
}

function clamp(n: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, n));
}

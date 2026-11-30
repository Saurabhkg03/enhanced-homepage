import { App, Component } from "obsidian";
import { IWidget, WidgetInstanceContext, WidgetKind, WidgetPlacement } from "../types/widget";
import { DashboardPage } from "../types/settings";
import { SettingsManager } from "./SettingsManager";
import { PomodoroManager } from "./PomodoroManager";
import { BaseWidget } from "../widgets/BaseWidget";

import { ContinueWorkingWidget } from "../widgets/ContinueWorkingWidget";
import { QuickActionsWidget } from "../widgets/QuickActionsWidget";
import { PinnedWidget } from "../widgets/PinnedWidget";
import { RecentNotesWidget } from "../widgets/RecentNotesWidget";
import { DailyNoteWidget } from "../widgets/DailyNoteWidget";
import { TagsWidget } from "../widgets/TagsWidget";
import { BacklinksWidget } from "../widgets/BacklinksWidget";
import { QuickAccessWidget } from "../widgets/QuickAccessWidget";
import { CountdownWidget } from "../widgets/CountdownWidget";
import { PomodoroWidget } from "../widgets/PomodoroWidget";
import { DailyQuoteWidget } from "../widgets/DailyQuoteWidget";
import { HabitTrackerWidget } from "../widgets/HabitTrackerWidget";
import { TaskKanbanWidget } from "../widgets/TaskKanbanWidget";
import { VaultStatsWidget } from "../widgets/VaultStatsWidget";
import { OnThisDayWidget } from "../widgets/OnThisDayWidget";
import { NoteEmbedWidget } from "../widgets/NoteEmbedWidget";

export interface WidgetHostDependencies {
    settingsManager: SettingsManager;
    pomodoroManager: PomodoroManager;
}

export class WidgetManager extends Component {
    private app: App;
    private deps: WidgetHostDependencies;
    private instances: Map<string, IWidget> = new Map();

    constructor(app: App, deps: WidgetHostDependencies) {
        super();
        this.app = app;
        this.deps = deps;
    }

    private createWidgetInstance(kind: WidgetKind): BaseWidget {
        switch (kind) {
            case "recent-notes":
                return new RecentNotesWidget();
            case "quick-access":
                return new QuickAccessWidget();
            case "countdown":
                return new CountdownWidget();
            case "pomodoro":
                return new PomodoroWidget(this.deps.pomodoroManager);
            case "daily-quote":
                return new DailyQuoteWidget();
            case "habit-tracker":
                return new HabitTrackerWidget(this.deps.settingsManager);
            case "task-kanban":
                return new TaskKanbanWidget();
            case "vault-stats":
                return new VaultStatsWidget();
            case "on-this-day":
                return new OnThisDayWidget();
            case "note-embed":
                return new NoteEmbedWidget();
            case "continue-working":
                return new ContinueWorkingWidget(this.deps.settingsManager);
            case "quick-actions":
                return new QuickActionsWidget(this.deps.settingsManager);
            case "pinned":
                return new PinnedWidget();
            case "daily-note":
                return new DailyNoteWidget();
            case "tags":
                return new TagsWidget();
            case "backlinks":
                return new BacklinksWidget();
        }
    }

    public clearWidgets() {
        for (const widget of this.instances.values()) {
            this.removeChild(widget as unknown as Component);
            widget.onunload();
        }
        this.instances.clear();
    }

    public renderPage(
        containerEl: HTMLElement,
        page: DashboardPage,
        openConfigFor: (placement: WidgetPlacement) => void,
        actions?: {
            onDelete?: (placement: WidgetPlacement) => void;
            onDuplicate?: (placement: WidgetPlacement) => void;
        }
    ) {
        this.clearWidgets();
        containerEl.empty();

        for (const placement of page.widgets) {
            const widget = this.createWidgetInstance(placement.kind);
            const context: WidgetInstanceContext = {
                placement,
                settingsManager: this.deps.settingsManager,
                updateConfig: async (patch, reRender = true) => {
                    Object.assign(placement.config, patch);
                    await this.deps.settingsManager.saveSettings(true);
                    if (reRender) {
                        widget.refresh();
                    }
                },
                openConfigModal: () => openConfigFor(placement),
                onDelete: actions?.onDelete ? () => actions.onDelete!(placement) : undefined,
                onDuplicate: actions?.onDuplicate ? () => actions.onDuplicate!(placement) : undefined
            };

            this.instances.set(placement.id, widget);
            this.addChild(widget);

            try {
                widget.mount(this.app, containerEl, context);
            } catch (err) {
                console.error(`Enhanced Homepage: Failed to mount widget ${placement.kind} (${placement.id})`, err);
            }
        }
    }

    public refreshByKinds(kinds: Iterable<WidgetKind>, changedPaths?: ReadonlySet<string> | null) {
        const kindSet = kinds instanceof Set ? kinds : new Set<WidgetKind>(kinds);
        const pathsArg = changedPaths && changedPaths.size > 0 ? changedPaths : undefined;
        for (const widget of this.instances.values()) {
            if (kindSet.has(widget.config.kind)) {
                try {
                    widget.refresh(pathsArg);
                } catch (err) {
                    console.error(`Enhanced Homepage: Failed to refresh ${widget.config.kind}`, err);
                }
            }
        }
    }

    public refreshWidget(instanceId: string) {
        const widget = this.instances.get(instanceId);
        if (widget) {
            try {
                widget.refresh();
            } catch (err) {
                console.error(`Enhanced Homepage: Failed to refresh widget ${instanceId}`, err);
            }
        }
    }

    public syncWidgetVisual(instanceId: string, placement: WidgetPlacement, effectiveSpan?: number) {
        const widget = this.instances.get(instanceId);
        if (widget instanceof BaseWidget) {
            widget.syncSizeDisplay(placement.w, effectiveSpan ?? placement.w, placement.minHeight);
            widget.updateTitleDisplay(placement.title);
        }
    }

    onunload(): void {
        this.clearWidgets();
    }
}

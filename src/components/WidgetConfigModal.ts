import { App, Modal, Setting, setIcon } from "obsidian";
import { WidgetPlacement } from "../types/widget";
import { WIDGET_CATALOG, generateUid } from "../widgets/WidgetCatalog";
import { NoteHeadingSuggest, VaultPathSuggest } from "./SuggestInput";
import { IconPickerModal } from "./IconPickerModal";
import { GRID_COLUMNS } from "../constants";
import { PomodoroManager } from "../managers/PomodoroManager";
import { SettingsManager } from "../managers/SettingsManager";

export interface WidgetConfigModalDeps {
    placement: WidgetPlacement;
    settingsManager: SettingsManager;
    pomodoroManager: PomodoroManager;
    onSave: (updated: { title?: string; w: number; minHeight?: number; config: Record<string, unknown> }) => Promise<void>;
    onDelete?: () => Promise<void>;
}

interface RecentNotesDraft {
    limit?: number;
    sortBy?: string;
    showFolder?: boolean;
    includeFolders?: string[];
    excludeFolders?: string[];
}

interface QuickAccessDraft {
    columns?: number;
    items?: Array<{ id: string; path: string; label: string; icon: string }>;
}

interface CountdownDraft {
    eventTitle?: string;
    subtitle?: string;
    targetDate?: string;
    direction?: string;
}

interface PomodoroDraft {
    _focusMinutes?: number;
    _shortBreakMinutes?: number;
    _longBreakMinutes?: number;
    _longBreakInterval?: number;
    _autoStartBreaks?: boolean;
    _autoStartFocus?: boolean;
    _soundEnabled?: boolean;
    _notificationsEnabled?: boolean;
    _taskNotePath?: string;
}

interface DailyQuoteDraft {
    sourceType?: string;
    sourceNotePath?: string;
    rotationMode?: string;
    customQuotes?: string[];
}

interface HabitTrackerDraft {
    storageMode?: string;
    dailyNoteFolder?: string;
    heatmapRange?: string;
    habits?: Array<{ id: string; name: string }>;
}

interface TaskKanbanDraft {
    sourceMode?: string;
    sourcePath?: string;
    inboxFile?: string;
    todoTitle?: string;
    doingTitle?: string;
    doneTitle?: string;
    hideCompleted?: boolean;
}

interface VaultStatsDraft {
    columns?: number;
    vaultFoundingDate?: string;
    excludeFolders?: string[];
    metrics?: Record<string, boolean>;
}

interface OnThisDayDraft {
    limit?: number;
    dateProperty?: string;
    useFilenameDate?: boolean;
    useCtimeFallback?: boolean;
}

interface NoteEmbedDraft {
    notePath?: string;
    sectionHeading?: string;
    hideFrontmatter?: boolean;
}

export class WidgetConfigModal extends Modal {
    private deps: WidgetConfigModalDeps;
    private draftTitle: string;
    private draftW: number;
    private draftMinHeight: number | undefined;
    private draftConfig: Record<string, unknown>;

    constructor(app: App, deps: WidgetConfigModalDeps) {
        super(app);
        this.deps = deps;
        this.draftTitle = deps.placement.title || "";
        this.draftW = deps.placement.w;
        this.draftMinHeight = deps.placement.minHeight;
        this.draftConfig = JSON.parse(JSON.stringify(deps.placement.config || {})) as Record<string, unknown>;
    }

    onOpen(): void {
        const { contentEl, containerEl } = this;
        containerEl.addClass("hometab-widget-config-modal-wrapper");
        contentEl.empty();
        contentEl.addClass("hometab-widget-config-modal");

        const entry = WIDGET_CATALOG[this.deps.placement.kind];
        const header = contentEl.createDiv({ cls: "hometab-config-header" });
        const iconEl = header.createDiv({ cls: "hometab-config-header-icon" });
        setIcon(iconEl, entry.icon);
        header.createEl("h2", { text: `Configure ${entry.name}`, cls: "hometab-prompt-title" });

        const scrollBody = contentEl.createDiv({ cls: "hometab-config-scroll-body" });

        // Common Card Layout Settings
        new Setting(scrollBody)
            .setName("Card title")
            .setDesc(`Custom header title (defaults to "${entry.name}")`)
            .addText((text) =>
                text
                    .setPlaceholder(entry.name)
                    .setValue(this.draftTitle)
                    .onChange((val) => {
                        this.draftTitle = val;
                    })
            );

        new Setting(scrollBody)
            .setName("Card width")
            .setDesc("Choose a preset or fine-tune across 12 grid columns (neighboring cards adapt automatically)")
            .addDropdown((d) =>
                d
                    .addOption("4", "1 column (1/3 width)")
                    .addOption("6", "Half row (1/2 width)")
                    .addOption("8", "2 columns (2/3 width)")
                    .addOption("12", "Full width")
                    .addOption("custom", `Custom (${this.draftW}/12)`)
                    .setValue([4, 6, 8, 12].includes(this.draftW) ? String(this.draftW) : "custom")
                    .onChange((v) => {
                        if (v !== "custom") {
                            this.draftW = Number(v);
                        }
                    })
            )
            .addSlider((s) =>
                s
                    .setLimits(entry.minW, GRID_COLUMNS, 1)
                    .setValue(this.draftW)
                    .onChange((v) => {
                        this.draftW = v;
                    })
            );

        new Setting(scrollBody)
            .setName("Minimum height (px)")
            .setDesc("0 = Auto height (recommended — aligns cleanly with cards in the same row)")
            .addText((t) => {
                t.inputEl.type = "number";
                t
                    .setPlaceholder("0 (Auto)")
                    .setValue(this.draftMinHeight ? String(this.draftMinHeight) : "0")
                    .onChange((v) => {
                        const n = Number(v);
                        this.draftMinHeight = n > 0 ? Math.max(120, Math.min(900, n)) : undefined;
                    });
            });

        scrollBody.createEl("hr", { cls: "hometab-settings-divider" });

        this.renderKindSpecificSettings(scrollBody);

        const footer = contentEl.createDiv({ cls: "hometab-prompt-btn-container hometab-config-footer" });
        if (this.deps.onDelete) {
            const deleteBtn = footer.createEl("button", { text: "Remove widget", cls: "hometab-prompt-btn-danger" });
            deleteBtn.addEventListener("click", () => {
                void (async () => {
                    await this.deps.onDelete?.();
                    this.close();
                })();
            });
        }
        const cancelBtn = footer.createEl("button", { text: "Cancel", cls: "hometab-prompt-btn-secondary" });
        cancelBtn.addEventListener("click", () => this.close());

        const saveBtn = footer.createEl("button", { text: "Save Changes", cls: "hometab-prompt-btn-primary" });
        saveBtn.addEventListener("click", () => {
            void (async () => {
                await this.commitAndSave();
                this.close();
            })();
        });
    }

    private async commitAndSave() {
        if (this.deps.placement.kind === "pomodoro") {
            const c = this.draftConfig as PomodoroDraft;
            await this.deps.pomodoroManager.updateConfig({
                focusMinutes: Number(c._focusMinutes) || 25,
                shortBreakMinutes: Number(c._shortBreakMinutes) || 5,
                longBreakMinutes: Number(c._longBreakMinutes) || 15,
                longBreakInterval: Number(c._longBreakInterval) || 4,
                autoStartBreaks: !!c._autoStartBreaks,
                autoStartFocus: !!c._autoStartFocus,
                soundEnabled: c._soundEnabled !== false,
                notificationsEnabled: c._notificationsEnabled !== false,
                taskNotePath: String(c._taskNotePath || "")
            });
            await this.deps.onSave({
                title: this.draftTitle.trim() || undefined,
                w: this.draftW,
                minHeight: this.draftMinHeight,
                config: {}
            });
            return;
        }

        await this.deps.onSave({
            title: this.draftTitle.trim() || undefined,
            w: this.draftW,
            minHeight: this.draftMinHeight,
            config: this.draftConfig
        });
    }

    private renderKindSpecificSettings(container: HTMLElement) {
        const kind = this.deps.placement.kind;
        const c = this.draftConfig;

        switch (kind) {
            case "recent-notes":
                this.renderRecentNotesConfig(container, c);
                break;
            case "quick-access":
                this.renderQuickAccessConfig(container, c);
                break;
            case "countdown":
                this.renderCountdownConfig(container, c);
                break;
            case "pomodoro":
                this.renderPomodoroConfig(container);
                break;
            case "daily-quote":
                this.renderDailyQuoteConfig(container, c);
                break;
            case "habit-tracker":
                this.renderHabitTrackerConfig(container, c);
                break;
            case "task-kanban":
                this.renderTaskKanbanConfig(container, c);
                break;
            case "vault-stats":
                this.renderVaultStatsConfig(container, c);
                break;
            case "on-this-day":
                this.renderOnThisDayConfig(container, c);
                break;
            case "note-embed":
                this.renderNoteEmbedConfig(container, c);
                break;
            case "pinned":
            case "daily-note":
            case "tags":
            case "backlinks":
                new Setting(container)
                    .setName("Item limit")
                    .setDesc("Maximum items to display")
                    .addSlider((s) =>
                        s
                            .setLimits(3, 30, 1)
                            .setValue(Number(c.limit) || 6)
                            .onChange((v) => {
                                c.limit = v;
                            })
                    );
                break;
            case "quick-actions": {
                const actions = this.deps.settingsManager.settings.launcherActions || [];
                container.createDiv({ text: "Launcher Buttons", cls: "hometab-config-section-label" });
                for (const act of actions) {
                    new Setting(container)
                        .setName(act.id)
                        .addToggle((t) =>
                            t.setValue(!act.hidden).onChange(async (val) => {
                                act.hidden = !val;
                                await this.deps.settingsManager.saveSettings();
                            })
                        );
                }
                break;
            }
            default:
                container.createDiv({
                    text: "Use the title and grid size sliders above to customize this card.",
                    cls: "hometab-empty-guidance"
                });
                break;
        }
    }

    private renderRecentNotesConfig(container: HTMLElement, c: RecentNotesDraft) {
        new Setting(container)
            .setName("Note count limit")
            .addSlider((s) =>
                s
                    .setLimits(2, 30, 1)
                    .setValue(Number(c.limit) || 6)
                    .onChange((v) => (c.limit = v))
            );

        new Setting(container)
            .setName("Sort order")
            .addDropdown((d) =>
                d
                    .addOption("mtime", "Recently modified")
                    .addOption("ctime", "Newly created")
                    .setValue(c.sortBy || "mtime")
                    .onChange((v) => (c.sortBy = v))
            );

        new Setting(container)
            .setName("Show folder paths")
            .addToggle((t) => t.setValue(c.showFolder !== false).onChange((v) => (c.showFolder = v)));

        new Setting(container)
            .setName("Include folders")
            .setDesc("Comma-separated folder prefixes (leave blank for all)")
            .addText((t) =>
                t
                    .setPlaceholder("Projects, Areas")
                    .setValue((c.includeFolders || []).join(", "))
                    .onChange((v) => {
                        c.includeFolders = splitCsv(v);
                    })
            );

        new Setting(container)
            .setName("Exclude folders")
            .setDesc("Comma-separated folder prefixes to hide")
            .addText((t) =>
                t
                    .setPlaceholder("Templates, Archive")
                    .setValue((c.excludeFolders || []).join(", "))
                    .onChange((v) => {
                        c.excludeFolders = splitCsv(v);
                    })
            );
    }

    private renderQuickAccessConfig(container: HTMLElement, c: QuickAccessDraft) {
        if (!Array.isArray(c.items)) c.items = [];

        new Setting(container)
            .setName("Columns per row")
            .addSlider((s) =>
                s
                    .setLimits(2, 6, 1)
                    .setValue(Number(c.columns) || 3)
                    .onChange((v) => (c.columns = v))
            );

        container.createDiv({ text: "Pinned Tiles", cls: "hometab-config-section-label" });
        const listEl = container.createDiv({ cls: "hometab-config-list" });

        const renderList = () => {
            listEl.empty();
            const items = c.items ?? [];

            items.forEach((item, idx) => {
                const row = listEl.createDiv({ cls: "hometab-config-list-row" });

                const iconBtn = row.createEl("button", { cls: "hometab-config-icon-btn", title: "Pick icon" });
                setIcon(iconBtn, item.icon || "file-text");
                iconBtn.addEventListener("click", () => {
                    new IconPickerModal(this.app, (chosen) => {
                        item.icon = chosen;
                        setIcon(iconBtn, chosen);
                    }).open();
                });

                const pathInput = row.createEl("input", {
                    type: "text",
                    placeholder: "Note, folder, or file path...",
                    value: item.path || "",
                    cls: "hometab-config-inline-input"
                });
                new VaultPathSuggest(this.app, pathInput, "all", (picked) => {
                    item.path = picked;
                    if (!item.label) {
                        item.label = picked.split("/").pop()?.replace(/\.md$/, "") || picked;
                        labelInput.value = item.label;
                    }
                });
                pathInput.addEventListener("input", () => {
                    item.path = pathInput.value.trim();
                });

                const labelInput = row.createEl("input", {
                    type: "text",
                    placeholder: "Display name",
                    value: item.label || "",
                    cls: "hometab-config-inline-input is-short"
                });
                labelInput.addEventListener("input", () => {
                    item.label = labelInput.value;
                });

                const upBtn = row.createEl("button", { cls: "hometab-widget-icon-btn", title: "Move up" });
                setIcon(upBtn, "chevron-up");
                upBtn.disabled = idx === 0;
                upBtn.addEventListener("click", () => {
                    if (idx === 0) return;
                    [items[idx - 1], items[idx]] = [items[idx], items[idx - 1]];
                    renderList();
                });

                const delBtn = row.createEl("button", { cls: "hometab-widget-icon-btn is-danger", title: "Remove" });
                setIcon(delBtn, "trash-2");
                delBtn.addEventListener("click", () => {
                    items.splice(idx, 1);
                    renderList();
                });
            });
        };

        renderList();

        const addBtn = container.createEl("button", {
            text: "+ Add Quick Access Tile",
            cls: "hometab-prompt-btn-secondary hometab-config-add-btn"
        });
        addBtn.addEventListener("click", () => {
            if (!Array.isArray(c.items)) c.items = [];
            c.items.push({ id: generateUid("qa"), path: "", label: "", icon: "file-text" });
            renderList();
        });
    }

    private renderCountdownConfig(container: HTMLElement, c: CountdownDraft) {
        new Setting(container)
            .setName("Title")
            .addText((t) => t.setValue(c.eventTitle || "").onChange((v) => (c.eventTitle = v)));

        new Setting(container)
            .setName("Subtitle / description")
            .addText((t) => t.setValue(c.subtitle || "").onChange((v) => (c.subtitle = v)));

        new Setting(container)
            .setName("Target date")
            .setDesc("YYYY-MM-DD")
            .addText((t) => {
                t.inputEl.type = "date";
                t.setValue(c.targetDate || "").onChange((v) => (c.targetDate = v));
            });

        new Setting(container)
            .setName("Counting direction")
            .addDropdown((d) =>
                d
                    .addOption("future", "Countdown to future date")
                    .addOption("past", "Elapsed days from past date")
                    .setValue(c.direction || "future")
                    .onChange((v) => (c.direction = v))
            );
    }

    private renderPomodoroConfig(container: HTMLElement) {
        const s = this.deps.pomodoroManager.getState();
        const c = this.draftConfig as PomodoroDraft;
        c._focusMinutes = s.focusMinutes;
        c._shortBreakMinutes = s.shortBreakMinutes;
        c._longBreakMinutes = s.longBreakMinutes;
        c._longBreakInterval = s.longBreakInterval;
        c._autoStartBreaks = s.autoStartBreaks;
        c._autoStartFocus = s.autoStartFocus;
        c._soundEnabled = s.soundEnabled;
        c._notificationsEnabled = s.notificationsEnabled;
        c._taskNotePath = s.taskNotePath;

        new Setting(container)
            .setName("Focus duration (minutes)")
            .addText((t) => {
                t.inputEl.type = "number";
                t.setValue(String(c._focusMinutes)).onChange((v) => (c._focusMinutes = Math.max(1, Number(v) || 25)));
            });

        new Setting(container)
            .setName("Short break duration (minutes)")
            .addText((t) => {
                t.inputEl.type = "number";
                t.setValue(String(c._shortBreakMinutes)).onChange((v) => (c._shortBreakMinutes = Math.max(1, Number(v) || 5)));
            });

        new Setting(container)
            .setName("Long break duration (minutes)")
            .addText((t) => {
                t.inputEl.type = "number";
                t.setValue(String(c._longBreakMinutes)).onChange((v) => (c._longBreakMinutes = Math.max(1, Number(v) || 15)));
            });

        new Setting(container)
            .setName("Long break frequency (cycles)")
            .addSlider((sl) =>
                sl
                    .setLimits(2, 8, 1)
                    .setValue(c._longBreakInterval ?? 4)
                    .onChange((v) => (c._longBreakInterval = v))
            );

        new Setting(container)
            .setName("Linked task note")
            .setDesc("Quick-access note linked directly inside the Pomodoro card")
            .addText((t) => {
                t.setPlaceholder("Select note...").setValue(c._taskNotePath || "");
                new VaultPathSuggest(this.app, t.inputEl, "markdown", (p) => (c._taskNotePath = p));
                t.onChange((v) => (c._taskNotePath = v.trim()));
            });

        new Setting(container)
            .setName("Auto-start breaks")
            .addToggle((t) => t.setValue(!!c._autoStartBreaks).onChange((v) => (c._autoStartBreaks = v)));

        new Setting(container)
            .setName("Auto-start next focus")
            .addToggle((t) => t.setValue(!!c._autoStartFocus).onChange((v) => (c._autoStartFocus = v)));

        new Setting(container)
            .setName("Sound alerts")
            .addToggle((t) => t.setValue(c._soundEnabled !== false).onChange((v) => (c._soundEnabled = v)));

        new Setting(container)
            .setName("System notifications")
            .addToggle((t) => t.setValue(c._notificationsEnabled !== false).onChange((v) => (c._notificationsEnabled = v)));
    }

    private renderDailyQuoteConfig(container: HTMLElement, c: DailyQuoteDraft) {
        new Setting(container)
            .setName("Quote source")
            .addDropdown((d) =>
                d
                    .addOption("custom", "Custom quote list")
                    .addOption("note", "Vault note (one per line)")
                    .setValue(c.sourceType || "custom")
                    .onChange((v) => (c.sourceType = v))
            );

        new Setting(container)
            .setName("Source note path")
            .setDesc("Note containing one quote per line (when source = Vault note)")
            .addText((t) => {
                t.setPlaceholder("Quotes.md").setValue(c.sourceNotePath || "");
                new VaultPathSuggest(this.app, t.inputEl, "markdown", (p) => (c.sourceNotePath = p));
                t.onChange((v) => (c.sourceNotePath = v.trim()));
            });

        new Setting(container)
            .setName("Rotation mode")
            .addDropdown((d) =>
                d
                    .addOption("daily", "Daily rotation (fixed per day)")
                    .addOption("random", "Random on refresh")
                    .setValue(c.rotationMode || "daily")
                    .onChange((v) => (c.rotationMode = v))
            );

        new Setting(container)
            .setName("Custom quotes (one per line)")
            .addTextArea((ta) => {
                ta.inputEl.rows = 6;
                ta.inputEl.addClass("hometab-fullwidth-textarea");
                ta.setValue((c.customQuotes || []).join("\n")).onChange((v) => {
                    c.customQuotes = v
                        .split("\n")
                        .map((l) => l.trim())
                        .filter(Boolean);
                });
            });
    }

    private renderHabitTrackerConfig(container: HTMLElement, c: HabitTrackerDraft) {
        if (!Array.isArray(c.habits)) c.habits = [];

        new Setting(container)
            .setName("Storage mode")
            .setDesc("Local plugin data or sync check-ins with Daily Note task blocks")
            .addDropdown((d) =>
                d
                    .addOption("local", "Local plugin data (data.json)")
                    .addOption("daily-note", "Sync with Daily Note (## Habits)")
                    .setValue(c.storageMode || "local")
                    .onChange((v) => (c.storageMode = v))
            );

        new Setting(container)
            .setName("Daily notes folder (optional)")
            .setDesc("Used when Daily Note mode creates/finds YYYY-MM-DD.md")
            .addText((t) => {
                t.setPlaceholder("Daily Notes").setValue(c.dailyNoteFolder || "");
                new VaultPathSuggest(this.app, t.inputEl, "folder", (p) => (c.dailyNoteFolder = p));
                t.onChange((v) => (c.dailyNoteFolder = v.trim()));
            });

        new Setting(container)
            .setName("Default heatmap range")
            .addDropdown((d) =>
                d
                    .addOption("week", "Week")
                    .addOption("month", "Month")
                    .addOption("year", "Year")
                    .setValue(c.heatmapRange || "month")
                    .onChange((v) => (c.heatmapRange = v))
            );

        container.createDiv({ text: "Habit Items", cls: "hometab-config-section-label" });
        const listEl = container.createDiv({ cls: "hometab-config-list" });

        const renderHabits = () => {
            listEl.empty();
            const habits = c.habits ?? [];
            habits.forEach((h, idx) => {
                const row = listEl.createDiv({ cls: "hometab-config-list-row" });
                const input = row.createEl("input", {
                    type: "text",
                    value: h.name,
                    placeholder: "Habit name...",
                    cls: "hometab-config-inline-input"
                });
                input.addEventListener("input", () => (h.name = input.value));

                const delBtn = row.createEl("button", { cls: "hometab-widget-icon-btn is-danger", title: "Remove" });
                setIcon(delBtn, "trash-2");
                delBtn.addEventListener("click", () => {
                    habits.splice(idx, 1);
                    renderHabits();
                });
            });
        };

        renderHabits();

        const addBtn = container.createEl("button", {
            text: "+ Add Habit",
            cls: "hometab-prompt-btn-secondary hometab-config-add-btn"
        });
        addBtn.addEventListener("click", () => {
            if (!Array.isArray(c.habits)) c.habits = [];
            c.habits.push({ id: generateUid("hab"), name: "New Habit" });
            renderHabits();
        });
    }

    private renderTaskKanbanConfig(container: HTMLElement, c: TaskKanbanDraft) {
        new Setting(container)
            .setName("Task scan scope")
            .addDropdown((d) =>
                d
                    .addOption("vault", "Entire vault")
                    .addOption("folder", "Specific folder")
                    .addOption("file", "Single note")
                    .setValue(c.sourceMode || "vault")
                    .onChange((v) => (c.sourceMode = v))
            );

        new Setting(container)
            .setName("Source folder or file path")
            .setDesc("Used when scope is Folder or Single note")
            .addText((t) => {
                t.setPlaceholder("Projects or Tasks.md").setValue(c.sourcePath || "");
                new VaultPathSuggest(this.app, t.inputEl, "all", (p) => (c.sourcePath = p));
                t.onChange((v) => (c.sourcePath = v.trim()));
            });

        new Setting(container)
            .setName("Default inbox file for new tasks")
            .addText((t) => {
                t.setPlaceholder("Tasks.md").setValue(c.inboxFile || "Tasks.md");
                new VaultPathSuggest(this.app, t.inputEl, "markdown", (p) => (c.inboxFile = p));
                t.onChange((v) => (c.inboxFile = v.trim() || "Tasks.md"));
            });

        new Setting(container)
            .setName("Column headers (Todo / Doing / Done)")
            .addText((t) => t.setValue(c.todoTitle || "Todo").onChange((v) => (c.todoTitle = v)))
            .addText((t) => t.setValue(c.doingTitle || "Doing").onChange((v) => (c.doingTitle = v)))
            .addText((t) => t.setValue(c.doneTitle || "Done").onChange((v) => (c.doneTitle = v)));

        new Setting(container)
            .setName("Hide completed (Done) column")
            .addToggle((t) => t.setValue(!!c.hideCompleted).onChange((v) => (c.hideCompleted = v)));
    }

    private renderVaultStatsConfig(container: HTMLElement, c: VaultStatsDraft) {
        if (!c.metrics) c.metrics = {};

        new Setting(container)
            .setName("Grid columns")
            .addSlider((s) =>
                s
                    .setLimits(2, 4, 1)
                    .setValue(Number(c.columns) || 4)
                    .onChange((v) => (c.columns = v))
            );

        new Setting(container)
            .setName("Vault founding date")
            .setDesc("Optional YYYY-MM-DD (defaults to oldest note date)")
            .addText((t) =>
                t
                    .setPlaceholder("YYYY-MM-DD")
                    .setValue(c.vaultFoundingDate || "")
                    .onChange((v) => (c.vaultFoundingDate = v.trim()))
            );

        new Setting(container)
            .setName("Exclude folders")
            .setDesc("Comma-separated folder prefixes")
            .addText((t) =>
                t
                    .setPlaceholder("Templates, Archive")
                    .setValue((c.excludeFolders || []).join(", "))
                    .onChange((v) => (c.excludeFolders = splitCsv(v)))
            );

        const metricDefs: Array<[string, string]> = [
            ["notes", "Total notes"],
            ["words", "Total word count"],
            ["tags", "Unique tags"],
            ["attachments", "Attachments"],
            ["folders", "Folders"],
            ["vaultAge", "Vault age"],
            ["createdToday", "Created today"],
            ["modifiedWeek", "Modified this week"]
        ];

        container.createDiv({ text: "Visible Metrics", cls: "hometab-config-section-label" });
        for (const [key, label] of metricDefs) {
            const metrics = c.metrics;
            new Setting(container)
                .setName(label)
                .addToggle((t) =>
                    t.setValue(metrics[key] !== false).onChange((v) => {
                        metrics[key] = v;
                    })
                );
        }
    }

    private renderOnThisDayConfig(container: HTMLElement, c: OnThisDayDraft) {
        new Setting(container)
            .setName("Item count limit")
            .addSlider((s) =>
                s
                    .setLimits(2, 20, 1)
                    .setValue(Number(c.limit) || 6)
                    .onChange((v) => (c.limit = v))
            );

        new Setting(container)
            .setName("Frontmatter date property")
            .setDesc("Property key to check first (e.g. date, created)")
            .addText((t) =>
                t.setValue(c.dateProperty || "date").onChange((v) => (c.dateProperty = v.trim() || "date"))
            );

        new Setting(container)
            .setName("Filename date fallback (YYYY-MM-DD)")
            .addToggle((t) =>
                t.setValue(c.useFilenameDate !== false).onChange((v) => (c.useFilenameDate = v))
            );

        new Setting(container)
            .setName("File creation time (ctime) fallback")
            .addToggle((t) =>
                t.setValue(c.useCtimeFallback !== false).onChange((v) => (c.useCtimeFallback = v))
            );
    }

    private renderNoteEmbedConfig(container: HTMLElement, c: NoteEmbedDraft) {
        new Setting(container)
            .setName("Note path")
            .addText((t) => {
                t.setPlaceholder("Select markdown note...").setValue(c.notePath || "");
                new VaultPathSuggest(this.app, t.inputEl, "markdown", (p) => (c.notePath = p));
                t.onChange((v) => (c.notePath = v.trim()));
            });

        new Setting(container)
            .setName("Section heading (optional)")
            .setDesc("Render only a specific heading section")
            .addText((t) => {
                t.setPlaceholder("All content").setValue(c.sectionHeading || "");
                new NoteHeadingSuggest(this.app, t.inputEl, () => c.notePath || "", (h) => (c.sectionHeading = h));
                t.onChange((v) => (c.sectionHeading = v.trim()));
            });

        new Setting(container)
            .setName("Hide YAML frontmatter")
            .addToggle((t) => t.setValue(c.hideFrontmatter !== false).onChange((v) => (c.hideFrontmatter = v)));
    }

    onClose(): void {
        this.contentEl.empty();
    }
}

function splitCsv(val: string): string[] {
    return val
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
}

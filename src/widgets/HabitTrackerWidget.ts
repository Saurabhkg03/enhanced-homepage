import { BaseWidget } from "./BaseWidget";
import { normalizePath, setIcon, TFile } from "obsidian";
import { SettingsManager } from "../managers/SettingsManager";
import { currentMoment, TypedMoment } from "../utils/typedMoment";

interface HabitItem {
    id: string;
    name: string;
}

interface HabitTrackerConfig {
    storageMode?: "local" | "daily-note";
    heatmapRange?: "week" | "month" | "year";
    dailyNoteFolder?: string;
    habits?: HabitItem[];
}

export class HabitTrackerWidget extends BaseWidget {
    private settingsManager: SettingsManager;
    private activeRange: "week" | "month" | "year" | null = null;
    private renderSeq = 0;

    constructor(settingsManager: SettingsManager) {
        super({
            id: "habit-tracker",
            kind: "habit-tracker",
            name: "Habit Tracker",
            description: "Daily check-in checklist, GitHub-style heatmap, and streak tracker",
            icon: "flame",
            defaultW: 6,
            defaultH: 7,
            minW: 4,
            minH: 5
        });
        this.settingsManager = settingsManager;
    }

    refresh(changedPaths?: ReadonlySet<string>): void {
        if (changedPaths) {
            const cfg = this.getPlacementConfig<HabitTrackerConfig>();
            if (cfg.storageMode !== "daily-note") {
                return;
            }
            const folder = (cfg.dailyNoteFolder || "").trim().replace(/^\/+|\/+$/g, "");
            let relevant = false;
            for (const path of changedPaths) {
                if (folder) {
                    if (path.startsWith(folder + "/") || path === folder) {
                        relevant = true;
                        break;
                    }
                } else if (/\d{4}-\d{2}-\d{2}\.md$/.test(path)) {
                    relevant = true;
                    break;
                }
            }
            if (!relevant) return;
        }
        super.refresh(changedPaths);
    }

    async render(): Promise<void> {
        const seq = ++this.renderSeq;
        const cfg = this.getPlacementConfig<HabitTrackerConfig>();
        const habits = (cfg.habits || []).filter((h) => h.name?.trim());
        const storageMode = cfg.storageMode === "daily-note" ? "daily-note" : "local";
        const range = this.activeRange || cfg.heatmapRange || "month";

        if (habits.length === 0) {
            const emptyEl = this.bodyEl.createDiv({ cls: "hometab-rich-empty-state" });
            setIcon(emptyEl.createDiv({ cls: "hometab-empty-icon-badge" }), "flame");
            emptyEl.createDiv({ cls: "hometab-empty-title", text: "No habits configured" });
            emptyEl.createDiv({ cls: "hometab-empty-guidance", text: "Add habits in widget settings to start tracking streaks." });
            return;
        }

        const daysNeeded = range === "year" ? 364 : range === "month" ? 35 : 7;
        const records = storageMode === "daily-note"
            ? await this.loadDailyNoteHabitRecords(habits, cfg.dailyNoteFolder || "", daysNeeded)
            : this.settingsManager.settings.habitData.records || {};

        if (seq !== this.renderSeq) return;

        const todayStr = currentMoment().format("YYYY-MM-DD");
        const todayMap = records[todayStr] || {};
        const doneToday = habits.filter((h) => !!todayMap[h.id]).length;
        const streak = this.computeStreak(records, habits);

        const root = this.bodyEl.createDiv({ cls: "hometab-habit-root" });

        // Summary & Range bar
        const topBar = root.createDiv({ cls: "hometab-habit-topbar" });
        const leftMetrics = topBar.createDiv({ cls: "hometab-habit-metrics" });

        const streakPill = leftMetrics.createDiv({ cls: "hometab-habit-streak-pill" });
        setIcon(streakPill.createSpan({ cls: "hometab-habit-streak-icon" }), "flame");
        streakPill.createSpan({ text: `${streak}d streak` });

        leftMetrics.createSpan({
            text: `${doneToday}/${habits.length} today`,
            cls: "hometab-habit-today-count"
        });

        const rangeGroup = topBar.createDiv({ cls: "hometab-habit-range-tabs" });
        const ranges: Array<{ id: "week" | "month" | "year"; label: string }> = [
            { id: "week", label: "W" },
            { id: "month", label: "M" },
            { id: "year", label: "Y" }
        ];
        for (const r of ranges) {
            const btn = rangeGroup.createEl("button", {
                text: r.label,
                cls: `hometab-habit-range-btn${range === r.id ? " is-active" : ""}`
            });
            btn.addEventListener("click", () => {
                this.activeRange = r.id;
                this.refresh();
            });
        }

        // Today's Check-in Checklist
        const listEl = root.createDiv({ cls: "hometab-habit-checklist" });
        for (const habit of habits) {
            const checked = !!todayMap[habit.id];
            const row = listEl.createDiv({ cls: `hometab-habit-item${checked ? " is-checked" : ""}` });

            const checkbox = row.createEl("input", { type: "checkbox", cls: "hometab-task-checkbox" });
            checkbox.checked = checked;

            row.createSpan({ text: habit.name, cls: "hometab-habit-name" });

            const toggle = async () => {
                const nextVal = !checked;
                if (storageMode === "daily-note") {
                    await this.toggleHabitInDailyNote(habit, nextVal, cfg.dailyNoteFolder || "");
                } else {
                    if (!this.settingsManager.settings.habitData.records[todayStr]) {
                        this.settingsManager.settings.habitData.records[todayStr] = {};
                    }
                    this.settingsManager.settings.habitData.records[todayStr][habit.id] = nextVal;
                    await this.settingsManager.saveSettings(true);
                }
                this.refresh();
            };

            checkbox.addEventListener("change", (e) => {
                e.stopPropagation();
                void toggle();
            });
            row.addEventListener("click", (e) => {
                if ((e.target as HTMLElement).tagName !== "INPUT") {
                    void toggle();
                }
            });
        }

        // GitHub-style Activity Heatmap
        this.renderHeatmap(root, records, habits, range, daysNeeded);
    }

    private renderHeatmap(
        parent: HTMLElement,
        records: Record<string, Record<string, boolean>>,
        habits: HabitItem[],
        range: "week" | "month" | "year",
        totalDays: number
    ) {
        const wrap = parent.createDiv({ cls: `hometab-habit-heatmap is-${range}` });
        const today = currentMoment().startOf("day");

        if (range === "year") {
            const weeks = Math.ceil(totalDays / 7);
            const grid = wrap.createDiv({ cls: "hometab-heatmap-year-grid" });
            grid.style.gridTemplateColumns = `repeat(${weeks}, minmax(6px, 1fr))`;

            const startDate = today.clone().subtract(weeks * 7 - 1, "days");
            for (let w = 0; w < weeks; w++) {
                const col = grid.createDiv({ cls: "hometab-heatmap-col" });
                for (let d = 0; d < 7; d++) {
                    const cur = startDate.clone().add(w * 7 + d, "days");
                    this.createHeatCell(col, cur, records, habits);
                }
            }
        } else {
            const cols = range === "week" ? 7 : 7;
            const grid = wrap.createDiv({ cls: "hometab-heatmap-grid" });
            grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;

            const startDate = today.clone().subtract(totalDays - 1, "days");
            for (let i = 0; i < totalDays; i++) {
                const cur = startDate.clone().add(i, "days");
                this.createHeatCell(grid, cur, records, habits, range === "week");
            }
        }
    }

    private createHeatCell(
        parent: HTMLElement,
        dateObj: TypedMoment,
        records: Record<string, Record<string, boolean>>,
        habits: HabitItem[],
        showDayLabel = false
    ) {
        const iso = dateObj.format("YYYY-MM-DD");
        const dayRec = records[iso] || {};
        const doneCount = habits.filter((h) => !!dayRec[h.id]).length;
        const ratio = habits.length > 0 ? doneCount / habits.length : 0;

        let level = 0;
        if (doneCount > 0) {
            if (ratio >= 1) level = 4;
            else if (ratio >= 0.66) level = 3;
            else if (ratio >= 0.33) level = 2;
            else level = 1;
        }

        const cell = parent.createDiv({
            cls: `hometab-heat-cell level-${level}`,
            attr: { title: `${iso}: ${doneCount}/${habits.length} completed` }
        });
        if (showDayLabel) {
            cell.createSpan({ text: dateObj.format("dd").slice(0, 1), cls: "hometab-heat-day-lbl" });
        }
    }

    private computeStreak(records: Record<string, Record<string, boolean>>, habits: HabitItem[]): number {
        const hasAnyDone = (iso: string) => {
            const rec = records[iso];
            return !!rec && habits.some((h) => !!rec[h.id]);
        };

        let streak = 0;
        const cursor = currentMoment().startOf("day");
        // Allow streak to remain alive if today isn't checked yet but yesterday was
        if (!hasAnyDone(cursor.format("YYYY-MM-DD"))) {
            cursor.subtract(1, "day");
        }

        for (let i = 0; i < 400; i++) {
            if (hasAnyDone(cursor.format("YYYY-MM-DD"))) {
                streak++;
                cursor.subtract(1, "day");
            } else {
                break;
            }
        }
        return streak;
    }

    private resolveDailyNotePath(isoDate: string, folder: string): string {
        const cleanFolder = folder.trim().replace(/^\/+|\/+$/g, "");
        return cleanFolder ? normalizePath(`${cleanFolder}/${isoDate}.md`) : `${isoDate}.md`;
    }

    private findDailyNoteFile(isoDate: string, folder: string): TFile | null {
        const exact = this.app.vault.getAbstractFileByPath(this.resolveDailyNotePath(isoDate, folder));
        if (exact instanceof TFile) return exact;
        const cleanFolder = folder.trim().replace(/^\/+|\/+$/g, "");
        const files = this.app.vault.getMarkdownFiles();
        return files.find((f) => {
            if (f.basename !== isoDate) return false;
            if (!cleanFolder) return true;
            return f.path.startsWith(cleanFolder + "/");
        }) || null;
    }

    private async loadDailyNoteHabitRecords(
        habits: HabitItem[],
        folder: string,
        daysNeeded: number
    ): Promise<Record<string, Record<string, boolean>>> {
        const records: Record<string, Record<string, boolean>> = {};
        const today = currentMoment().startOf("day");
        const start = today.clone().subtract(daysNeeded - 1, "days");
        const nameToId = new Map(habits.map((h) => [h.name.trim().toLowerCase(), h.id]));

        // Map existing files by YYYY-MM-DD basename once in O(N)
        const dateFiles = new Map<string, TFile>();
        const cleanFolder = folder.trim().replace(/^\/+|\/+$/g, "");
        for (const f of this.app.vault.getMarkdownFiles()) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(f.basename)) continue;
            if (cleanFolder && !f.path.startsWith(cleanFolder + "/")) continue;
            dateFiles.set(f.basename, f);
        }

        for (let i = 0; i < daysNeeded; i++) {
            const iso = start.clone().add(i, "days").format("YYYY-MM-DD");
            const file = dateFiles.get(iso);
            if (!file) continue;

            const content = await this.app.vault.cachedRead(file);
            const lines = content.split("\n");
            const dayMap: Record<string, boolean> = {};
            for (const line of lines) {
                const m = line.match(/^[\s]*[-*]\s\[([xX])\]\s+(.+)$/);
                if (m) {
                    const id = nameToId.get(m[2].trim().toLowerCase());
                    if (id) dayMap[id] = true;
                }
            }
            records[iso] = dayMap;
        }
        return records;
    }

    private async toggleHabitInDailyNote(habit: HabitItem, completed: boolean, folder: string) {
        const todayIso = currentMoment().format("YYYY-MM-DD");
        let file = this.findDailyNoteFile(todayIso, folder);
        const targetCheck = completed ? "x" : " ";

        if (!file) {
            const path = this.resolveDailyNotePath(todayIso, folder);
            const parentDir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
            if (parentDir && !(await this.app.vault.adapter.exists(parentDir))) {
                await this.app.vault.createFolder(parentDir);
            }
            file = await this.app.vault.create(path, `# ${todayIso}\n\n## Habits\n- [${targetCheck}] ${habit.name}\n`);
            return;
        }

        const content = await this.app.vault.read(file);
        const lines = content.split("\n");
        const escapedName = habit.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const lineRegex = new RegExp(`^([\\s]*[-*]\\s\\[)([ xX/])(\\]\\s+${escapedName}\\s*)$`, "i");

        let replaced = false;
        for (let i = 0; i < lines.length; i++) {
            if (lineRegex.test(lines[i])) {
                lines[i] = lines[i].replace(lineRegex, `$1${targetCheck}$3`);
                replaced = true;
                break;
            }
        }

        if (!replaced) {
            const habitsHeaderIdx = lines.findIndex((l) => /^##\s+Habits\b/i.test(l.trim()));
            const newLine = `- [${targetCheck}] ${habit.name}`;
            if (habitsHeaderIdx !== -1) {
                lines.splice(habitsHeaderIdx + 1, 0, newLine);
            } else {
                lines.push("", "## Habits", newLine);
            }
        }

        await this.app.vault.modify(file, lines.join("\n"));
    }
}

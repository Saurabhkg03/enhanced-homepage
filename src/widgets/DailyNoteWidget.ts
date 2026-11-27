import { BaseWidget } from "./BaseWidget";
import { TFile, setIcon } from "obsidian";
import { selectTopK, yieldToMain } from "../utils/performance";
import { AppWithInternals } from "../types/obsidian-internal";
import { currentMoment } from "../utils/typedMoment";

interface Task {
    text: string;
    file: TFile;
    line: number;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const TASK_LINE_REGEX = /^[\s]*[-*]\s\[ \]\s(.*)/;

export class DailyNoteWidget extends BaseWidget {
    private renderVersion = 0;
    private unloaded = false;
    private hideTimers = new Set<number>();
    private listEl: HTMLElement | null = null;
    private lastSignature = "";

    constructor() {
        super({
            id: "daily-note",
            kind: "daily-note",
            name: "Pending Tasks",
            description: "Shows pending tasks across your recent notes",
            icon: "check-square",
            defaultW: 4,
            defaultH: 6,
            minW: 3,
            minH: 4
        });
    }

    onunload(): void {
        this.unloaded = true;
        this.renderVersion++;
        for (const timer of this.hideTimers) {
            window.clearTimeout(timer);
        }
        this.hideTimers.clear();
        super.onunload();
    }

    protected hasViewAllAction(): boolean {
        return true;
    }

    protected onViewAllClick(): void {
        void this.openOrCreateTaskNote();
    }

    private async openOrCreateTaskNote(): Promise<void> {
        const dateStr = currentMoment().format("YYYY-MM-DD");
        const files = this.app.vault.getMarkdownFiles();
        let targetFile = files.find((f) => f.basename === dateStr || f.basename.includes(dateStr));

        if (!targetFile) {
            const dailyNotesPlugin = (this.app as AppWithInternals).internalPlugins?.getPluginById?.<{
                openOrCreateDailyNote?: () => Promise<void>;
            }>("daily-notes");
            if (dailyNotesPlugin?.enabled && dailyNotesPlugin.instance) {
                try {
                    await dailyNotesPlugin.instance.openOrCreateDailyNote?.();
                    targetFile = this.app.workspace.getActiveFile() || undefined;
                } catch {
                    // Ignore
                }
            }
        }

        if (!targetFile) {
            try {
                targetFile = await this.app.vault.create(`${dateStr}.md`, `# Tasks (${dateStr})\n\n- [ ] `);
            } catch {
                const file = this.app.vault.getAbstractFileByPath(`${dateStr}.md`);
                if (file instanceof TFile) targetFile = file;
            }
        }

        if (targetFile) {
            let content = await this.app.vault.read(targetFile);
            if (!content.includes("- [ ]")) {
                const appendText = content.trim().length > 0 ? `\n\n## Tasks\n- [ ] ` : `# Tasks (${dateStr})\n\n- [ ] `;
                content += appendText;
                await this.app.vault.modify(targetFile, content);
            }
            await this.app.workspace.getLeaf(false).openFile(targetFile);
        }
    }

    refresh(): void {
        if (!this.listEl) {
            this.bodyEl?.empty();
            void this.render();
            return;
        }
        void this.renderIntoList(true);
    }

    async render() {
        this.unloaded = false;
        this.lastSignature = "";

        const subHeader = this.bodyEl.createDiv({ cls: "hometab-daily-note-subheader" });
        subHeader.title = "Open today's task note";

        const dateStr = currentMoment().format("YYYY-MM-DD");
        subHeader.createSpan({ text: dateStr, cls: "hometab-daily-note-date" });
        const iconEl = subHeader.createSpan({ cls: "hometab-daily-note-icon" });
        setIcon(iconEl, "calendar");
        subHeader.addEventListener("click", () => void this.openOrCreateTaskNote());

        this.listEl = this.bodyEl.createDiv({ cls: "hometab-tasks-list" });
        this.listEl.createDiv({ cls: "hometab-loading", text: "Loading tasks..." });

        const addTaskBtn = this.bodyEl.createDiv({ cls: "hometab-add-task-btn" });
        const addIconEl = addTaskBtn.createSpan({ cls: "hometab-add-task-icon" });
        setIcon(addIconEl, "plus");
        addTaskBtn.createSpan({ text: "Add a task" });
        addTaskBtn.addEventListener("click", () => void this.openOrCreateTaskNote());

        await this.renderIntoList(false);
    }

    private async renderIntoList(isRefresh: boolean): Promise<void> {
        if (!this.listEl) return;
        const currentVersion = ++this.renderVersion;
        const cfg = this.getPlacementConfig<{ limit?: number }>();
        const limit = Math.max(1, Math.min(30, Number(cfg.limit) || 6));

        const tasks = await this.fetchTasks(currentVersion, limit);
        if (this.unloaded || currentVersion !== this.renderVersion || !this.listEl) return;

        const sig = `${limit}:${tasks.map((t) => `${t.file.path}:${t.line}:${t.text}`).join("|")}`;
        if (isRefresh && sig === this.lastSignature) return;
        this.lastSignature = sig;

        this.listEl.empty();

        if (tasks.length === 0) {
            const emptyEl = this.listEl.createDiv({ cls: "hometab-rich-empty-state" });
            const iconBadge = emptyEl.createDiv({ cls: "hometab-empty-icon-badge" });
            setIcon(iconBadge, "check-circle-2");
            emptyEl.createDiv({ cls: "hometab-empty-title", text: "All caught up!" });
            emptyEl.createDiv({ cls: "hometab-empty-guidance", text: "No pending `- [ ]` tasks found in your recent notes." });
            return;
        }

        const frag = createFragment();
        for (const task of tasks) {
            const itemEl = createDiv({ cls: "hometab-task-item" });
            const checkboxEl = itemEl.createEl("input", { type: "checkbox", cls: "hometab-task-checkbox" });
            checkboxEl.addEventListener("change", (e) => {
                const target = e.target as HTMLInputElement;
                target.disabled = true;
                void (async () => {
                    await this.toggleTaskInFile(task.file, task.text, task.line);
                    if (this.unloaded) return;
                    itemEl.addClass("is-completed");
                    const timer = window.setTimeout(() => {
                        this.hideTimers.delete(timer);
                        itemEl.addClass("hometab-hidden");
                    }, 500);
                    this.hideTimers.add(timer);
                })();
            });

            const infoEl = itemEl.createDiv({ cls: "hometab-task-info" });
            infoEl.createDiv({ cls: "hometab-task-text", text: task.text });
            itemEl.addEventListener("click", (e) => {
                if ((e.target as HTMLElement).tagName !== "INPUT") {
                    void this.app.workspace.getLeaf(false).openFile(task.file);
                }
            });
            frag.appendChild(itemEl);
        }

        this.listEl.appendChild(frag);
    }

    private async fetchTasks(version: number, limit: number): Promise<Task[]> {
        await yieldToMain();
        const tasks: Task[] = [];
        const files = this.app.vault.getMarkdownFiles();
        const cutoff = Date.now() - SEVEN_DAYS_MS;

        const candidates: TFile[] = [];
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            if (file.stat.mtime <= cutoff) continue;
            const cache = this.app.metadataCache.getFileCache(file);
            if (cache) {
                const listItems = cache.listItems;
                if (!listItems || !listItems.some((li) => li.task === " ")) continue;
            }
            candidates.push(file);
        }

        const filesToScan = selectTopK(candidates, 25, (a, b) => b.stat.mtime - a.stat.mtime);

        for (let i = 0; i < filesToScan.length; i++) {
            if (tasks.length >= limit || this.unloaded || version !== this.renderVersion) break;
            if (i > 0 && i % 5 === 0) {
                await yieldToMain();
                if (this.unloaded || version !== this.renderVersion) return tasks;
            }

            const file = filesToScan[i];
            const cache = this.app.metadataCache.getFileCache(file);
            const content = await this.app.vault.cachedRead(file);
            if (this.unloaded || version !== this.renderVersion) return tasks;

            if (cache?.listItems) {
                for (const li of cache.listItems) {
                    if (li.task !== " ") continue;
                    const lineStart = li.position.start.offset;
                    let lineEnd = content.indexOf("\n", lineStart);
                    if (lineEnd === -1) lineEnd = content.length;
                    const rawLine = content.slice(lineStart, lineEnd).replace(/\r$/, "");
                    const taskMatch = rawLine.match(TASK_LINE_REGEX);
                    if (taskMatch) {
                        tasks.push({ text: taskMatch[1], file, line: li.position.start.line });
                        if (tasks.length >= limit) break;
                    }
                }
            } else {
                const lines = content.split("\n");
                for (let j = 0; j < lines.length; j++) {
                    const taskMatch = lines[j].replace(/\r$/, "").match(TASK_LINE_REGEX);
                    if (taskMatch) {
                        tasks.push({ text: taskMatch[1], file, line: j });
                        if (tasks.length >= limit) break;
                    }
                }
            }
        }

        return tasks;
    }

    private async toggleTaskInFile(file: TFile, taskText: string, preferredLineIndex?: number) {
        const content = await this.app.vault.read(file);
        const lines = content.split("\n");
        let modified = false;

        if (preferredLineIndex !== undefined && preferredLineIndex < lines.length) {
            const line = lines[preferredLineIndex];
            if (line.includes("[ ]") && line.includes(taskText)) {
                lines[preferredLineIndex] = line.replace(/\[ \]/, "[x]");
                modified = true;
            }
        }

        if (!modified) {
            for (let i = 0; i < lines.length; i++) {
                if (lines[i].includes("[ ]") && lines[i].includes(taskText)) {
                    lines[i] = lines[i].replace(/\[ \]/, "[x]");
                    modified = true;
                    break;
                }
            }
        }

        if (modified) {
            await this.app.vault.modify(file, lines.join("\n"));
        }
    }
}

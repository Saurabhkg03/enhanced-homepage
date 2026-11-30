import { BaseWidget } from "./BaseWidget";
import { normalizePath, Notice, setIcon, TFile } from "obsidian";
import { yieldToMain } from "../utils/performance";
import { renderTaskText } from "../utils/taskText";

type KanbanStatus = "todo" | "doing" | "done";

interface KanbanTask {
    text: string;
    status: KanbanStatus;
    file: TFile;
    line: number;
}

interface TaskKanbanConfig {
    sourceMode?: "vault" | "folder" | "file";
    sourcePath?: string;
    inboxFile?: string;
    todoTitle?: string;
    doingTitle?: string;
    doneTitle?: string;
    hideCompleted?: boolean;
    maxTasksPerCol?: number;
}

interface ColumnDomRefs {
    status: KanbanStatus;
    title: string;
    marker: string;
    colEl: HTMLElement;
    countEl: HTMLElement;
    cardsEl: HTMLElement;
}

interface KanbanCachePayload {
    version: number;
    cfgKey: string;
    tasks: Array<{ text: string; status: KanbanStatus; path: string; line: number }>;
}

const KANBAN_CACHE_PREFIX = "enhanced-homepage:kanban-cache:";
const KANBAN_TASK_REGEX = /^[\s]*[-*]\s\[([ /xX])\]\s+(.+)$/;

const STATUS_MARKER: Record<KanbanStatus, string> = {
    todo: " ",
    doing: "/",
    done: "x"
};

const STATUS_ICON: Record<KanbanStatus, string> = {
    todo: "circle",
    doing: "loader",
    done: "check-circle-2"
};

export class TaskKanbanWidget extends BaseWidget {
    private renderSeq = 0;
    private unloaded = false;
    private lastSignature = "";
    private suppressRefreshUntil = 0;
    private loadingTimer: number | null = null;

    private boardEl: HTMLElement | null = null;
    private addInputEl: HTMLInputElement | null = null;
    private colRefs = new Map<KanbanStatus, ColumnDomRefs>();
    private tasks: KanbanTask[] = [];
    private draggedTask: KanbanTask | null = null;
    private draggedCardEl: HTMLElement | null = null;

    constructor() {
        super({
            id: "task-kanban",
            kind: "task-kanban",
            name: "Task Kanban",
            description: "Todo [ ], Doing [/], and Done [x] columns with drag-and-drop & inline creation",
            icon: "kanban",
            defaultW: 8,
            defaultH: 8,
            minW: 6,
            minH: 5
        });
    }

    onunload(): void {
        this.unloaded = true;
        this.renderSeq++;
        if (this.loadingTimer !== null) {
            window.clearTimeout(this.loadingTimer);
            this.loadingTimer = null;
        }
        this.boardEl = null;
        this.addInputEl = null;
        this.colRefs.clear();
        this.draggedTask = null;
        this.draggedCardEl = null;
        super.onunload();
    }

    refresh(changedPaths?: ReadonlySet<string>): void {
        if (Date.now() < this.suppressRefreshUntil) {
            return;
        }
        if (changedPaths && this.boardEl) {
            const cfg = this.getPlacementConfig<TaskKanbanConfig>();
            if (!this.isRelevantChange(cfg, changedPaths)) {
                return;
            }
        }
        if (!this.boardEl) {
            this.bodyEl?.empty();
            void this.render();
            return;
        }
        void this.renderIntoBoard(true);
    }

    private isRelevantChange(cfg: TaskKanbanConfig, changedPaths: ReadonlySet<string>): boolean {
        const mode = cfg.sourceMode || "vault";
        const sourcePath = (cfg.sourcePath || "").trim().replace(/^\/+|\/+$/g, "");

        if (mode === "file" && sourcePath) {
            return changedPaths.has(sourcePath);
        }

        const existingTaskPaths = new Set(this.tasks.map((t) => t.file.path));
        for (const path of changedPaths) {
            if (mode === "folder" && sourcePath) {
                if (!path.startsWith(sourcePath + "/")) continue;
            }
            if (existingTaskPaths.has(path)) return true;
            const file = this.app.vault.getAbstractFileByPath(path);
            if (!(file instanceof TFile)) return true;
            const cache = this.app.metadataCache.getFileCache(file);
            if (!cache || cache.listItems?.some((li) => li.task !== undefined)) {
                return true;
            }
        }
        return false;
    }

    async render(): Promise<void> {
        this.unloaded = false;
        this.lastSignature = "";
        this.colRefs.clear();

        const cfg = this.getPlacementConfig<TaskKanbanConfig>();

        // Inline task creator bar
        const createBar = this.bodyEl.createDiv({ cls: "hometab-kanban-create-bar" });
        const inputEl = createBar.createEl("input", {
            type: "text",
            placeholder: `+ Add task to ${cfg.inboxFile || "Tasks.md"}...`,
            cls: "hometab-kanban-add-input"
        });
        this.addInputEl = inputEl;
        const addBtn = createBar.createEl("button", { text: "Add", cls: "hometab-kanban-add-btn" });

        const handleCreate = async () => {
            const txt = inputEl.value.trim();
            if (!txt) return;
            inputEl.value = "";
            this.suppressRefreshUntil = Date.now() + 1500;
            const created = await this.createTaskInInbox(txt, cfg.inboxFile || "Tasks.md");
            if (!this.unloaded && created) {
                this.tasks.unshift(created);
                this.insertNewTodoCard(created);
                this.lastSignature = this.computeSignature(cfg, this.tasks);
            }
        };
        addBtn.addEventListener("click", () => void handleCreate());
        inputEl.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
                e.preventDefault();
                void handleCreate();
            }
        });

        this.boardEl = this.bodyEl.createDiv({ cls: "hometab-kanban-board" });

        // Render cached snapshot synchronously on frame 1 for instant startup, then reconcile
        const cachedTasks = this.loadCachedTasks(cfg);
        if (cachedTasks) {
            this.tasks = cachedTasks;
            this.lastSignature = this.computeSignature(cfg, cachedTasks);
            this.renderBoardColumns(cfg, cachedTasks);
            window.setTimeout(() => {
                if (!this.unloaded && this.boardEl) {
                    void this.renderIntoBoard(true);
                }
            }, 60);
            return;
        }

        await this.renderIntoBoard(false);
    }

    private getCfgKey(cfg: TaskKanbanConfig): string {
        return [
            cfg.sourceMode || "vault",
            cfg.sourcePath || "",
            cfg.hideCompleted ? "1" : "0",
            String(cfg.maxTasksPerCol || 25)
        ].join(":");
    }

    private getCacheKey(): string {
        const id = this.context?.placement?.id || this.config.id;
        return `${KANBAN_CACHE_PREFIX}${id}`;
    }

    private loadCachedTasks(cfg: TaskKanbanConfig): KanbanTask[] | null {
        try {
            const raw = this.app.loadLocalStorage(this.getCacheKey()) as KanbanCachePayload | null;
            if (!raw || raw.version !== 1 || raw.cfgKey !== this.getCfgKey(cfg) || !Array.isArray(raw.tasks)) {
                return null;
            }
            const resolved: KanbanTask[] = [];
            for (const item of raw.tasks) {
                const file = this.app.vault.getAbstractFileByPath(item.path);
                if (file instanceof TFile) {
                    resolved.push({
                        text: item.text,
                        status: item.status,
                        file,
                        line: item.line
                    });
                }
            }
            return resolved;
        } catch {
            return null;
        }
    }

    private saveCachedTasks(cfg: TaskKanbanConfig, tasks: KanbanTask[]): void {
        try {
            const payload: KanbanCachePayload = {
                version: 1,
                cfgKey: this.getCfgKey(cfg),
                tasks: tasks.slice(0, 120).map((t) => ({
                    text: t.text,
                    status: t.status,
                    path: t.file.path,
                    line: t.line
                }))
            };
            this.app.saveLocalStorage(this.getCacheKey(), payload);
        } catch {
            // Ignore storage quota errors
        }
    }

    private computeSignature(cfg: TaskKanbanConfig, tasks: KanbanTask[]): string {
        const cfgPart = [
            cfg.sourceMode || "vault",
            cfg.sourcePath || "",
            cfg.todoTitle || "",
            cfg.doingTitle || "",
            cfg.doneTitle || "",
            cfg.hideCompleted ? "1" : "0",
            String(cfg.maxTasksPerCol || 25)
        ].join(":");
        const tasksPart = tasks.map((t) => `${t.file.path}:${t.line}:${t.status}:${t.text}`).join("|");
        return `${cfgPart}::${tasksPart}`;
    }

    private async renderIntoBoard(isRefresh: boolean): Promise<void> {
        if (!this.boardEl) return;
        const seq = ++this.renderSeq;
        const cfg = this.getPlacementConfig<TaskKanbanConfig>();

        if (this.addInputEl) {
            this.addInputEl.placeholder = `+ Add task to ${cfg.inboxFile || "Tasks.md"}...`;
        }

        if (this.loadingTimer !== null) {
            window.clearTimeout(this.loadingTimer);
            this.loadingTimer = null;
        }
        if (!isRefresh) {
            this.loadingTimer = window.setTimeout(() => {
                this.loadingTimer = null;
                if (!this.unloaded && seq === this.renderSeq && this.boardEl) {
                    this.boardEl.empty();
                    this.boardEl.createDiv({ cls: "hometab-loading", text: "Scanning tasks..." });
                }
            }, 120);
        }

        const tasks = await this.scanTasks(cfg, seq);
        if (this.loadingTimer !== null) {
            window.clearTimeout(this.loadingTimer);
            this.loadingTimer = null;
        }
        if (this.unloaded || seq !== this.renderSeq || !this.boardEl) return;

        const signature = this.computeSignature(cfg, tasks);
        if (isRefresh && signature === this.lastSignature) {
            return;
        }
        this.lastSignature = signature;
        this.tasks = tasks;
        this.saveCachedTasks(cfg, tasks);

        this.renderBoardColumns(cfg, tasks);
    }

    private renderBoardColumns(cfg: TaskKanbanConfig, tasks: KanbanTask[]): void {
        if (!this.boardEl) return;
        this.boardEl.empty();
        this.colRefs.clear();

        const columns: Array<{ status: KanbanStatus; title: string; marker: string }> = [
            { status: "todo", title: cfg.todoTitle?.trim() || "Todo", marker: " " },
            { status: "doing", title: cfg.doingTitle?.trim() || "Doing", marker: "/" }
        ];
        if (!cfg.hideCompleted) {
            columns.push({ status: "done", title: cfg.doneTitle?.trim() || "Done", marker: "x" });
        }

        this.boardEl.style.gridTemplateColumns = `repeat(${columns.length}, minmax(0, 1fr))`;

        for (const col of columns) {
            const colTasks = tasks.filter((t) => t.status === col.status);
            const colEl = this.boardEl.createDiv({ cls: `hometab-kanban-col is-${col.status}` });

            const colHead = colEl.createDiv({ cls: "hometab-kanban-col-header" });
            colHead.createSpan({ text: col.title, cls: "hometab-kanban-col-title" });
            const countEl = colHead.createSpan({ text: String(colTasks.length), cls: "hometab-kanban-col-count" });

            const cardsEl = colEl.createDiv({ cls: "hometab-kanban-cards" });

            const ref: ColumnDomRefs = {
                status: col.status,
                title: col.title,
                marker: col.marker,
                colEl,
                countEl,
                cardsEl
            };
            this.colRefs.set(col.status, ref);

            colEl.addEventListener("dragover", (e) => {
                e.preventDefault();
                colEl.addClass("is-drag-over");
            });
            colEl.addEventListener("dragleave", () => colEl.removeClass("is-drag-over"));
            colEl.addEventListener("drop", (e) => {
                e.preventDefault();
                colEl.removeClass("is-drag-over");
                if (this.draggedTask && this.draggedCardEl && this.draggedTask.status !== col.status) {
                    const targetTask = this.draggedTask;
                    const cardEl = this.draggedCardEl;
                    this.draggedTask = null;
                    this.draggedCardEl = null;
                    void this.transitionTaskOptimistically(cardEl, targetTask, col.status, cfg);
                }
            });

            if (colTasks.length === 0) {
                cardsEl.createDiv({ text: "Drop tasks here", cls: "hometab-kanban-empty" });
                continue;
            }

            const frag = createFragment();
            for (const task of colTasks) {
                frag.appendChild(this.createCardElement(task, cfg));
            }
            cardsEl.appendChild(frag);
        }
    }

    private createCardElement(task: KanbanTask, cfg: TaskKanbanConfig): HTMLElement {
        const card = createDiv({ cls: "hometab-kanban-card" });
        card.setAttribute("draggable", "true");

        card.addEventListener("dragstart", (e) => {
            this.draggedTask = task;
            this.draggedCardEl = card;
            card.addClass("is-dragging");
            e.dataTransfer?.setData("text/plain", task.text);
        });
        card.addEventListener("dragend", () => {
            card.removeClass("is-dragging");
            this.draggedTask = null;
            this.draggedCardEl = null;
            for (const ref of this.colRefs.values()) {
                ref.colEl.removeClass("is-drag-over");
            }
        });

        const cycleBtn = card.createEl("button", {
            cls: `hometab-kanban-status-btn is-${task.status}`,
            attr: { title: "Cycle status" }
        });
        setIcon(cycleBtn, STATUS_ICON[task.status]);
        cycleBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            const nextStatus: KanbanStatus =
                task.status === "todo" ? "doing" : task.status === "doing" ? "done" : "todo";
            void this.transitionTaskOptimistically(card, task, nextStatus, cfg);
        });

        const textWrap = card.createDiv({ cls: "hometab-kanban-card-content" });
        const cardTextEl = textWrap.createDiv({ cls: "hometab-kanban-card-text" });
        renderTaskText(cardTextEl, task.text, this.app, task.file.path);
        textWrap.createDiv({ text: task.file.basename, cls: "hometab-kanban-card-source" });

        card.addEventListener("click", () => {
            void this.app.workspace.getLeaf(false).openFile(task.file);
        });

        return card;
    }

    private async transitionTaskOptimistically(
        cardEl: HTMLElement,
        task: KanbanTask,
        nextStatus: KanbanStatus,
        cfg: TaskKanbanConfig
    ) {
        const prevStatus = task.status;
        if (prevStatus === nextStatus) return;

        // 1. Optimistic DOM update in-place (zero flash, zero board wipe)
        task.status = nextStatus;

        const statusBtn = cardEl.querySelector<HTMLElement>(".hometab-kanban-status-btn");
        if (statusBtn) {
            statusBtn.removeClass(`is-${prevStatus}`);
            statusBtn.addClass(`is-${nextStatus}`);
            statusBtn.empty();
            setIcon(statusBtn, STATUS_ICON[nextStatus]);
        }

        const prevRef = this.colRefs.get(prevStatus);
        const nextRef = this.colRefs.get(nextStatus);

        if (nextStatus === "done" && cfg.hideCompleted) {
            cardEl.remove();
            this.tasks = this.tasks.filter((t) => t !== task);
        } else if (nextRef) {
            const emptyPlaceholder = nextRef.cardsEl.querySelector(".hometab-kanban-empty");
            emptyPlaceholder?.remove();
            nextRef.cardsEl.prepend(cardEl);
        }

        if (prevRef) {
            this.syncColumnBadgeAndEmpty(prevRef);
        }
        if (nextRef) {
            this.syncColumnBadgeAndEmpty(nextRef);
        }

        // 2. Suppress self-triggered vault modify refresh and persist to file
        this.lastSignature = this.computeSignature(cfg, this.tasks);
        this.suppressRefreshUntil = Date.now() + 1500;
        await this.updateTaskMarker(task, STATUS_MARKER[nextStatus]);
    }

    private insertNewTodoCard(task: KanbanTask) {
        const todoRef = this.colRefs.get("todo");
        if (!todoRef) return;
        const cfg = this.getPlacementConfig<TaskKanbanConfig>();
        todoRef.cardsEl.querySelector(".hometab-kanban-empty")?.remove();
        todoRef.cardsEl.prepend(this.createCardElement(task, cfg));
        this.syncColumnBadgeAndEmpty(todoRef);
    }

    private syncColumnBadgeAndEmpty(ref: ColumnDomRefs) {
        const count = ref.cardsEl.querySelectorAll(".hometab-kanban-card").length;
        ref.countEl.setText(String(count));
        const existingEmpty = ref.cardsEl.querySelector(".hometab-kanban-empty");
        if (count === 0 && !existingEmpty) {
            ref.cardsEl.createDiv({ text: "Drop tasks here", cls: "hometab-kanban-empty" });
        } else if (count > 0 && existingEmpty) {
            existingEmpty.remove();
        }
    }

    private async scanTasks(cfg: TaskKanbanConfig, seq: number): Promise<KanbanTask[]> {
        const mode = cfg.sourceMode || "vault";
        const sourcePath = (cfg.sourcePath || "").trim().replace(/^\/+|\/+$/g, "");
        const maxPerCol = Math.max(5, Math.min(60, Number(cfg.maxTasksPerCol) || 25));

        let files = this.app.vault.getMarkdownFiles();
        if (mode === "file" && sourcePath) {
            const target = this.app.vault.getAbstractFileByPath(sourcePath);
            files = target instanceof TFile ? [target] : [];
        } else if (mode === "folder" && sourcePath) {
            files = files.filter((f) => f.path.startsWith(sourcePath + "/") || f.parent?.path === sourcePath);
        }

        const candidates: TFile[] = [];
        for (const file of files) {
            const cache = this.app.metadataCache.getFileCache(file);
            if (cache && (!cache.listItems || !cache.listItems.some((li) => li.task !== undefined))) {
                continue;
            }
            candidates.push(file);
        }

        candidates.sort((a, b) => b.stat.mtime - a.stat.mtime);

        const counts = { todo: 0, doing: 0, done: 0 };
        const result: KanbanTask[] = [];
        const BATCH_SIZE = 12;

        for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
            if (this.unloaded || seq !== this.renderSeq) return result;
            if (
                counts.todo >= maxPerCol &&
                counts.doing >= maxPerCol &&
                (cfg.hideCompleted || counts.done >= maxPerCol)
            ) {
                break;
            }
            if (i > 0) {
                await yieldToMain();
                if (this.unloaded || seq !== this.renderSeq) return result;
            }

            const batch = candidates.slice(i, i + BATCH_SIZE);
            const contents = await Promise.all(batch.map((f) => this.app.vault.cachedRead(f)));
            if (this.unloaded || seq !== this.renderSeq) return result;

            for (let b = 0; b < batch.length; b++) {
                const file = batch[b];
                const lines = contents[b].split("\n");
                for (let ln = 0; ln < lines.length; ln++) {
                    const m = lines[ln].replace(/\r$/, "").match(KANBAN_TASK_REGEX);
                    if (!m) continue;
                    const mark = m[1];
                    const status: KanbanStatus =
                        mark === "/" ? "doing" : mark.toLowerCase() === "x" ? "done" : "todo";
                    if (status === "done" && cfg.hideCompleted) continue;
                    if (counts[status] >= maxPerCol) continue;

                    counts[status]++;
                    result.push({
                        text: m[2].trim(),
                        status,
                        file,
                        line: ln
                    });
                }
            }
        }

        return result;
    }

    private async updateTaskMarker(task: KanbanTask, nextMarker: string) {
        const content = await this.app.vault.read(task.file);
        const lines = content.split("\n");
        const replaceLine = (idx: number): boolean => {
            if (idx < 0 || idx >= lines.length) return false;
            const line = lines[idx];
            if (/\[[ /xX]\]/.test(line) && line.includes(task.text)) {
                lines[idx] = line.replace(/\[[ /xX]\]/, `[${nextMarker}]`);
                return true;
            }
            return false;
        };

        let ok = replaceLine(task.line);
        if (!ok) {
            for (let i = 0; i < lines.length; i++) {
                if (replaceLine(i)) {
                    task.line = i;
                    ok = true;
                    break;
                }
            }
        }
        if (ok) {
            await this.app.vault.modify(task.file, lines.join("\n"));
        }
    }

    private async createTaskInInbox(taskText: string, inboxPathRaw: string): Promise<KanbanTask | null> {
        const path = normalizePath(inboxPathRaw.trim() || "Tasks.md");
        const existing = this.app.vault.getAbstractFileByPath(path);
        const line = `- [ ] ${taskText}`;
        let file: TFile;
        let lineNum = 0;

        if (existing instanceof TFile) {
            const cur = await this.app.vault.read(existing);
            const trimmed = cur.replace(/\s+$/, "");
            const next = trimmed.length > 0 ? `${trimmed}\n${line}\n` : `${line}\n`;
            lineNum = trimmed.length > 0 ? trimmed.split("\n").length : 0;
            await this.app.vault.modify(existing, next);
            file = existing;
        } else {
            const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
            if (dir && !(await this.app.vault.adapter.exists(dir))) {
                await this.app.vault.createFolder(dir);
            }
            file = await this.app.vault.create(path, `# Tasks\n\n${line}\n`);
            lineNum = 2;
        }
        new Notice(`Added task to ${path}`);
        return { text: taskText, status: "todo", file, line: lineNum };
    }
}

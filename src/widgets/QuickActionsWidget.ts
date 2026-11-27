import { BaseWidget } from "./BaseWidget";
import { setIcon, Notice, Menu } from "obsidian";
import { CalendarModal } from "../components/CalendarModal";
import { NewFolderModal } from "../components/NewFolderModal";
import { SettingsManager } from "../managers/SettingsManager";
import { AppWithInternals } from "../types/obsidian-internal";
import { currentMoment } from "../utils/typedMoment";

interface QuickAction {
    id: string;
    icon: string;
    label: string;
    colorClass: string;
    shortcut: number;
    onClick: (e?: MouseEvent) => void;
}

const ACTION_LABELS: Record<string, string> = {
    "new-note": "New note",
    "new-folder": "New folder",
    "new-canvas": "New canvas",
    "quick-capture": "Quick capture",
    "open-today": "Open today",
    "templates": "Templates",
    "calendar": "Calendar"
};

export class QuickActionsWidget extends BaseWidget {
    private settingsManager: SettingsManager;

    constructor(settingsManager: SettingsManager) {
        super({
            id: "quick-actions",
            kind: "quick-actions",
            name: "Workspace Launcher",
            description: "Common workspace actions",
            icon: "rocket",
            defaultW: 12,
            defaultH: 3,
            minW: 4,
            minH: 2
        });
        this.settingsManager = settingsManager;
    }

    protected renderHeaderActions(actionsEl: HTMLElement): void {
        const menuBtnEl = actionsEl.createEl("button", {
            cls: "hometab-widget-icon-btn clickable-icon",
            attr: { title: "Toggle launcher buttons", "aria-label": "Toggle launcher buttons" }
        });
        setIcon(menuBtnEl, "sliders-horizontal");

        menuBtnEl.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            const menu = new Menu();
            const launcherActions = this.settingsManager.settings.launcherActions || [];

            for (const item of launcherActions) {
                const isChecked = !item.hidden;
                const label = ACTION_LABELS[item.id] || item.id;
                menu.addItem((menuItem) => {
                    menuItem
                        .setTitle(label)
                        .setChecked(isChecked)
                        .onClick(async () => {
                            item.hidden = !item.hidden;
                            await this.settingsManager.saveSettings();
                        });
                });
            }
            menu.showAtMouseEvent(e);
        });
    }

    render(): void {
        const actionsContainer = this.bodyEl.createDiv({ cls: "hometab-quick-actions-grid" });

        const createFromTemplate = async (title: string, content: string) => {
            const timestamp = currentMoment().format("YYYY-MM-DD");
            const finalContent = content.replace(/{{date}}/g, timestamp);

            let i = 0;
            let filename = `${title} (${timestamp}).md`;
            while (this.app.vault.getAbstractFileByPath(filename)) {
                i++;
                filename = `${title} (${timestamp}) ${i}.md`;
            }
            const newFile = await this.app.vault.create(filename, finalContent);
            void this.app.workspace.getLeaf(false).openFile(newFile);
        };

        const allActions: Record<string, QuickAction> = {
            "new-note": {
                id: "new-note", icon: "file-plus", label: "New note", colorClass: "color-purple", shortcut: 1,
                onClick: () => {
                    void (async () => {
                        let i = 0;
                        let filename = "Untitled.md";
                        while (this.app.vault.getAbstractFileByPath(filename)) {
                            i++;
                            filename = `Untitled ${i}.md`;
                        }
                        const newFile = await this.app.vault.create(filename, "");
                        void this.app.workspace.getLeaf(false).openFile(newFile);
                    })();
                }
            },
            "new-folder": {
                id: "new-folder", icon: "folder-plus", label: "New folder", colorClass: "color-green", shortcut: 2,
                onClick: () => {
                    new NewFolderModal(this.app, (folderName) => {
                        void (async () => {
                            let i = 0;
                            let finalName = folderName;
                            while (this.app.vault.getAbstractFileByPath(finalName)) {
                                i++;
                                finalName = `${folderName} ${i}`;
                            }
                            try {
                                await this.app.vault.createFolder(finalName);
                                new Notice(`Created folder: ${finalName}`);
                            } catch {
                                new Notice(`Failed to create folder: ${folderName}`);
                            }
                        })();
                    }).open();
                }
            },
            "new-canvas": {
                id: "new-canvas", icon: "layout-dashboard", label: "New canvas", colorClass: "color-orange", shortcut: 3,
                onClick: () => {
                    (this.app as AppWithInternals).commands?.executeCommandById?.("canvas:new-file");
                }
            },
            "quick-capture": {
                id: "quick-capture", icon: "zap", label: "Quick capture", colorClass: "color-yellow", shortcut: 4,
                onClick: () => {
                    void (async () => {
                        const timestamp = currentMoment().format("YYYYMMDDHHmmss");
                        const filename = `Quick Capture - ${timestamp}.md`;
                        const newFile = await this.app.vault.create(filename, "- [ ] ");
                        void this.app.workspace.getLeaf(false).openFile(newFile);
                    })();
                }
            },
            "open-today": {
                id: "open-today", icon: "calendar-days", label: "Open today", colorClass: "color-blue", shortcut: 5,
                onClick: () => {
                    void (async () => {
                        const dateStr = currentMoment().format("YYYY-MM-DD");
                        let file = this.app.vault.getMarkdownFiles().find((f) => f.basename === dateStr);
                        if (!file) {
                            try {
                                file = await this.app.vault.create(`${dateStr}.md`, `# Tasks (${dateStr})\n\n- [ ] `);
                            } catch {
                                // Ignore
                            }
                        }
                        if (file) {
                            void this.app.workspace.getLeaf(false).openFile(file);
                        }
                    })();
                }
            },
            "templates": {
                id: "templates", icon: "layout-template", label: "Templates", colorClass: "color-purple", shortcut: 6,
                onClick: (e?: MouseEvent) => {
                    const menu = new Menu();
                    menu.addItem((item) =>
                        item.setTitle("Meeting Notes").setIcon("users").onClick(() => {
                            void createFromTemplate("Meeting Notes", `# Meeting Notes\n\n**Date:** {{date}}\n**Attendees:** \n\n---\n\n## Agenda\n- \n\n## Decisions\n- \n\n## Action Items\n- [ ] `);
                        })
                    );
                    menu.addItem((item) =>
                        item.setTitle("Project Plan").setIcon("kanban").onClick(() => {
                            void createFromTemplate("Project Plan", `# Project Plan\n\n**Created:** {{date}}\n\n---\n\n## Objectives\n- \n\n## Milestones\n- [ ] Phase 1: Setup\n- [ ] Phase 2: Implementation\n- [ ] Phase 3: Launch\n`);
                        })
                    );
                    menu.addItem((item) =>
                        item.setTitle("Daily Journal").setIcon("book-open").onClick(() => {
                            void createFromTemplate("Daily Journal", `# Journal - {{date}}\n\n## Morning Focus\n- **Gratitude:** \n- **Top Priority:** \n\n---\n\n## Evening Review\n- **Wins:** \n- **Learnings:** \n`);
                        })
                    );
                    menu.addItem((item) =>
                        item.setTitle("Book & Reading Notes").setIcon("book-marked").onClick(() => {
                            void createFromTemplate("Book Notes", `# Book Notes\n\n**Title:** \n**Author:** \n\n---\n\n## Key Takeaways\n- \n\n## Highlights\n- \n`);
                        })
                    );
                    menu.addItem((item) =>
                        item.setTitle("Insert Obsidian Native Template...").setIcon("settings").onClick(() => {
                            const commands = (this.app as AppWithInternals).commands;
                            try {
                                commands?.executeCommandById?.("templater-obsidian:open-insert-template") ||
                                commands?.executeCommandById?.("templates:insert-template");
                            } catch {
                                new Notice("No native template folder configured in Obsidian settings.");
                            }
                        })
                    );
                    if (e) menu.showAtMouseEvent(e);
                    else menu.showAtPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
                }
            },
            "calendar": {
                id: "calendar", icon: "calendar", label: "Calendar", colorClass: "color-purple", shortcut: 7,
                onClick: () => new CalendarModal(this.app).open()
            }
        };

        const launcherActions = this.settingsManager.settings.launcherActions || [];
        const activeActions: QuickAction[] = [];
        for (const setting of launcherActions) {
            if (!setting.hidden && allActions[setting.id]) {
                activeActions.push(allActions[setting.id]);
            }
        }

        let draggedItemId: string | null = null;
        const frag = createFragment();

        for (const action of activeActions) {
            const btnEl = createDiv({ cls: "hometab-quick-action-btn" });
            btnEl.title = action.label;

            const iconEl = btnEl.createDiv({ cls: `hometab-quick-action-icon ${action.colorClass}` });
            setIcon(iconEl, action.icon);
            btnEl.createDiv({ cls: "hometab-quick-action-label", text: action.label });

            btnEl.addEventListener("click", (e) => action.onClick(e));
            btnEl.addEventListener("contextmenu", (e) => {
                e.preventDefault();
                const menu = new Menu();
                menu.addItem((item) =>
                    item.setTitle("Hide action").setIcon("eye-off").onClick(async () => {
                        const actionSetting = this.settingsManager.settings.launcherActions.find((a) => a.id === action.id);
                        if (actionSetting) {
                            actionSetting.hidden = true;
                            await this.settingsManager.saveSettings();
                        }
                    })
                );
                menu.showAtMouseEvent(e);
            });

            btnEl.setAttribute("draggable", "true");
            btnEl.addEventListener("dragstart", (e) => {
                draggedItemId = action.id;
                btnEl.addClass("dragging");
                if (e.dataTransfer) {
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", action.id);
                }
            });
            btnEl.addEventListener("dragend", () => {
                btnEl.removeClass("dragging");
                draggedItemId = null;
                actionsContainer.querySelectorAll(".hometab-quick-action-btn").forEach((el) => el.removeClass("drag-over"));
            });
            btnEl.addEventListener("dragover", (e) => {
                e.preventDefault();
                if (draggedItemId && draggedItemId !== action.id) btnEl.addClass("drag-over");
            });
            btnEl.addEventListener("dragleave", () => btnEl.removeClass("drag-over"));
            btnEl.addEventListener("drop", (e) => {
                e.preventDefault();
                btnEl.removeClass("drag-over");
                if (draggedItemId && draggedItemId !== action.id) {
                    const targetId = action.id;
                    const sourceId = draggedItemId;
                    void (async () => {
                        const actions = this.settingsManager.settings.launcherActions;
                        const fromIndex = actions.findIndex((a) => a.id === sourceId);
                        const toIndex = actions.findIndex((a) => a.id === targetId);
                        if (fromIndex !== -1 && toIndex !== -1) {
                            const [movedItem] = actions.splice(fromIndex, 1);
                            actions.splice(toIndex, 0, movedItem);
                            await this.settingsManager.saveSettings(true);
                            this.refresh();
                        }
                    })();
                }
            });

            frag.appendChild(btnEl);
        }

        actionsContainer.appendChild(frag);
    }
}

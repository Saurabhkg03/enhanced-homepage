import { WidgetCatalogEntry, WidgetKind, WidgetPlacement } from "../types/widget";
import { DashboardPage } from "../types/settings";

export function generateUid(prefix = "w"): string {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export const WIDGET_CATALOG: Record<WidgetKind, WidgetCatalogEntry> = {
    "recent-notes": {
        kind: "recent-notes",
        name: "Recent Notes",
        description: "Fast access to recently modified or newly created notes with folder paths.",
        icon: "clock",
        category: "Knowledge",
        defaultW: 4,
        defaultH: 7,
        minW: 3,
        minH: 4,
        accent: "#3b82f6",
        defaultConfig: () => ({
            limit: 6,
            sortBy: "mtime",
            includeFolders: [],
            excludeFolders: [],
            showFolder: true
        })
    },
    "quick-access": {
        kind: "quick-access",
        name: "Quick Access",
        description: "Pinned notes, folders, or attachments displayed as interactive icon tiles.",
        icon: "zap",
        category: "Workspace",
        defaultW: 4,
        defaultH: 6,
        minW: 3,
        minH: 3,
        accent: "#f59e0b",
        defaultConfig: () => ({
            columns: 3,
            items: []
        })
    },
    "countdown": {
        kind: "countdown",
        name: "Countdown & Anniversaries",
        description: "Track remaining days to goals or elapsed days from anniversaries.",
        icon: "hourglass",
        category: "Productivity",
        defaultW: 4,
        defaultH: 4,
        minW: 3,
        minH: 3,
        accent: "#ec4899",
        defaultConfig: () => {
            const d = new Date();
            d.setDate(d.getDate() + 30);
            const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
            return {
                eventTitle: "Next Milestone",
                subtitle: "Stay focused on what matters",
                targetDate: iso,
                direction: "future",
                accentColor: "#ec4899"
            };
        }
    },
    "pomodoro": {
        kind: "pomodoro",
        name: "Pomodoro Clock",
        description: "Focus and break cycle timer with progress ring, task note, and daily/weekly stats.",
        icon: "timer",
        category: "Productivity",
        defaultW: 4,
        defaultH: 7,
        minW: 3,
        minH: 5,
        accent: "#ef4444",
        defaultConfig: () => ({})
    },
    "daily-quote": {
        kind: "daily-quote",
        name: "Daily Quote",
        description: "Inspiring quotes from a dedicated vault note or custom quote list.",
        icon: "quote",
        category: "Productivity",
        defaultW: 4,
        defaultH: 4,
        minW: 3,
        minH: 3,
        accent: "#14b8a6",
        defaultConfig: () => ({
            sourceType: "custom",
            sourceNotePath: "",
            rotationMode: "daily",
            customQuotes: [
                "Simplicity is about subtracting the obvious and adding the meaningful. — John Maeda",
                "Your mind is for having ideas, not holding them. — David Allen",
                "Small daily improvements over time lead to stunning results. — Robin Sharma",
                "Knowledge is power only when organized into clear action. — Unknown",
                "Focus is a matter of deciding what things you are not going to do. — John Carmack"
            ]
        })
    },
    "habit-tracker": {
        kind: "habit-tracker",
        name: "Habit Tracker",
        description: "Today's check-in checklist with GitHub-style activity heatmap and streak counter.",
        icon: "flame",
        category: "Productivity",
        defaultW: 6,
        defaultH: 7,
        minW: 4,
        minH: 5,
        accent: "#10b981",
        defaultConfig: () => ({
            storageMode: "local",
            heatmapRange: "month",
            dailyNoteFolder: "",
            habits: [
                { id: "h_read", name: "Read 20 pages" },
                { id: "h_write", name: "Daily note & reflection" },
                { id: "h_move", name: "Exercise 30m" }
            ]
        })
    },
    "task-kanban": {
        kind: "task-kanban",
        name: "Task Kanban",
        description: "Markdown tasks organized across Todo [ ], Doing [/], and Done [x] with drag-and-drop.",
        icon: "kanban",
        category: "Productivity",
        defaultW: 8,
        defaultH: 8,
        minW: 6,
        minH: 5,
        accent: "#6366f1",
        defaultConfig: () => ({
            sourceMode: "vault",
            sourcePath: "",
            inboxFile: "Tasks.md",
            todoTitle: "Todo",
            doingTitle: "Doing",
            doneTitle: "Done",
            hideCompleted: false,
            maxTasksPerCol: 25
        })
    },
    "vault-stats": {
        kind: "vault-stats",
        name: "Vault Statistics",
        description: "Notes, tags, word count, attachments, folders, vault age, and recent activity metrics.",
        icon: "bar-chart-3",
        category: "Knowledge",
        defaultW: 6,
        defaultH: 5,
        minW: 3,
        minH: 3,
        accent: "#06b6d4",
        defaultConfig: () => ({
            columns: 4,
            excludeFolders: [],
            vaultFoundingDate: "",
            metrics: {
                notes: true,
                tags: true,
                words: true,
                attachments: true,
                folders: true,
                vaultAge: true,
                createdToday: true,
                modifiedWeek: true
            }
        })
    },
    "on-this-day": {
        kind: "on-this-day",
        name: "On This Day",
        description: "Surfaces notes created or written on this date across past years.",
        icon: "history",
        category: "Knowledge",
        defaultW: 4,
        defaultH: 6,
        minW: 3,
        minH: 4,
        accent: "#a855f7",
        defaultConfig: () => ({
            limit: 6,
            dateProperty: "date",
            useFilenameDate: true,
            useCtimeFallback: true
        })
    },
    "note-embed": {
        kind: "note-embed",
        name: "Note Embed",
        description: "Render any note or specific heading section directly inside your dashboard.",
        icon: "file-code-2",
        category: "Knowledge",
        defaultW: 6,
        defaultH: 7,
        minW: 3,
        minH: 4,
        accent: "#0ea5e9",
        defaultConfig: () => ({
            notePath: "",
            sectionHeading: "",
            hideFrontmatter: true
        })
    },
    "continue-working": {
        kind: "continue-working",
        name: "Continue Working",
        description: "Resume your last edited note, opened note, canvas, or previous tab session.",
        icon: "play-circle",
        category: "Workspace",
        defaultW: 12,
        defaultH: 5,
        minW: 4,
        minH: 4,
        accent: "#8b5cf6",
        defaultConfig: () => ({})
    },
    "quick-actions": {
        kind: "quick-actions",
        name: "Workspace Launcher",
        description: "One-click actions for new notes, folders, canvas, daily note, templates, and calendar.",
        icon: "rocket",
        category: "Workspace",
        defaultW: 12,
        defaultH: 3,
        minW: 4,
        minH: 2,
        accent: "#7c3aed",
        defaultConfig: () => ({})
    },
    "pinned": {
        kind: "pinned",
        name: "Pinned Notes",
        description: "Displays your Obsidian bookmarked files for instant access.",
        icon: "pin",
        category: "Knowledge",
        defaultW: 4,
        defaultH: 6,
        minW: 3,
        minH: 4,
        accent: "#e11d48",
        defaultConfig: () => ({
            limit: 6
        })
    },
    "daily-note": {
        kind: "daily-note",
        name: "Pending Tasks",
        description: "Quick checklist of recent pending markdown tasks with today's note link.",
        icon: "check-square",
        category: "Productivity",
        defaultW: 4,
        defaultH: 6,
        minW: 3,
        minH: 4,
        accent: "#22c55e",
        defaultConfig: () => ({
            limit: 6
        })
    },
    "tags": {
        kind: "tags",
        name: "Recently Used Tags",
        description: "Colorful tag pills showing your most used vault tags.",
        icon: "tag",
        category: "Knowledge",
        defaultW: 4,
        defaultH: 5,
        minW: 3,
        minH: 3,
        accent: "#ec4899",
        defaultConfig: () => ({
            limit: 14
        })
    },
    "backlinks": {
        kind: "backlinks",
        name: "Most Connected Notes",
        description: "Surfaces notes with the highest number of incoming backlinks.",
        icon: "link",
        category: "Knowledge",
        defaultW: 4,
        defaultH: 5,
        minW: 3,
        minH: 4,
        accent: "#0284c7",
        defaultConfig: () => ({
            limit: 5
        })
    }
};

export function createWidgetPlacement(
    kind: WidgetKind,
    overrides?: Partial<WidgetPlacement>
): WidgetPlacement {
    const entry = WIDGET_CATALOG[kind];
    return {
        id: overrides?.id || generateUid(kind),
        kind,
        title: overrides?.title,
        w: overrides?.w ?? entry.defaultW,
        h: overrides?.h ?? entry.defaultH,
        config: {
            ...entry.defaultConfig(),
            ...(overrides?.config || {})
        }
    };
}

export function createDefaultPage(name = "Home", id = "default"): DashboardPage {
    return {
        id,
        name,
        widgets: [
            createWidgetPlacement("quick-actions", { w: 12, h: 3 }),
            createWidgetPlacement("quick-access", { w: 4, h: 6 }),
            createWidgetPlacement("recent-notes", { w: 4, h: 6 }),
            createWidgetPlacement("pomodoro", { w: 4, h: 6 }),
            createWidgetPlacement("habit-tracker", { w: 6, h: 7 }),
            createWidgetPlacement("vault-stats", { w: 6, h: 4 }),
            createWidgetPlacement("daily-quote", { w: 6, h: 3 }),
            createWidgetPlacement("task-kanban", { w: 12, h: 8 })
        ]
    };
}

import { WidgetPlacement } from "./widget";

export interface WidgetSettings {
    enabled: boolean;
}

export interface LauncherActionSetting {
    id: string;
    hidden: boolean;
}

export interface NoteRef {
    path: string;
    title: string;
    timestamp: number;
}

export interface WorkspaceSessionRef {
    timestamp: number;
    tabsCount: number;
    tabs: { path: string; title: string; type: string }[];
}

export interface ContinueWorkingHistory {
    lastEditedNote?: NoteRef;
    lastOpenedNote?: NoteRef;
    lastCanvas?: NoteRef;
    lastWorkspace?: WorkspaceSessionRef;
}

export interface DashboardPage {
    id: string;
    name: string;
    icon?: string;
    widgets: WidgetPlacement[];
}

export type PomodoroPhase = "focus" | "short-break" | "long-break";
export type PomodoroStatus = "idle" | "running" | "paused";

export interface PomodoroDayStat {
    focusCount: number;
    focusMinutes: number;
}

export interface PomodoroPersistedState {
    phase: PomodoroPhase;
    status: PomodoroStatus;
    startedAt: number | null;
    durationMs: number;
    remainingMs: number;
    completedCycles: number;
    focusMinutes: number;
    shortBreakMinutes: number;
    longBreakMinutes: number;
    longBreakInterval: number;
    autoStartBreaks: boolean;
    autoStartFocus: boolean;
    soundEnabled: boolean;
    notificationsEnabled: boolean;
    taskNotePath: string;
    dailyStats: Record<string, PomodoroDayStat>;
}

export interface HabitCheckinData {
    // date (YYYY-MM-DD) -> habitId -> completed
    records: Record<string, Record<string, boolean>>;
}

export interface EnhancedHometabSettings {
    // Multi-page 12-column layout
    layoutSchemaVersion?: number;
    hasCompletedSetup: boolean;
    pages: DashboardPage[];
    activePageId: string;

    // Grid & behavior preferences
    openOnStartup: boolean;
    openInNewTab: boolean;
    replaceNewTabs: boolean;
    rowHeight: number;
    gridGap: number;
    maxContentWidth: number;
    alwaysShowPageTabs: boolean;

    // Header & appearance
    greetingName: string;
    showDate: boolean;
    showHeaderBar: boolean;
    showSearchBar: boolean;
    backgroundImage: string;
    backgroundOpacity: number;
    enableGlassmorphism: boolean;
    glassTintOpacity?: number;
    glassBlur?: number;
    recentWallpapers: string[];
    wallpaperFit: string;

    // Search & Activity
    recentSearches: string[];
    pinnedSearches: string[];
    continueWorkingData?: ContinueWorkingHistory;
    launcherActions: LauncherActionSetting[];

    // Persisted widget runtime data
    pomodoroState: PomodoroPersistedState;
    habitData: HabitCheckinData;

    // Legacy fields kept optional for backward compatibility & migration
    widgets: Record<string, WidgetSettings>;
    widgetOrder: string[];
}

export const DEFAULT_POMODORO_STATE: PomodoroPersistedState = {
    phase: "focus",
    status: "idle",
    startedAt: null,
    durationMs: 25 * 60 * 1000,
    remainingMs: 25 * 60 * 1000,
    completedCycles: 0,
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    longBreakInterval: 4,
    autoStartBreaks: false,
    autoStartFocus: false,
    soundEnabled: true,
    notificationsEnabled: true,
    taskNotePath: "",
    dailyStats: {}
};

export const DEFAULT_SETTINGS: EnhancedHometabSettings = {
    hasCompletedSetup: false,
    pages: [],
    activePageId: "default",

    openOnStartup: true,
    openInNewTab: true,
    replaceNewTabs: true,
    rowHeight: 40,
    gridGap: 16,
    maxContentWidth: 1400,
    alwaysShowPageTabs: true,

    greetingName: "User",
    showDate: true,
    showHeaderBar: true,
    showSearchBar: true,
    backgroundImage: "preset:scenic-7",
    backgroundOpacity: 0.65,
    enableGlassmorphism: true,
    glassTintOpacity: 0.45,
    glassBlur: 24,
    recentWallpapers: [],
    wallpaperFit: "cover",

    recentSearches: [],
    pinnedSearches: [],
    continueWorkingData: {},
    launcherActions: [
        { id: "new-note", hidden: false },
        { id: "new-folder", hidden: false },
        { id: "new-canvas", hidden: false },
        { id: "quick-capture", hidden: false },
        { id: "open-today", hidden: false },
        { id: "templates", hidden: false },
        { id: "calendar", hidden: false }
    ],

    pomodoroState: { ...DEFAULT_POMODORO_STATE, dailyStats: {} },
    habitData: { records: {} },

    widgets: {
        "continue-working": { enabled: true },
        "quick-actions": { enabled: true },
        "pinned": { enabled: true },
        "recent-notes": { enabled: true },
        "daily-note": { enabled: true },
        "tags": { enabled: true },
        "backlinks": { enabled: true }
    },
    widgetOrder: [
        "continue-working",
        "quick-actions",
        "pinned",
        "recent-notes",
        "daily-note",
        "tags",
        "backlinks"
    ]
};

import { App } from "obsidian";
import { SettingsManager } from "../managers/SettingsManager";

export type BuiltinWidgetKind =
    | "recent-notes"
    | "quick-access"
    | "countdown"
    | "pomodoro"
    | "daily-quote"
    | "habit-tracker"
    | "task-kanban"
    | "vault-stats"
    | "on-this-day"
    | "note-embed"
    | "continue-working"
    | "quick-actions"
    | "pinned"
    | "daily-note"
    | "tags"
    | "backlinks";

export type WidgetKind = BuiltinWidgetKind;

export interface WidgetPlacement {
    id: string;
    kind: WidgetKind;
    title?: string;
    w: number;
    h: number;
    minHeight?: number;
    config: Record<string, unknown>;
}

export interface WidgetConfig {
    id: string;
    kind: WidgetKind;
    name: string;
    description: string;
    icon: string;
    defaultW: number;
    defaultH: number;
    minW?: number;
    minH?: number;
    accent?: string;
}

export interface WidgetCatalogEntry {
    kind: WidgetKind;
    name: string;
    description: string;
    icon: string;
    category: "Productivity" | "Knowledge" | "Workspace";
    defaultW: number;
    defaultH: number;
    minW: number;
    minH: number;
    accent: string;
    defaultConfig: () => Record<string, unknown>;
}

export interface WidgetInstanceContext {
    placement: WidgetPlacement;
    settingsManager: SettingsManager;
    updateConfig: (patch: Record<string, unknown>, reRender?: boolean) => Promise<void>;
    openConfigModal: () => void;
    onRequestSaveLayout?: () => void;
    onDelete?: () => void;
    onDuplicate?: () => void;
}

export interface IWidget {
    config: WidgetConfig;
    containerEl: HTMLElement;

    mount(app: App, container: HTMLElement, context?: WidgetInstanceContext): void;
    onunload(): void;
    render(): void | Promise<void>;
    refresh(changedPaths?: ReadonlySet<string>): void;
}

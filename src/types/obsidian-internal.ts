import { App, EventRef, MetadataCache, TAbstractFile, TFile, Workspace } from "obsidian";

export interface ObsidianCommand {
    id: string;
    name: string;
}

export interface ObsidianCommandsRegistry {
    listCommands?: () => ObsidianCommand[];
    executeCommandById?: (commandId: string) => boolean | void;
    commands?: Record<string, { name?: string }>;
}

export interface BookmarkItem {
    type: string;
    title?: string;
    path?: string;
    items?: BookmarkItem[];
}

export interface BookmarksPluginInstance {
    getBookmarks?: () => BookmarkItem[];
    on?: (event: string, callback: () => void) => EventRef;
}

export interface DailyNotesPluginInstance {
    options?: {
        folder?: string;
        format?: string;
    };
}

export interface FileExplorerPluginInstance {
    revealInFolder?: (file: TAbstractFile) => void;
}

export interface GlobalSearchPluginInstance {
    openGlobalSearch?: (query: string) => void;
}

export interface InternalPluginEntry<T = unknown> {
    enabled?: boolean;
    instance?: T;
}

export interface InternalPluginsRegistry {
    getPluginById?: <T = unknown>(id: string) => InternalPluginEntry<T> | undefined;
    plugins?: {
        bookmarks?: InternalPluginEntry<BookmarksPluginInstance>;
        [key: string]: InternalPluginEntry<unknown> | undefined;
    };
}

export type AppWithInternals = App & {
    commands?: ObsidianCommandsRegistry;
    internalPlugins?: InternalPluginsRegistry;
};

export type MetadataCacheWithTags = MetadataCache & {
    getTags?: () => Record<string, number>;
};

export type WorkspaceWithCustomEvents = Workspace & {
    on(name: "enhanced-homepage:settings-updated", callback: () => void): EventRef;
    trigger(name: "enhanced-homepage:settings-updated"): void;
};

export interface ViewWithFile {
    file?: TFile | null;
}

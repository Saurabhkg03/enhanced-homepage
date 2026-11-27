import { DataAdapter } from "obsidian";
import wp1 from "../assets/wallpapers/wp-1.webp";
import wp2 from "../assets/wallpapers/wp-2.webp";
import wp3 from "../assets/wallpapers/wp-3.webp";
import wp4 from "../assets/wallpapers/wp-4.webp";
import wp5 from "../assets/wallpapers/wp-5.webp";
import wp6 from "../assets/wallpapers/wp-6.webp";
import wp7 from "../assets/wallpapers/wp-7.webp";

export interface WallpaperPreset {
    id: string;
    name: string;
    css: string;
    imageUrl?: string;
}

export const GRADIENT_PRESETS: WallpaperPreset[] = [
    {
        id: "preset:aurora",
        name: "Aurora",
        css: "radial-gradient(circle at 18% 20%, rgba(123, 97, 255, 0.36), transparent 48%), radial-gradient(circle at 82% 25%, rgba(20, 184, 166, 0.28), transparent 46%), radial-gradient(circle at 50% 85%, rgba(59, 130, 246, 0.25), transparent 55%), linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #0f172a 100%)"
    },
    {
        id: "preset:midnight",
        name: "Midnight",
        css: "radial-gradient(circle at 75% 15%, rgba(99, 102, 241, 0.25), transparent 45%), linear-gradient(160deg, #090d16 0%, #111827 55%, #1e293b 100%)"
    },
    {
        id: "preset:ocean",
        name: "Ocean",
        css: "radial-gradient(circle at 20% 80%, rgba(6, 182, 212, 0.3), transparent 50%), radial-gradient(circle at 85% 20%, rgba(16, 185, 129, 0.24), transparent 45%), linear-gradient(135deg, #042f2e 0%, #0f172a 60%, #0c4a6e 100%)"
    },
    {
        id: "preset:sunset",
        name: "Dusk",
        css: "radial-gradient(circle at 20% 25%, rgba(244, 63, 94, 0.28), transparent 50%), radial-gradient(circle at 80% 75%, rgba(139, 92, 246, 0.28), transparent 50%), linear-gradient(135deg, #1f1224 0%, #2e1065 55%, #1e1b4b 100%)"
    },
    {
        id: "preset:none",
        name: "None",
        css: "none"
    }
];

export const SCENIC_PRESETS: WallpaperPreset[] = [
    { id: "preset:scenic-1", name: "Scenic 1", css: "", imageUrl: wp1 },
    { id: "preset:scenic-2", name: "Scenic 2", css: "", imageUrl: wp2 },
    { id: "preset:scenic-3", name: "Scenic 3", css: "", imageUrl: wp3 },
    { id: "preset:scenic-4", name: "Scenic 4", css: "", imageUrl: wp4 },
    { id: "preset:scenic-5", name: "Scenic 5", css: "", imageUrl: wp5 },
    { id: "preset:scenic-6", name: "Scenic 6", css: "", imageUrl: wp6 },
    { id: "preset:scenic-7", name: "Scenic 7", css: "", imageUrl: wp7 }
];

export const ALL_WALLPAPER_PRESETS: WallpaperPreset[] = [
    ...GRADIENT_PRESETS,
    ...SCENIC_PRESETS
];

export const DEFAULT_WALLPAPER_PRESET = "preset:scenic-7";

export function findWallpaperPreset(value: string): WallpaperPreset | undefined {
    return ALL_WALLPAPER_PRESETS.find((p) => p.id === value);
}

export function resolveWallpaperUrl(url: string, adapter: DataAdapter): string {
    if (!url) return "";
    const preset = findWallpaperPreset(url);
    if (preset) {
        return preset.imageUrl || "";
    }
    if (url.startsWith("local:")) {
        return adapter.getResourcePath(url.substring(6));
    }
    return url;
}

export function applyWallpaperToElement(
    el: HTMLElement,
    value: string,
    opacity: number,
    fit: string,
    adapter: DataAdapter
) {
    const preset = findWallpaperPreset(value);
    if (preset) {
        if (preset.id === "preset:none") {
            el.setCssStyles({ backgroundImage: "none", opacity: "0" });
            return;
        }
        if (preset.imageUrl) {
            el.setCssStyles({
                backgroundImage: `url("${preset.imageUrl}")`,
                backgroundSize: fit || "cover",
                opacity: String(opacity)
            });
            return;
        }
        el.setCssStyles({
            backgroundImage: preset.css,
            backgroundSize: "cover",
            opacity: String(opacity)
        });
        return;
    }

    const resolved = resolveWallpaperUrl(value, adapter);
    el.setCssStyles({
        backgroundImage: resolved ? `url("${resolved}")` : "none",
        backgroundSize: fit || "cover",
        opacity: resolved ? String(opacity) : "0"
    });
}

export async function compressWallpaperImage(file: File): Promise<ArrayBuffer> {
    return new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = (event) => {
            const img = new Image();
            img.onload = () => {
                const canvas = createEl("canvas");
                const MAX_WIDTH = 1920;
                const MAX_HEIGHT = 1080;
                let width = img.width;
                let height = img.height;
                if (width > height && width > MAX_WIDTH) {
                    height *= MAX_WIDTH / width;
                    width = MAX_WIDTH;
                } else if (height > MAX_HEIGHT) {
                    width *= MAX_HEIGHT / height;
                    height = MAX_HEIGHT;
                }
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext("2d");
                if (!ctx) {
                    void file.arrayBuffer().then(resolve);
                    return;
                }
                ctx.drawImage(img, 0, 0, width, height);
                canvas.toBlob(
                    (blob) => {
                        void (async () => {
                            resolve(blob ? await blob.arrayBuffer() : await file.arrayBuffer());
                        })();
                    },
                    "image/webp",
                    0.8
                );
            };
            img.onerror = () => void file.arrayBuffer().then(resolve);
            img.src = event.target?.result as string;
        };
        reader.onerror = () => void file.arrayBuffer().then(resolve);
        reader.readAsDataURL(file);
    });
}

export async function saveUploadedWallpaper(
    adapter: DataAdapter,
    wallpaperDir: string,
    file: File
): Promise<string> {
    const arrayBuffer = await compressWallpaperImage(file);
    if (!(await adapter.exists(wallpaperDir))) {
        await adapter.mkdir(wallpaperDir);
    }
    const filePath = `${wallpaperDir}/wallpaper_${Date.now()}.webp`;
    await adapter.writeBinary(filePath, arrayBuffer);
    return `local:${filePath}`;
}

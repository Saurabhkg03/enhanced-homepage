import { moment as obsidianMoment } from "obsidian";

/**
 * Obsidian exposes moment at runtime, but older Obsidian type declarations do
 * not describe the exported function consistently. Keep that boundary typed
 * in one place so callers do not have to opt out of type safety.
 */
export interface TypedMoment {
    format(template?: string): string;
    startOf(unit: string): TypedMoment;
    clone(): TypedMoment;
    add(amount: number, unit: string): TypedMoment;
    subtract(amount: number, unit: string): TypedMoment;
}

const createMoment = obsidianMoment as unknown as () => TypedMoment;

export function currentMoment(): TypedMoment {
    return createMoment();
}

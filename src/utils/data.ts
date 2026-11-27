export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function cloneRecord(value: Record<string, unknown>): Record<string, unknown> {
    const clone = JSON.parse(JSON.stringify(value)) as unknown;
    return isRecord(clone) ? clone : {};
}

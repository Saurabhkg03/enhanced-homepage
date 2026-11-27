import { WidgetPlacement } from "../types/widget";
import { GRID_COLUMNS } from "../constants";

export type ScreenBreakpoint = "mobile" | "tablet" | "desktop";

export function getScreenBreakpoint(containerWidth: number): ScreenBreakpoint {
    if (containerWidth < 680 || window.innerWidth <= 768 || document.body.hasClass("is-phone")) {
        return "mobile";
    }
    if (containerWidth < 1120) {
        return "tablet";
    }
    return "desktop";
}

/**
 * Computes safe, balanced 12-column spans for every widget in order so:
 * - No widget ever exceeds the viewport's column capacity.
 * - Rows automatically balance / adapt when a widget is resized to 2+ grids.
 * - Awkward partial gaps mid-row are eliminated without breaking DOM order.
 */
export function computeBalancedGridSpans(
    widgets: readonly WidgetPlacement[],
    containerWidth: number
): Map<string, number> {
    const result = new Map<string, number>();
    if (widgets.length === 0) return result;

    const bp = getScreenBreakpoint(containerWidth);

    if (bp === "mobile") {
        for (const w of widgets) {
            result.set(w.id, GRID_COLUMNS);
        }
        return result;
    }

    if (bp === "tablet") {
        const items = widgets.map((w) => ({
            id: w.id,
            span: w.w >= 9 ? 12 : 6
        }));
        let i = 0;
        while (i < items.length) {
            const cur = items[i];
            if (cur.span === 12) {
                result.set(cur.id, 12);
                i++;
                continue;
            }
            const next = items[i + 1];
            if (next && next.span === 6) {
                result.set(cur.id, 6);
                result.set(next.id, 6);
                i += 2;
            } else {
                // Lone half-width card before a full-width card stretches cleanly on tablet
                result.set(cur.id, next ? 12 : 6);
                i++;
            }
        }
        return result;
    }

    // Desktop: 12 subcolumns (standard 1-col = 4, half = 6, 2-col = 8, full = 12)
    const desired = widgets.map((w) => ({
        id: w.id,
        w: clamp(Math.round(w.w) || 4, 3, GRID_COLUMNS)
    }));

    const rows: Array<Array<{ id: string; w: number }>> = [];
    let currentRow: Array<{ id: string; w: number }> = [];
    let currentSum = 0;

    for (let i = 0; i < desired.length; i++) {
        const item = desired[i];

        if (currentSum + item.w <= GRID_COLUMNS) {
            currentRow.push({ ...item });
            currentSum += item.w;
            if (currentSum === GRID_COLUMNS) {
                rows.push(currentRow);
                currentRow = [];
                currentSum = 0;
            }
            continue;
        }

        // If item is slightly over remaining space (e.g. 8 + 6 = 14) and can shrink cleanly to fill the row (>= 4)
        const remaining = GRID_COLUMNS - currentSum;
        if (currentRow.length > 0 && remaining >= 4 && item.w <= 6) {
            currentRow.push({ id: item.id, w: remaining });
            rows.push(currentRow);
            currentRow = [];
            currentSum = 0;
            continue;
        }

        if (currentRow.length > 0) {
            rows.push(currentRow);
        }
        currentRow = [{ ...item }];
        currentSum = item.w;
        if (currentSum === GRID_COLUMNS) {
            rows.push(currentRow);
            currentRow = [];
            currentSum = 0;
        }
    }

    if (currentRow.length > 0) {
        rows.push(currentRow);
    }

    // Balance any row whose sum < 12
    for (let r = 0; r < rows.length; r++) {
        const row = rows[r];
        const sum = row.reduce((acc, x) => acc + x.w, 0);
        const isLastRow = r === rows.length - 1;

        if (sum === GRID_COLUMNS) {
            for (const item of row) result.set(item.id, item.w);
            continue;
        }

        // Single 1-col item alone on the very last row keeps clean 1/3 or 1/2 width;
        // multiple items on a row (e.g. [4, 4] or [6, 4]) or a wide card (>=6) before another row scale cleanly to 12.
        if (row.length === 1) {
            const only = row[0];
            if (only.w >= 6 || !isLastRow) {
                result.set(only.id, only.w >= 6 ? 12 : only.w);
            } else {
                result.set(only.id, only.w);
            }
            continue;
        }

        // Distribute leftover columns proportionally across items in this row so total == 12
        let extra = GRID_COLUMNS - sum;
        const scaled = row.map((item) => ({
            id: item.id,
            w: item.w,
            exact: (item.w / sum) * GRID_COLUMNS
        }));
        const floored = scaled.map((s) => ({
            id: s.id,
            w: Math.max(3, Math.floor(s.exact)),
            rem: s.exact - Math.floor(s.exact)
        }));
        let newSum = floored.reduce((acc, x) => acc + x.w, 0);
        extra = GRID_COLUMNS - newSum;

        // Sort indices by largest remainder first to allocate remaining units cleanly
        const order = floored.map((_, idx) => idx).sort((a, b) => floored[b].rem - floored[a].rem);
        let cursor = 0;
        while (extra > 0 && order.length > 0) {
            const idx = order[cursor % order.length];
            floored[idx].w += 1;
            extra--;
            cursor++;
        }
        while (extra < 0 && order.length > 0) {
            const idx = order[order.length - 1 - (cursor % order.length)];
            if (floored[idx].w > 3) {
                floored[idx].w -= 1;
                extra++;
            }
            cursor++;
            if (cursor > 20) break;
        }

        for (const item of floored) {
            result.set(item.id, item.w);
        }
    }

    return result;
}

function clamp(n: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, n));
}

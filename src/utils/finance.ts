import { normalizeDate } from '@/utils/date';

export const REGEX_SAVINGS_TAG = /\[(BCA|Bank Jago|Jago|Blu by BCA|Seabank|Mandiri|Bibit)\]/i;
export const REGEX_MHJ_BOOKING = /\[MHJ-BOOKING:\s*([^\]]+)\]/;
const REGEX_PAYOUT_BOOKING_ID = /^Payout (?:to|from) .+?\s+-\s+(\S+)$/i;

export function extractBookingIdFromNotes(notes?: string): string | undefined {
    const trimmed = notes?.trim();
    if (!trimmed) return undefined;

    const taggedMatch = REGEX_MHJ_BOOKING.exec(trimmed);
    if (taggedMatch?.[1]) return taggedMatch[1].trim();

    const payoutMatch = REGEX_PAYOUT_BOOKING_ID.exec(trimmed);
    if (payoutMatch?.[1]) return payoutMatch[1].trim();

    return undefined;
}

export function stripBookingIdFromNote(notes?: string): string {
    const trimmed = notes?.trim() || '';
    if (!trimmed) return '';
    if (/^Payout from\s+/i.test(trimmed)) {
        return trimmed.split(' - ')[0]!.trim();
    }
    return trimmed;
}

export function hasOwnerPayoutForBooking(
    transactions: readonly { category: string; bookingId?: string; notes: string }[],
    bookingId?: string
): boolean {
    const cleanId = bookingId?.trim();
    if (!cleanId) return false;
    return transactions.some(
        (t) =>
            t.category === 'Owner Payout Outflow' &&
            (t.bookingId === cleanId || t.notes.includes(cleanId))
    );
}

const TYPE_SORT_ORDER: Record<string, number> = {
    income: 0,
    fixed_cost: 1,
    expense: 2,
};

export function capitalize(str: string): string {
    return str ? str.charAt(0).toUpperCase() + str.slice(1) : '';
}

export function getPreviousMonthStr(currentCycle: string): string {
    const parts = currentCycle.split('-');
    let year = Number(parts[0]);
    let month = Number(parts[1]) - 1;
    if (month === 0) {
        month = 12;
        year -= 1;
    }
    return `${year}-${String(month).padStart(2, '0')}`;
}

export function isDateInMonth(dateStr: string, targetMonth: string): boolean {
    return Boolean(dateStr && normalizeDate(dateStr).startsWith(targetMonth));
}

export function sortNewestFirst<
    T extends { date: string; amount?: number; id: string; type?: string; category?: string },
>(a: T, b: T): number {
    const dateComp = b.date.localeCompare(a.date);
    if (dateComp !== 0) return dateComp;

    if (a.category || b.category) {
        const catDiff = (a.category ?? '').localeCompare(b.category ?? '');
        if (catDiff !== 0) return catDiff;
    }

    if (a.type || b.type) {
        const typeDiff =
            (TYPE_SORT_ORDER[a.type ?? ''] ?? 9) - (TYPE_SORT_ORDER[b.type ?? ''] ?? 9);
        if (typeDiff !== 0) return typeDiff;
    }

    return b.id.localeCompare(a.id);
}

export function calculateGrowthPct(curr: number, prev: number): number | null {
    if (prev === 0) return null;
    return Number((((curr - prev) / prev) * 100).toFixed(1));
}

export const OWNER_PAYOUT_RATE = 0.15;
export const OWNER_PAYOUT_RECIPIENT_COUNT = 2;

export interface PropertyPayoutSplit {
    danhPct: number;
    citraPct: number;
    sharedPct: number;
}

export interface PropertyPayoutAmounts {
    danh: number;
    citra: number;
    shared: number;
    totalOwnerDraw: number;
}

export const DEFAULT_PAYOUT_SPLIT: PropertyPayoutSplit = {
    danhPct: 15,
    citraPct: 15,
    sharedPct: 70,
};

export const PROPERTY_PAYOUT_SPLITS: Record<string, PropertyPayoutSplit> = {
    piyungan: { danhPct: 15, citraPct: 15, sharedPct: 70 },
    wonosari: { danhPct: 15, citraPct: 15, sharedPct: 70 },
    banguntapan: { danhPct: 45, citraPct: 15, sharedPct: 40 },
    nusadua: { danhPct: 15, citraPct: 15, sharedPct: 70 },
};

export function getPropertyPayoutSplit(propertyId?: string): PropertyPayoutSplit {
    const key = String(propertyId || '')
        .trim()
        .toLowerCase();
    return PROPERTY_PAYOUT_SPLITS[key] ?? DEFAULT_PAYOUT_SPLIT;
}

export function calculatePropertyPayoutAmounts(
    grossPayout: number | string | null | undefined,
    propertyId?: string
): PropertyPayoutAmounts {
    const num = Number(grossPayout);
    if (isNaN(num) || num <= 0) {
        return { danh: 0, citra: 0, shared: 0, totalOwnerDraw: 0 };
    }

    const split = getPropertyPayoutSplit(propertyId);
    const danh = Math.round(num * (split.danhPct / 100));
    const citra = Math.round(num * (split.citraPct / 100));
    const totalOwnerDraw = danh + citra;
    const shared = Math.max(0, Math.round(num) - totalOwnerDraw);

    return { danh, citra, shared, totalOwnerDraw };
}

export function calculateOwnerPayout(
    grossPayout: number | string | null | undefined,
    propertyId?: string
): number {
    const num = Number(grossPayout);
    if (isNaN(num) || num <= 0) return 0;
    const split = getPropertyPayoutSplit(propertyId);
    return Math.round(num * (split.citraPct / 100));
}

export function calculateTotalOwnerPayout(
    grossPayout: number | string | null | undefined,
    propertyId?: string
): number {
    return calculatePropertyPayoutAmounts(grossPayout, propertyId).totalOwnerDraw;
}

export interface SbnMaturityInfo {
    progressPct: number;
    monthsLeft: number;
    isMatured: boolean;
}

export function calculateSbnMaturity(
    issueDateStr?: string,
    maturityDateStr?: string,
    referenceDate: Date = new Date()
): SbnMaturityInfo {
    if (!issueDateStr || !maturityDateStr) {
        return { progressPct: 0, monthsLeft: 0, isMatured: false };
    }

    const [y1, m1, d1] = issueDateStr.split('-').map(Number);
    const [y2, m2, d2] = maturityDateStr.split('-').map(Number);
    if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) {
        return { progressPct: 0, monthsLeft: 0, isMatured: false };
    }

    const issueMs = Date.UTC(y1, m1 - 1, d1);
    const maturityMs = Date.UTC(y2, m2 - 1, d2);
    const currentMs = Date.UTC(
        referenceDate.getFullYear(),
        referenceDate.getMonth(),
        referenceDate.getDate()
    );

    const totalTenorMs = maturityMs - issueMs;
    if (totalTenorMs <= 0) {
        return { progressPct: 100, monthsLeft: 0, isMatured: true };
    }

    const elapsedMs = Math.max(0, currentMs - issueMs);
    const progressPct = Math.min(100, Math.max(0, Math.round((elapsedMs / totalTenorMs) * 100)));

    const curYear = referenceDate.getFullYear();
    const curMonth = referenceDate.getMonth();
    const curDay = referenceDate.getDate();

    let monthsLeft = (y2 - curYear) * 12 + (m2 - 1 - curMonth);
    if (d2 < curDay) {
        monthsLeft = Math.max(0, monthsLeft - 1);
    }
    monthsLeft = Math.max(0, monthsLeft);

    return {
        progressPct,
        monthsLeft,
        isMatured: currentMs >= maturityMs,
    };
}

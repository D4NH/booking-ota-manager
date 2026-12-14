import { computed, type Ref, type ShallowRef } from 'vue';
import { db } from '@/db';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import { useBookingStore } from '@/stores/useBookingStore';
import { normalizeDate } from '@/utils/date';
import {
    REGEX_MHJ_BOOKING,
    getPreviousMonthStr,
    isDateInMonth,
    sortNewestFirst,
    calculateGrowthPct,
    calculateTotalOwnerPayout,
} from '@/utils/finance';
import type { Booking } from '@/types/booking';
import type { PropertyFinance, PropertyMonthlyMetrics } from '@/types/finance';
import type { PropertyId } from '@/types/property';

interface RawPropertyBucket {
    revenue: number;
    expenses: number;
    ownerDraws: number;
    prevRevenue: number;
    prevExpenses: number;
}

const SPREADSHEET_ID = import.meta.env.VITE_FINANCE_SPREADSHEET_ID as string;
const EMPTY_PROPERTY_METRICS: PropertyMonthlyMetrics = finalizeBucket(createEmptyBucket());

function createEmptyBucket(): RawPropertyBucket {
    return {
        revenue: 0,
        expenses: 0,
        ownerDraws: 0,
        prevRevenue: 0,
        prevExpenses: 0,
    };
}
function finalizeBucket(b: RawPropertyBucket): PropertyMonthlyMetrics {
    const revenueAfterDraws = b.revenue - calculateTotalOwnerPayout(b.revenue);
    const prevRevenueAfterDraws = b.prevRevenue - calculateTotalOwnerPayout(b.prevRevenue);

    return {
        revenue: b.revenue,
        expenses: b.expenses,
        netProfit: b.revenue - b.expenses,
        ownerDraws: b.ownerDraws,
        prevRevenue: b.prevRevenue,
        prevExpenses: b.prevExpenses,
        revenueAfterDraws,
        netProfitAfterDraws: revenueAfterDraws - b.expenses,
        revenueGrowthPct: calculateGrowthPct(b.revenue, b.prevRevenue),
        revenueAfterDrawsGrowthPct: calculateGrowthPct(revenueAfterDraws, prevRevenueAfterDraws),
        expenseGrowthPct: calculateGrowthPct(b.expenses, b.prevExpenses),
    };
}
function isPropertyDrawOrTransfer(item: PropertyFinance): boolean {
    return (
        item.category === 'Owner Payout Outflow' ||
        item.category === 'Owner Payout' ||
        item.category === 'Mai House Jogja Share'
    );
}
function computePropertyMetricsMap(
    list: PropertyFinance[],
    currentCycle: string,
    prevCycle: string
): Map<string, PropertyMonthlyMetrics> {
    const buckets = new Map<string, RawPropertyBucket>();
    const allBucket = createEmptyBucket();
    buckets.set('all', allBucket);

    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item?.date) continue;

        const isCurrent = isDateInMonth(item.date, currentCycle);
        const isPrev = !isCurrent && isDateInMonth(item.date, prevCycle);
        if (!isCurrent && !isPrev) continue;

        const propKey = item.propertyId || 'other';
        let propBucket = buckets.get(propKey);
        if (!propBucket) {
            propBucket = createEmptyBucket();
            buckets.set(propKey, propBucket);
        }

        const amount = Number(item.amount) || 0;
        const isDraw = isPropertyDrawOrTransfer(item);

        if (isCurrent) {
            if (item.category === 'Owner Payout Outflow') {
                allBucket.ownerDraws += amount;
                propBucket.ownerDraws += amount;
            } else if (!isDraw) {
                if (item.type === 'income') {
                    allBucket.revenue += amount;
                    propBucket.revenue += amount;
                } else if (item.type === 'expense') {
                    allBucket.expenses += amount;
                    propBucket.expenses += amount;
                }
            }
        } else if (isPrev && !isDraw) {
            if (item.type === 'income') {
                allBucket.prevRevenue += amount;
                propBucket.prevRevenue += amount;
            } else if (item.type === 'expense') {
                allBucket.prevExpenses += amount;
                propBucket.prevExpenses += amount;
            }
        }
    }

    const result = new Map<string, PropertyMonthlyMetrics>();
    buckets.forEach((bucket, key) => {
        result.set(key, finalizeBucket(bucket));
    });
    return result;
}

export function usePropertyFinance(
    sheetPropertyFinances: ShallowRef<PropertyFinance[]>,
    selectedMonth: Ref<string>,
    previousMonth: Ref<string>
) {
    const bookingStore = useBookingStore();
    const { appendSheetRow, updateSheetRowById } = useGoogleSheets();

    const bookingsById = computed<Map<string, Booking>>(() => {
        const map = new Map<string, Booking>();
        const bookings = bookingStore.bookings;
        for (let i = 0; i < bookings.length; i++) {
            const b = bookings[i];
            const key = b?.bookingId?.trim();
            if (b && key) map.set(key, b);
        }
        return map;
    });
    const filteredPropertyFinances = computed<PropertyFinance[]>(() =>
        unifiedPropertyFinances.value
            .filter((item) => isDateInMonth(item.date, selectedMonth.value))
            .sort(sortNewestFirst)
    );
    const allPropertyMetrics = computed<PropertyMonthlyMetrics>(() =>
        getPropertyFinancialMetrics('all')
    );
    const allTimePropertyNet = computed<number>(() => {
        const maxCycle = selectedMonth.value;
        const list = unifiedPropertyFinances.value;
        let net = 0;

        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (!item?.date) continue;
            if (normalizeDate(item.date).slice(0, 7) > maxCycle) continue;

            const isDraw =
                item.category === 'Owner Payout Outflow' ||
                item.category === 'Mai House Jogja Share';
            if (isDraw) continue;

            const amount = Number(item.amount) || 0;
            net += item.type === 'income' ? amount : -amount;
        }

        return net;
    });
    const syncedSheetPropertyFinances = computed<PropertyFinance[]>(() => {
        const liveMap = bookingsById.value;
        const list = sheetPropertyFinances.value;
        const result: PropertyFinance[] = [];

        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (!item) continue;

            const taggedId =
                item.bookingId?.trim() || REGEX_MHJ_BOOKING.exec(item.notes || '')?.[1]?.trim();

            if (item.type === 'income' && taggedId) {
                const liveBooking = liveMap.get(taggedId);
                if (liveBooking) {
                    if (liveBooking.status === 'Unavailable') continue;

                    result.push({
                        ...item,
                        bookingId: taggedId,
                        propertyId: liveBooking.propertyId,
                        amount: Number(liveBooking.payout) || 0,
                        date: normalizeDate(liveBooking.checkIn),
                    });
                    continue;
                }
            }

            result.push(item);
        }

        return result;
    });
    const recordedBookingIds = computed<Set<string>>(() => {
        const ids = new Set<string>();
        const list = sheetPropertyFinances.value;

        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (!item) continue;

            if (item.bookingId && item.bookingId.trim()) {
                ids.add(item.bookingId.trim());
            } else if (item.notes && item.notes.includes('[MHJ-BOOKING:')) {
                const match = REGEX_MHJ_BOOKING.exec(item.notes);
                if (match?.[1]?.trim()) {
                    ids.add(match[1].trim());
                }
            }
        }
        return ids;
    });
    const unrecordedBookingRecords = computed<PropertyFinance[]>(() => {
        const recorded = recordedBookingIds.value;
        const bookings = bookingStore.bookings;
        const result: PropertyFinance[] = [];

        for (let i = 0; i < bookings.length; i++) {
            const b = bookings[i];
            if (!b || b.status === 'Unavailable') continue;

            const payout = Number(b.payout) || 0;
            if (payout <= 0) continue;

            const bookingId = b.bookingId?.trim();
            if (bookingId && recorded.has(bookingId)) continue;

            result.push({
                id: `dexie-${b.bookingId}`,
                bookingId: b.bookingId,
                propertyId: b.propertyId,
                type: 'income',
                category: 'Property Payout',
                amount: payout,
                date: normalizeDate(b.checkIn),
                notes: `${b.listing} - ${b.guestName}`,
            });
        }

        return result;
    });
    const unifiedPropertyFinances = computed<PropertyFinance[]>(() => [
        ...syncedSheetPropertyFinances.value,
        ...unrecordedBookingRecords.value,
    ]);
    const propertyMetrics = computed<Map<string, PropertyMonthlyMetrics>>(() =>
        computePropertyMetricsMap(
            unifiedPropertyFinances.value,
            selectedMonth.value,
            previousMonth.value
        )
    );

    function getPropertyFinancialMetrics(
        propertyId: PropertyId | 'all' | string = 'all',
        targetMonth?: string
    ): PropertyMonthlyMetrics {
        if (!targetMonth || targetMonth === selectedMonth.value) {
            return propertyMetrics.value.get(propertyId) ?? EMPTY_PROPERTY_METRICS;
        }
        const prevMonth = getPreviousMonthStr(targetMonth);
        return (
            computePropertyMetricsMap(unifiedPropertyFinances.value, targetMonth, prevMonth).get(
                propertyId
            ) ?? EMPTY_PROPERTY_METRICS
        );
    }
    function getAnnualRevenueAfterDraws(
        propertyId: PropertyId | 'all' | string = 'all',
        year: string = selectedMonth.value.slice(0, 4)
    ): number {
        const list = unifiedPropertyFinances.value;
        let grossTotal = 0;

        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (!item?.date) continue;
            if (propertyId !== 'all' && item.propertyId !== propertyId) continue;
            if (normalizeDate(item.date).slice(0, 4) !== year) continue;

            if (item.type === 'income' && !isPropertyDrawOrTransfer(item)) {
                grossTotal += Number(item.amount) || 0;
            }
        }

        return grossTotal - calculateTotalOwnerPayout(grossTotal);
    }
    async function addPropertyTransaction(payload: Omit<PropertyFinance, 'id'>): Promise<void> {
        const id = crypto.randomUUID();
        const cleanDate = normalizeDate(payload.date);
        const createdAt = new Date().toISOString();

        const item: PropertyFinance = {
            ...payload,
            id,
            date: cleanDate,
            createdAt,
        };

        await appendSheetRow(
            SPREADSHEET_ID,
            [id, item.propertyId, item.type, item.category, item.amount, cleanDate, item.notes],
            "'Property_Finances'!A1"
        );

        sheetPropertyFinances.value = [...sheetPropertyFinances.value, item];
        await db.propertyFinances.put(item);
    }
    async function updatePropertyTransaction(
        id: string,
        payload: Omit<PropertyFinance, 'id'>
    ): Promise<void> {
        if (id.startsWith('dexie-')) {
            throw new Error('Auto-populated Dexie booking records cannot be edited here.');
        }

        const existing = sheetPropertyFinances.value.find((i) => i.id === id);
        const cleanDate = normalizeDate(payload.date);
        const updatedRecord: PropertyFinance = {
            ...payload,
            id,
            date: cleanDate,
            createdAt: existing?.createdAt ?? payload.createdAt,
        };

        await updateSheetRowById(
            SPREADSHEET_ID,
            id,
            [
                id,
                updatedRecord.propertyId,
                updatedRecord.type,
                updatedRecord.category,
                updatedRecord.amount,
                cleanDate,
                updatedRecord.notes,
            ],
            'Property_Finances'
        );

        sheetPropertyFinances.value = sheetPropertyFinances.value.map((i) =>
            i.id === id ? updatedRecord : i
        );
        await db.propertyFinances.put(updatedRecord);
    }
    async function persistDexieBookingsToRemoteSheet(): Promise<number> {
        const unrecorded = [...unrecordedBookingRecords.value];
        if (unrecorded.length === 0) return 0;

        const newEntries: PropertyFinance[] = [];
        try {
            for (let i = 0; i < unrecorded.length; i++) {
                const record = unrecorded[i];
                if (!record) continue;

                const rowId = crypto.randomUUID();
                const taggedNotes = `[MHJ-BOOKING: ${record.bookingId}] ${record.notes}`;
                const createdAt = new Date().toISOString();

                await appendSheetRow(
                    SPREADSHEET_ID,
                    [
                        rowId,
                        record.propertyId,
                        record.type,
                        record.category,
                        record.amount,
                        record.date,
                        taggedNotes,
                    ],
                    "'Property_Finances'!A1"
                );

                newEntries.push({ ...record, id: rowId, notes: taggedNotes, createdAt });
            }
        } finally {
            if (newEntries.length > 0) {
                sheetPropertyFinances.value = [...sheetPropertyFinances.value, ...newEntries];
                await db.propertyFinances.bulkPut(newEntries);
            }
        }

        return newEntries.length;
    }

    return {
        unrecordedBookingRecords,
        unifiedPropertyFinances,
        filteredPropertyFinances,
        getPropertyFinancialMetrics,
        getAnnualRevenueAfterDraws,
        addPropertyTransaction,
        updatePropertyTransaction,
        persistDexieBookingsToRemoteSheet,
        allPropertyMetrics,
        allTimePropertyNet,
    };
}

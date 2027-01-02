import { computed, type Ref, type ShallowRef } from 'vue';
import { db } from '@/db';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import { useBookingStore } from '@/stores/useBookingStore';
import { normalizeDate } from '@/utils/date';
import {
    extractBookingIdFromNotes,
    getPreviousMonthStr,
    sortNewestFirst,
    calculateGrowthPct,
    calculatePropertyPayoutAmounts,
    calculateTotalOwnerPayout,
} from '@/utils/finance';
import type { Booking } from '@/types/booking';
import type { PropertyFinance, PropertyFinancialMetrics } from '@/types/finance';
import type { PropertyId } from '@/types/property';

interface MonthlyPropertyBucket {
    revenue: number;
    expenses: number;
    ownerDraws: number;
    ownerDrawEstimate: number;
    danhShareEstimate: number;
    citraShareEstimate: number;
}

const SPREADSHEET_ID = import.meta.env.VITE_FINANCE_SPREADSHEET_ID as string;
const EMPTY_BUCKET: MonthlyPropertyBucket = {
    revenue: 0,
    expenses: 0,
    ownerDraws: 0,
    ownerDrawEstimate: 0,
    danhShareEstimate: 0,
    citraShareEstimate: 0,
};
const EMPTY_PROPERTY_METRICS: PropertyFinancialMetrics = finalizeBucket(
    EMPTY_BUCKET,
    EMPTY_BUCKET,
    EMPTY_BUCKET
);

function getMonthKey(dateStr: string): string {
    if (dateStr.length >= 7 && dateStr[4] === '-') {
        return dateStr.slice(0, 7);
    }
    return normalizeDate(dateStr).slice(0, 7);
}
function createEmptyMonthlyBucket(): MonthlyPropertyBucket {
    return {
        revenue: 0,
        expenses: 0,
        ownerDraws: 0,
        ownerDrawEstimate: 0,
        danhShareEstimate: 0,
        citraShareEstimate: 0,
    };
}
function finalizeBucket(
    curr: MonthlyPropertyBucket,
    prev: MonthlyPropertyBucket,
    annual: MonthlyPropertyBucket
): PropertyFinancialMetrics {
    const revenueAfterDraws = curr.revenue - curr.ownerDrawEstimate;
    const prevRevenueAfterDraws = prev.revenue - prev.ownerDrawEstimate;
    const annualRevenueAfterDraws = annual.revenue - annual.ownerDrawEstimate;

    return {
        revenue: curr.revenue,
        expenses: curr.expenses,
        netProfit: curr.revenue - curr.expenses,
        ownerDraws: curr.ownerDraws,
        prevRevenue: prev.revenue,
        prevExpenses: prev.expenses,
        prevRevenueAfterDraws,
        revenueAfterDraws,
        netProfitAfterDraws: revenueAfterDraws - curr.expenses,
        danhShare: curr.danhShareEstimate,
        citraShare: curr.citraShareEstimate,
        revenueGrowthPct: calculateGrowthPct(curr.revenue, prev.revenue),
        revenueAfterDrawsGrowthPct: calculateGrowthPct(revenueAfterDraws, prevRevenueAfterDraws),
        expenseGrowthPct: calculateGrowthPct(curr.expenses, prev.expenses),
        annualRevenue: annual.revenue,
        annualRevenueAfterDraws,
        annualExpenses: annual.expenses,
        annualNetProfitAfterDraws: annualRevenueAfterDraws - annual.expenses,
    };
}
function isPropertyDrawOrTransfer(item: PropertyFinance): boolean {
    return (
        item.category === 'Owner Payout Outflow' ||
        item.category === 'Owner Payout' ||
        item.category === 'Mai House Jogja Share'
    );
}
function addToMonthlyBucket(
    bucket: MonthlyPropertyBucket,
    item: PropertyFinance,
    amount: number,
    isDraw: boolean
): void {
    if (item.category === 'Owner Payout Outflow') {
        bucket.ownerDraws += amount;
    } else if (!isDraw) {
        if (item.type === 'income') {
            const split = calculatePropertyPayoutAmounts(amount, item.propertyId);
            bucket.revenue += amount;
            bucket.ownerDrawEstimate += split.totalOwnerDraw;
            bucket.danhShareEstimate += split.danh;
            bucket.citraShareEstimate += split.citra;
        } else if (item.type === 'expense') {
            bucket.expenses += amount;
        }
    }
}

export function usePropertyFinance(
    sheetPropertyFinances: ShallowRef<PropertyFinance[]>,
    selectedMonth: Ref<string>,
    previousMonth: Ref<string>
) {
    const bookingStore = useBookingStore();
    const { appendSheetRow, appendSheetRows, updateSheetRowById } = useGoogleSheets();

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
    const syncedSheetData = computed<{ items: PropertyFinance[]; recordedIds: Set<string> }>(() => {
        const liveMap = bookingsById.value;
        const list = sheetPropertyFinances.value;
        const items: PropertyFinance[] = [];
        const recordedIds = new Set<string>();

        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (!item) continue;

            const taggedId = item.bookingId?.trim() || extractBookingIdFromNotes(item.notes);

            if (item.type === 'income' && taggedId) {
                recordedIds.add(taggedId);
                const liveBooking = liveMap.get(taggedId);
                if (liveBooking) {
                    if (liveBooking.status === 'Unavailable') continue;

                    items.push({
                        ...item,
                        bookingId: taggedId,
                        propertyId: liveBooking.propertyId,
                        amount: Number(liveBooking.payout) || 0,
                        date: normalizeDate(liveBooking.checkIn),
                    });
                    continue;
                }
            }

            items.push(item);
        }

        return { items, recordedIds };
    });
    const unrecordedBookingRecords = computed<PropertyFinance[]>(() => {
        const recorded = syncedSheetData.value.recordedIds;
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
        ...syncedSheetData.value.items,
        ...unrecordedBookingRecords.value,
    ]);
    const filteredPropertyFinances = computed<PropertyFinance[]>(() => {
        const activeCycle = selectedMonth.value;
        return unifiedPropertyFinances.value
            .filter((item) => item.date && getMonthKey(item.date) === activeCycle)
            .sort(sortNewestFirst);
    });
    const metricsByMonth = computed<Map<string, Map<string, MonthlyPropertyBucket>>>(() => {
        const byMonth = new Map<string, Map<string, MonthlyPropertyBucket>>();
        const list = unifiedPropertyFinances.value;

        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (!item?.date) continue;

            const monthKey = getMonthKey(item.date);
            let monthBuckets = byMonth.get(monthKey);
            if (!monthBuckets) {
                monthBuckets = new Map<string, MonthlyPropertyBucket>();
                monthBuckets.set('all', createEmptyMonthlyBucket());
                byMonth.set(monthKey, monthBuckets);
            }

            const propKey = item.propertyId || 'other';
            let propBucket = monthBuckets.get(propKey);
            if (!propBucket) {
                propBucket = createEmptyMonthlyBucket();
                monthBuckets.set(propKey, propBucket);
            }

            const allBucket = monthBuckets.get('all')!;
            const amount = Number(item.amount) || 0;
            const isDraw = isPropertyDrawOrTransfer(item);

            addToMonthlyBucket(allBucket, item, amount, isDraw);
            addToMonthlyBucket(propBucket, item, amount, isDraw);
        }

        return byMonth;
    });
    const annualBucketsByYear = computed<Map<string, Map<string, MonthlyPropertyBucket>>>(() => {
        const byYear = new Map<string, Map<string, MonthlyPropertyBucket>>();

        metricsByMonth.value.forEach((monthBuckets, monthKey) => {
            const yearKey = monthKey.slice(0, 4);
            let annualMap = byYear.get(yearKey);
            if (!annualMap) {
                annualMap = new Map<string, MonthlyPropertyBucket>();
                byYear.set(yearKey, annualMap);
            }

            monthBuckets.forEach((bucket, propKey) => {
                let annualBucket = annualMap.get(propKey);
                if (!annualBucket) {
                    annualBucket = createEmptyMonthlyBucket();
                    annualMap.set(propKey, annualBucket);
                }
                annualBucket.revenue += bucket.revenue;
                annualBucket.expenses += bucket.expenses;
                annualBucket.ownerDraws += bucket.ownerDraws;
                annualBucket.ownerDrawEstimate += bucket.ownerDrawEstimate;
                annualBucket.danhShareEstimate += bucket.danhShareEstimate;
                annualBucket.citraShareEstimate += bucket.citraShareEstimate;
            });
        });

        return byYear;
    });
    const propertyMetrics = computed<Map<string, PropertyFinancialMetrics>>(() => {
        const byMonth = metricsByMonth.value;
        const currMap = byMonth.get(selectedMonth.value);
        const prevMap = byMonth.get(previousMonth.value);
        const annualMap = annualBucketsByYear.value.get(selectedMonth.value.slice(0, 4));
        const result = new Map<string, PropertyFinancialMetrics>();

        const keys = new Set<string>([
            ...(currMap ? currMap.keys() : []),
            ...(prevMap ? prevMap.keys() : []),
            ...(annualMap ? annualMap.keys() : []),
        ]);

        keys.forEach((key) => {
            result.set(
                key,
                finalizeBucket(
                    currMap?.get(key) ?? EMPTY_BUCKET,
                    prevMap?.get(key) ?? EMPTY_BUCKET,
                    annualMap?.get(key) ?? EMPTY_BUCKET
                )
            );
        });

        return result;
    });
    const allPropertyMetrics = computed<PropertyFinancialMetrics>(() =>
        getPropertyFinancialMetrics('all')
    );
    const allTimePropertyTotals = computed<{ net: number; netAfterDraws: number }>(() => {
        const maxCycle = selectedMonth.value;
        const list = unifiedPropertyFinances.value;
        let grossRevenue = 0;
        let expenses = 0;
        let ownerDrawEstimate = 0;

        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (!item?.date) continue;
            if (getMonthKey(item.date) > maxCycle) continue;
            if (isPropertyDrawOrTransfer(item)) continue;

            const amount = Number(item.amount) || 0;
            if (item.type === 'income') {
                grossRevenue += amount;
                ownerDrawEstimate += calculateTotalOwnerPayout(amount, item.propertyId);
            } else if (item.type === 'expense') {
                expenses += amount;
            }
        }

        const revenueAfterDraws = grossRevenue - ownerDrawEstimate;
        return {
            net: grossRevenue - expenses,
            netAfterDraws: revenueAfterDraws - expenses,
        };
    });
    const allTimePropertyNet = computed<number>(() => allTimePropertyTotals.value.net);
    const allTimePropertyNetAfterDraws = computed<number>(
        () => allTimePropertyTotals.value.netAfterDraws
    );

    function getPropertyFinancialMetrics(
        propertyId: PropertyId | 'all' | string = 'all',
        targetMonth?: string
    ): PropertyFinancialMetrics {
        if (!targetMonth || targetMonth === selectedMonth.value) {
            return propertyMetrics.value.get(propertyId) ?? EMPTY_PROPERTY_METRICS;
        }

        const byMonth = metricsByMonth.value;
        const prevMonth = getPreviousMonthStr(targetMonth);
        const currBucket = byMonth.get(targetMonth)?.get(propertyId);
        const prevBucket = byMonth.get(prevMonth)?.get(propertyId);
        const annualBucket = annualBucketsByYear.value
            .get(targetMonth.slice(0, 4))
            ?.get(propertyId);

        if (!currBucket && !prevBucket && !annualBucket) {
            return EMPTY_PROPERTY_METRICS;
        }

        return finalizeBucket(
            currBucket ?? EMPTY_BUCKET,
            prevBucket ?? EMPTY_BUCKET,
            annualBucket ?? EMPTY_BUCKET
        );
    }
    function getAnnualRevenueAfterDraws(
        propertyId: PropertyId | 'all' | string = 'all',
        year: string = selectedMonth.value.slice(0, 4)
    ): number {
        return getPropertyFinancialMetrics(propertyId, `${year}-01`).annualRevenueAfterDraws;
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
            [
                id,
                item.propertyId,
                item.type,
                item.category,
                item.amount,
                cleanDate,
                item.notes,
                item.targetAccount || '',
            ],
            "'Property_Transactions'!A1"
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
            targetAccount: payload.targetAccount ?? existing?.targetAccount,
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
                updatedRecord.targetAccount || '',
            ],
            'Property_Transactions'
        );

        sheetPropertyFinances.value = sheetPropertyFinances.value.map((i) =>
            i.id === id ? updatedRecord : i
        );
        await db.propertyFinances.put(updatedRecord);
    }

    async function persistDexieBookingsToRemoteSheet(): Promise<number> {
        const unrecorded = [...unrecordedBookingRecords.value];
        if (unrecorded.length === 0) return 0;

        const rowsToAppend: (string | number)[][] = [];
        const newEntries: PropertyFinance[] = [];

        for (let i = 0; i < unrecorded.length; i++) {
            const record = unrecorded[i];
            if (!record) continue;

            const rowId = crypto.randomUUID();
            const taggedNotes = `[MHJ-BOOKING: ${record.bookingId}] ${record.notes}`;
            const createdAt = new Date().toISOString();

            rowsToAppend.push([
                rowId,
                record.propertyId,
                record.type,
                record.category,
                record.amount,
                record.date,
                taggedNotes,
                '',
            ]);
            newEntries.push({ ...record, id: rowId, notes: taggedNotes, createdAt });
        }

        if (rowsToAppend.length === 0) return 0;

        await appendSheetRows(SPREADSHEET_ID, rowsToAppend, "'Property_Transactions'!A1");
        sheetPropertyFinances.value = [...sheetPropertyFinances.value, ...newEntries];
        await db.propertyFinances.bulkPut(newEntries);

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
        allTimePropertyNetAfterDraws,
    };
}

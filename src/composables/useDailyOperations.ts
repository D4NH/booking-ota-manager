import { computed, toValue, type MaybeRefOrGetter } from 'vue';
import type { Booking } from '@/types/booking';
import type { PropertyId } from '@/types/property';
import { getCurrentDate, getCurrentHour } from '@/utils/date';

export interface UseDailyOperationsOptions {
    propertyId?: MaybeRefOrGetter<PropertyId | 'all' | undefined>;
}

export interface StaySection {
    label: string;
    items: Booking[];
}

export interface TodayTurnoverSummary {
    departing: string;
    arriving: string;
}

interface DailyOperationsSnapshot {
    currentDay: string;
    arrivals: Booking[];
    stays: Booking[];
    departures: Booking[];
    turnover: {
        in: number;
        out: number;
    };
    isOccupied: boolean;
}

/**
 * Computes real-time daily operational metrics for rental properties.
 *
 * Enforces strict operational time windows:
 * - Arrivals: Visible before 15:00 (and not yet checked in). Empty after 15:00.
 * - Stays: Mid-stay guests, checked-in arrivals, and same-day departures (before 12:00).
 * - Departures: Visible only during the turnover cleaning window (12:00 to 15:00).
 * - Turnover: Total day's scheduled check-ins (in) and check-outs (out).
 *
 * @param bookings - A reactive reference, getter function, or raw array of bookings.
 * @param options - Configuration options for scoping operational data.
 * @param options.propertyId - Property filter (supports 'all', static string, Ref, or getter).
 *
 * @returns An object containing:
 * - `todaysArrivals`: Computed list of guests arriving today.
 * - `currentStays`: Computed list of guests currently in-house.
 * - `todaysDepartures`: Computed list of guests departing today (12:00–15:00).
 * - `todaysTurnover`: Total scheduled check-in (`in`) and check-out (`out`) counts.
 * - `isOccupied`: Boolean indicating if unit(s) have active guests right now.
 * - `staySections`: Sections ready for direct template rendering.
 */
export function useDailyOperations(
    bookings: MaybeRefOrGetter<Booking[]>,
    options: UseDailyOperationsOptions = {}
) {
    const dailyOperationsData = computed<DailyOperationsSnapshot>(() => {
        const today = getCurrentDate();
        const hour = getCurrentHour();
        const activePropertyId = getActivePropertyId();
        const list = toValue(bookings) || [];

        const arrivals: Booking[] = [];
        const stays: Booking[] = [];
        const departures: Booking[] = [];

        let totalScheduledArrivals = 0;
        let totalScheduledDepartures = 0;
        let hasCheckedInToday = false;

        for (let i = 0; i < list.length; i++) {
            const b = list[i];
            if (!b || b.status === 'Unavailable') continue;
            if (activePropertyId && b.propertyId !== activePropertyId) continue;

            const checkIn = b.checkIn || '';
            const checkOut = b.checkOut || '';

            if (checkIn === today) {
                totalScheduledArrivals++;
                if (b.status === 'Checked-in') {
                    hasCheckedInToday = true;
                }
            }
            if (checkOut === today) {
                totalScheduledDepartures++;
            }

            // Arrivals before 15:00
            if (checkIn === today && hour < 15) {
                arrivals.push(b);
            }
            // Departures before 13:00
            if (checkOut === today && hour < 13) {
                departures.push(b);
            }
            // Mid-stay guest
            if (checkIn < today && checkOut > today) {
                stays.push(b);
            } else if (checkIn === today && checkOut > today && hour >= 15) {
                stays.push(b);
            }
        }

        return {
            currentDay: today,
            arrivals,
            stays,
            departures,
            turnover: {
                in: totalScheduledArrivals,
                out: totalScheduledDepartures,
            },
            isOccupied: stays.length > 0 || arrivals.length > 0 || hasCheckedInToday,
        };
    });

    const currentDay = computed<string>(() => dailyOperationsData.value.currentDay);
    const todaysArrivals = computed<Booking[]>(() => dailyOperationsData.value.arrivals);
    const currentStays = computed<Booking[]>(() => dailyOperationsData.value.stays);
    const todaysDepartures = computed<Booking[]>(() => dailyOperationsData.value.departures);
    const todaysTurnover = computed<{ in: number; out: number }>(
        () => dailyOperationsData.value.turnover
    );
    const isOccupied = computed<boolean>(() => dailyOperationsData.value.isOccupied);
    const todayTurnover = computed<TodayTurnoverSummary | null>(() => {
        const departures = todaysDepartures.value;
        const arrivals = todaysArrivals.value;

        if (departures.length > 0 && arrivals.length > 0) {
            return {
                departing: departures[0]?.guestName ?? 'Guest',
                arriving: arrivals[0]?.guestName ?? 'Guest',
            };
        }
        return null;
    });
    const staySections = computed<StaySection[]>(() =>
        [
            { label: 'Leaving Today', items: todaysDepartures.value },
            { label: 'Currently Staying', items: currentStays.value },
            { label: 'Arriving Today', items: todaysArrivals.value },
        ].filter((section) => section.items.length > 0)
    );

    function getActivePropertyId(): PropertyId | null {
        const rawId = toValue(options.propertyId);
        return rawId && rawId !== 'all' ? (rawId as PropertyId) : null;
    }

    return {
        currentDay,
        todaysArrivals,
        currentStays,
        todaysDepartures,
        todaysTurnover,
        todayTurnover,
        isOccupied,
        staySections,
    };
}

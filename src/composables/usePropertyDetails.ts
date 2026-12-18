import { computed, type MaybeRefOrGetter, toValue } from 'vue';
import { storeToRefs } from 'pinia';
import { useDailyOperations } from '@/composables/useDailyOperations';
import { useBookingStore } from '@/stores/useBookingStore';
import { usePropertyStore } from '@/stores/usePropertyStore';
import type { Booking } from '@/types/booking';
import type { Property, PropertyId } from '@/types/property';
import { getBookedPropertiesCount } from '@/utils/booking';
import { getCurrentDate } from '@/utils/date';

interface Options {
    includeUnavailable?: boolean;
}

interface UnitSummaryData {
    bookings: Booking[];
    revenue: number;
    nights: number;
    adr: number;
    occupancy: number;
    nextUpcoming: Booking | undefined;
}

/**
 * Resolves property details, aggregates single-pass annual financial metrics,
 * and manages live daily operations and lockbox access for a specific property or the entire portfolio.
 *
 * @param propertyIdSource - The target PropertyId, 'all' for portfolio-wide aggregation, or a reactive ref/getter.
 * @param options - Optional configuration parameters.
 * @param options.includeUnavailable - Whether to retain 'Unavailable' block entries in `unitBookings` (defaults to `false`).
 *
 * @returns An object containing:
 * - `selectedProperty`: Computed Property model matching `propertyIdSource` (undefined if 'all').
 * - `unitBookings`: Chronologically sorted (newest first) bookings scoped to the target property.
 * - `totalYearRevenue`: Gross revenue for the current calendar year.
 * - `totalNights`: Total nights booked for the current calendar year.
 * - `adr`: Average Daily Rate across booked nights for the current calendar year.
 * - `annualOccupancy`: Occupancy percentage (capped at 100%) based on 365 calendar days.
 * - `nextUpcoming`: First upcoming confirmed reservation after today's date.
 * - `isOccupied`: Top-level reactive boolean indicating current unit occupancy.
 * - `staySections`: Array of active operational stay buckets (Arriving Today, In-House, etc.).
 * - `currentDay`: Current formatted date key (YYYY-MM-DD).
 */
export function usePropertyDetails(
    propertyIdSource: MaybeRefOrGetter<PropertyId | 'all'>,
    options: Options = {}
) {
    const bookingStore = useBookingStore();
    const propertyStore = usePropertyStore();
    const { bookings } = storeToRefs(bookingStore);
    const { properties } = storeToRefs(propertyStore);

    const id = computed<PropertyId | 'all'>(() => toValue(propertyIdSource));
    const selectedProperty = computed<Property | undefined>(() =>
        id.value === 'all' ? undefined : properties.value.find((p) => p.id === id.value)
    );
    const unitData = computed<UnitSummaryData>(() => {
        const propId = id.value;
        const list = bookings.value;
        const today = getCurrentDate();
        const currentYearStr = today.slice(0, 4);
        const validBookings: Booking[] = [];

        let revenue = 0;
        let nights = 0;
        let nextUpcoming: Booking | undefined;

        for (let i = 0; i < list.length; i++) {
            const b = list[i];
            if (!b) continue;
            if (propId !== 'all' && b.propertyId !== propId) continue;

            const isUnavailable = b.status === 'Unavailable';
            if (!options.includeUnavailable && isUnavailable) continue;

            validBookings.push(b);

            if (!isUnavailable) {
                if (b.checkIn.startsWith(currentYearStr)) {
                    revenue += b.payout || 0;
                    nights += b.nights || 0;
                }
                if (b.checkIn > today && (!nextUpcoming || b.checkIn < nextUpcoming.checkIn)) {
                    nextUpcoming = b;
                }
            }
        }

        validBookings.sort((a, b) => b.checkIn.localeCompare(a.checkIn));

        const activeUnitsCount = propId === 'all' ? Math.max(1, getBookedPropertiesCount(list)) : 1;
        const adr = nights > 0 ? Math.round(revenue / nights) : 0;
        const occupancy = Math.min(100, Math.round((nights / (365 * activeUnitsCount)) * 100));

        return {
            bookings: validBookings,
            revenue,
            nights,
            adr,
            occupancy,
            nextUpcoming,
        };
    });

    const dailyOps = useDailyOperations(() => unitData.value.bookings);

    return {
        selectedProperty,
        unitBookings: computed<Booking[]>(() => unitData.value.bookings),
        totalYearRevenue: computed<number>(() => unitData.value.revenue),
        totalNights: computed<number>(() => unitData.value.nights),
        adr: computed<number>(() => unitData.value.adr),
        annualOccupancy: computed<number>(() => unitData.value.occupancy),
        nextUpcoming: computed<Booking | undefined>(() => unitData.value.nextUpcoming),
        isOccupied: dailyOps.isOccupied,
        staySections: dailyOps.staySections,
        todaysArrivals: dailyOps.todaysArrivals,
        todaysDepartures: dailyOps.todaysDepartures,
        todayTurnover: dailyOps.todayTurnover,
        dailyOps,
        currentDay: dailyOps.currentDay,
    };
}

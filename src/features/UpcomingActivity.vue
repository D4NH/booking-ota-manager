<script setup lang="ts">
import { computed } from 'vue';
import { CalendarCheck } from '@lucide/vue';
import { getPropertyStyle } from '@/config/properties';
import type { Booking } from '@/types/booking';
import { getCurrentDate } from '@/utils/date';
import { pluralize } from '@/utils/pluralize';

const { bookings, today = getCurrentDate() } = defineProps<{
    bookings: Booking[];
    today?: string;
}>();
const emit = defineEmits<{
    'select-booking': [booking: Booking];
}>();

const upcomingEvents = computed(() => {
    const maxDate = new Date(today);
    maxDate.setDate(maxDate.getDate() + 7);
    const maxDateStr = maxDate.toISOString().substring(0, 10);

    const events: Array<{
        type: 'arrival' | 'departure';
        date: string;
        booking: Booking;
        isToday: boolean;
    }> = [];

    bookings.forEach((b) => {
        if (b.status === 'Unavailable') return;
        // Arrivals
        if (b.checkIn >= today && b.checkIn <= maxDateStr) {
            events.push({
                type: 'arrival',
                date: b.checkIn,
                booking: b,
                isToday: b.checkIn === today,
            });
        }
        // Departures
        if (b.checkOut >= today && b.checkOut <= maxDateStr) {
            events.push({
                type: 'departure',
                date: b.checkOut,
                booking: b,
                isToday: b.checkOut === today,
            });
        }
    });

    return events.sort((a, b) => a.date.localeCompare(b.date)).slice(0, 5);
});
</script>

<template>
    <div
        class="flex flex-col justify-between rounded-md border border-mist-800 bg-zinc-900 p-5 shadow-md">
        <div class="flex items-center justify-between border-b border-mist-800 pb-3">
            <div>
                <h3 class="text-base font-semibold">Upcoming Activity</h3>
                <p class="text-xs text-mist-400">Scheduled arrivals & departures (Next 7 days)</p>
            </div>
            <RouterLink
                :to="{ name: 'bookings' }"
                class="text-xs font-semibold text-lime-400 transition hover:text-lime-300">
                View all &rarr;
            </RouterLink>
        </div>

        <!-- Activity Feed List -->
        <div class="mt-3 flex-1 space-y-2.5 overflow-y-auto">
            <div
                v-if="upcomingEvents.length === 0"
                class="flex h-36 flex-col items-center justify-center text-center text-xs text-mist-500">
                <CalendarCheck class="mb-2 text-xl text-mist-700" />
                <p>No arrivals or departures scheduled for the next 7 days.</p>
            </div>
            <!-- Event Rows -->
            <div
                v-for="(event, idx) in upcomingEvents"
                :key="idx"
                class="flex cursor-pointer items-center justify-between rounded-md border border-mist-800/60 bg-zinc-950/40 p-3 transition hover:bg-zinc-800/40"
                @click="emit('select-booking', event.booking)">
                <!-- Left: Badge & Guest Info -->
                <div class="flex min-w-0 items-center gap-3">
                    <!-- Event Tag -->
                    <span
                        :class="[
                            'shrink-0 rounded-md border px-2 py-1 text-[10px] font-semibold tracking-wider uppercase',
                            event.type === 'arrival'
                                ? event.isToday
                                    ? 'animate-pulse border-lime-500/30 bg-lime-500/20 text-lime-400'
                                    : 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300'
                                : 'border-rose-500/20 bg-rose-500/10 text-rose-300',
                        ]">
                        {{
                            event.isToday
                                ? event.type === 'arrival'
                                    ? 'In Today'
                                    : 'Out Today'
                                : event.type === 'arrival'
                                  ? 'Arrival'
                                  : 'Departure'
                        }}
                    </span>
                    <div class="truncate">
                        <div class="flex items-center gap-2">
                            <span class="truncate text-sm font-semibold">
                                {{ event.booking.guestName }}
                            </span>
                            <!-- Property Badge -->
                            <span
                                class="py-0.2 shrink-0 rounded px-1.5 text-[10px] font-semibold capitalize"
                                :class="getPropertyStyle(event.booking.propertyId)">
                                {{ event.booking.propertyId }}
                            </span>
                        </div>
                        <p class="mt-1 text-xs text-mist-400">
                            {{ event.date }} &bull; {{ pluralize(event.booking.nights, 'night') }}
                        </p>
                    </div>
                </div>

                <!-- Channel Pill -->
                <span
                    class="shrink-0 rounded bg-zinc-800/80 px-2 py-1 text-xs font-medium text-mist-300">
                    {{ event.booking.listing }}
                </span>
            </div>
        </div>
    </div>
</template>

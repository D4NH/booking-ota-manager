<script setup lang="ts">
import { computed } from 'vue';
import { PROPERTY_LIST } from '@/config/properties';
import type { Booking } from '@/types/booking';
import { getCurrentDate } from '@/utils/date';
import { pluralize } from '@/utils/pluralize';

const { bookings, today = getCurrentDate() } = defineProps<{
    bookings: Booking[];
    today?: string;
}>();

const propertyRack = computed(() =>
    PROPERTY_LIST.map((property) => {
        const propBookings = bookings.filter(
            (b) => b.propertyId === property.id && b.status !== 'Unavailable'
        );

        // 1. In-house guest today (checkIn <= today < checkOut)
        const currentStay = propBookings.find((b) => today >= b.checkIn && today < b.checkOut);

        // 2. Arriving today (checkIn === today)
        const arrivingToday = propBookings.find((b) => b.checkIn === today);

        // 3. Departing today (checkOut === today)
        const departingToday = propBookings.find((b) => b.checkOut === today);

        // 4. Next upcoming booking (if currently vacant)
        const nextUpcoming = propBookings
            .filter((b) => b.checkIn > today)
            .sort((a, b) => a.checkIn.localeCompare(b.checkIn))[0];

        // Determine Operational State
        let state: 'occupied' | 'turnover' | 'arriving' | 'vacant' = 'vacant';
        let statusLabel = 'Vacant';
        let statusBadgeClass = 'border-white/10 bg-zinc-800 text-zinc-300';
        let housekeeping = { label: 'Ready', class: 'text-zinc-400 bg-zinc-950' };

        if (arrivingToday && departingToday) {
            state = 'turnover';
            statusLabel = 'Same-day Turnover';
            statusBadgeClass = 'border-amber-500/40 bg-amber-500/15 text-amber-300';
            housekeeping = { label: 'Clean by 14:00', class: 'text-amber-300 bg-amber-500/10' };
        } else if (arrivingToday) {
            state = 'arriving';
            statusLabel = 'Check-in Today';
            statusBadgeClass = 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300';
            housekeeping = { label: 'Ready for Guest', class: 'text-cyan-300 bg-cyan-500/10' };
        } else if (currentStay) {
            state = 'occupied';
            statusLabel = 'Occupied';
            statusBadgeClass = 'border-lime-500/40 bg-lime-500/15 text-lime-400';
            housekeeping = { label: 'In House', class: 'text-lime-400 bg-lime-500/10' };
        }

        return {
            property,
            state,
            statusLabel,
            statusBadgeClass,
            housekeeping,
            currentStay,
            arrivingToday,
            departingToday,
            nextUpcoming,
        };
    })
);
</script>

<template>
    <div class="rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
        <div class="mb-4 flex items-center justify-between border-b border-white/10 pb-2.5">
            <div class="flex items-center gap-2">
                <h3 class="text-sm font-semibold tracking-wider uppercase">Live Property Rack</h3>
                <span class="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">
                    Real-time Availability
                </span>
            </div>
            <span class="text-xs text-zinc-500">Live for {{ today }}</span>
        </div>

        <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div
                v-for="item in propertyRack"
                :key="item.property.id"
                class="hover:border-white/20/50 flex flex-col justify-between rounded-md border border-white/10 bg-zinc-950/50 p-3.5 transition">
                <!-- Unit Name & Status Badge -->
                <div>
                    <div class="flex items-center justify-between gap-2">
                        <div class="flex items-center gap-2 truncate">
                            <span
                                class="h-2 w-2 shrink-0 rounded-full"
                                :class="[
                                    item.state === 'occupied'
                                        ? 'bg-lime-400'
                                        : item.state === 'turnover' || item.state === 'arriving'
                                          ? 'animate-pulse bg-amber-400'
                                          : 'bg-zinc-600',
                                ]" />
                            <h4 class="truncate text-sm font-semibold">
                                {{ item.property.name }}
                            </h4>
                        </div>

                        <span
                            :class="[
                                'shrink-0 rounded border px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase',
                                item.statusBadgeClass,
                            ]">
                            {{ item.statusLabel }}
                        </span>
                    </div>

                    <!-- Live Guest Info -->
                    <div class="mt-2.5 min-h-11">
                        <!-- Currently staying -->
                        <div
                            v-if="item.currentStay"
                            class="text-xs">
                            <p class="truncate font-semibold text-zinc-200">
                                {{ item.currentStay.guestName }}
                            </p>
                            <p class="mt-1 text-[11px] text-zinc-400">
                                Departs {{ item.currentStay.checkOut }} &bull; via
                                {{ item.currentStay.listing }}
                            </p>
                        </div>

                        <!-- Arriving Today -->
                        <div
                            v-else-if="item.arrivingToday"
                            class="text-xs">
                            <p class="truncate font-semibold text-cyan-300">
                                {{ item.arrivingToday.guestName }}
                            </p>
                            <p class="mt-1 text-[11px] text-zinc-400">
                                Arriving today &bull;
                                {{ pluralize(item.arrivingToday.nights, 'night') }}
                            </p>
                        </div>

                        <!-- Vacant but has next guest -->
                        <div
                            v-else-if="item.nextUpcoming"
                            class="text-xs text-zinc-400">
                            <p class="text-[11px] text-zinc-500 italic">Vacant now</p>
                            <p class="mt-1 truncate text-[11px] text-zinc-300">
                                Next: {{ item.nextUpcoming.checkIn }} ({{
                                    item.nextUpcoming.guestName
                                }})
                            </p>
                        </div>

                        <!-- Fully vacant -->
                        <div
                            v-else
                            class="py-1 text-xs text-zinc-500 italic">
                            No active or upcoming reservations
                        </div>
                    </div>
                </div>

                <!-- Housekeeping -->
                <div
                    class="mt-3 flex items-center justify-between border-t border-white/10 pt-2 text-[11px]">
                    <span class="text-zinc-500">Status:</span>
                    <span :class="['rounded px-1.5 py-0.5 font-medium', item.housekeeping.class]">
                        {{ item.housekeeping.label }}
                    </span>
                </div>
            </div>
        </div>
    </div>
</template>

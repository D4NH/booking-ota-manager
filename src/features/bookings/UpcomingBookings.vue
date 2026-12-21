<script setup lang="ts">
import { computed } from 'vue';
import { CalendarCheck, ListX } from '@lucide/vue';
import { getPropertyStyle } from '@/config/properties';
import { getStatusStyle } from '@/config/status';
import type { Booking } from '@/types/booking';
import { formatDate, getCurrentDate } from '@/utils/date';
import { formatIDR } from '@/utils/money';
import { pluralize } from '@/utils/pluralize';
import CardTitle from '@/components/CardTitle.vue';

interface MonthSection {
    key: string;
    label: string;
    items: Booking[];
}

interface Props {
    bookings: Booking[];
    showProperty?: boolean;
}

const { bookings, showProperty = true } = defineProps<Props>();
const emit = defineEmits<{
    'edit-booking': [booking: Booking];
}>();

const displaySections = computed<MonthSection[]>(() => {
    const today = getCurrentDate();
    const groups = new Map<string, Booking[]>();

    for (let i = 0; i < bookings.length; i++) {
        const b = bookings[i];
        if (!b || b.status === 'Unavailable' || !b.checkIn || b.checkIn < today) continue;

        const monthKey = b.checkIn.slice(0, 7);
        const existing = groups.get(monthKey);
        if (existing) {
            existing.push(b);
        } else {
            groups.set(monthKey, [b]);
        }
    }

    return Array.from(groups.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, items]) => {
            items.sort((a, b) => a.checkIn.localeCompare(b.checkIn));
            return {
                key,
                label: formatDate(key, { monthHeader: true }),
                items,
            };
        });
});
</script>

<template>
    <div class="flex h-full min-h-0 flex-col">
        <CardTitle class="shrink-0">
            <template #title>Upcoming Bookings</template>
            <template #subtitle>Next confirmed reservations across all units</template>
        </CardTitle>

        <div
            class="flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
            <div
                v-if="displaySections.length === 0"
                class="flex flex-1 flex-col items-center justify-center space-y-1 p-8 text-xs text-mist-400">
                <ListX :size="24" />
                <p>No upcoming reservations scheduled</p>
            </div>
            <template
                v-for="section in displaySections"
                v-else
                :key="section.key">
                <div class="mt-4 mb-3 first:mt-0">
                    <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                        {{ section.label }}
                    </h3>
                </div>
                <ol class="flex flex-col">
                    <li
                        v-for="(b, idx) in section.items"
                        :key="b.id || b.bookingId"
                        class="flex gap-3">
                        <div class="flex w-7 shrink-0 flex-col items-center">
                            <div
                                class="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-mist-800">
                                <CalendarCheck class="text-mist-300" />
                            </div>
                            <div
                                v-if="idx < section.items.length - 1"
                                class="my-1 w-px flex-1 bg-mist-700" />
                        </div>

                        <div
                            class="group -mx-1 mb-2 flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-md p-1 transition hover:bg-mist-800/40"
                            :class="{ 'mb-1': idx === section.items.length - 1 }"
                            @click="emit('edit-booking', b)">
                            <div class="min-w-0">
                                <div class="flex items-center gap-2">
                                    <span
                                        class="truncate text-sm font-medium transition group-hover:text-lime-400">
                                        {{ b.guestName }}
                                    </span>
                                    <span
                                        v-if="showProperty"
                                        class="shrink-0 rounded-sm px-1.5 py-0.5 text-xs font-medium capitalize"
                                        :class="getPropertyStyle(b.propertyId)">
                                        {{ b.propertyId }}
                                    </span>
                                </div>
                                <p class="mt-1 truncate text-[11px] text-mist-400">
                                    {{
                                        formatDate(b.checkIn, {
                                            shortWeekday: true,
                                            shortMonth: true,
                                            relativeDay: true,
                                        })
                                    }}
                                    &bull; {{ pluralize(b.nights, 'night') }}
                                    via
                                    <span class="font-medium text-mist-300">
                                        {{ b.listing }}
                                    </span>
                                </p>
                            </div>
                            <div class="shrink-0 text-right">
                                <span class="mr-0.5 block font-mono text-xs font-bold">
                                    {{ formatIDR(b.payout) }}
                                </span>
                                <span
                                    class="mt-1 inline-block text-xs"
                                    :class="getStatusStyle(b.status)">
                                    {{ b.status }}
                                </span>
                            </div>
                        </div>
                    </li>
                </ol>
            </template>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import {
    Bed,
    Construction,
    HouseArrowLeft,
    MapPinHouse,
    RulerDimensionLine,
    ShowerHead,
} from '@lucide/vue';
import { useDailyOperations } from '@/composables/useDailyOperations';
import { useMonthlyMetrics } from '@/composables/useMonthlyMetrics';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type { Booking } from '@/types/booking';
import type { Property } from '@/types/property';
import { formatDate, getCurrentDate, getCurrentMonth } from '@/utils/date';
import { formatIDR } from '@/utils/money';
import { pluralize } from '@/utils/pluralize';

import OccupiedTag from '@/components/OccupiedTag.vue';
import StatusBadge from '@/components/ui/StatusBadge.vue';

const {
    bookings,
    property,
    useDailyOps = false,
} = defineProps<{
    bookings: Booking[];
    property: Property;
    useDailyOps?: boolean;
}>();

const financeStore = useFinanceStore();
const { occupancyPercentage, totalBookingsCount } = useMonthlyMetrics(() => bookings, {
    propertyId: () => property.id,
});
const { staySections, isOccupied } = useDailyOperations(() => bookings, {
    propertyId: () => property.id,
});

const totalPayout = computed(
    () => financeStore.getPropertyFinancialMetrics(property.id, getCurrentMonth()).revenue
);
const nextUpcoming = computed(
    () =>
        bookings
            .filter((b) => b.checkIn > getCurrentDate() && b.status !== 'Unavailable')
            .sort((a, b) => a.checkIn.localeCompare(b.checkIn))[0]
);

function handleImageError(e: Event): void {
    (e.target as HTMLImageElement).src = '/images/placeholder.png';
}
</script>

<template>
    <RouterLink
        :to="{
            name: 'property-detail',
            params: { id: property.id },
        }"
        class="group relative flex cursor-pointer overflow-hidden rounded-md border border-white/10 bg-zinc-900 shadow-md transition-colors hover:border-white/20">
        <div class="flex min-w-0 flex-1 flex-col justify-between gap-4 p-4">
            <!-- Property Name & Location -->
            <div class="space-y-1">
                <h3 class="truncate text-sm font-medium">
                    {{ property.name }}
                </h3>
                <p
                    class="flex items-center gap-1 truncate text-xs leading-relaxed text-zinc-500"
                    :title="property.address">
                    <MapPinHouse class="shrink-0 text-zinc-500" />
                    <span class="truncate">{{ property.address }}</span>
                </p>
            </div>

            <!-- Daily Operations -->
            <div
                v-if="!property.available"
                class="my-6 flex flex-col items-center justify-center gap-1.5 text-xs text-zinc-500">
                <Construction :size="24" />
                <p class="text-zinc-400">Under Construction</p>
            </div>
            <div
                v-else-if="useDailyOps"
                class="mt-2">
                <div
                    v-if="staySections.length"
                    class="space-y-4">
                    <div
                        v-for="section in staySections"
                        :key="section.label">
                        <span
                            class="mb-1.5 flex items-center gap-1.5 text-xs font-semibold"
                            :class="
                                section.label === 'Arriving Today'
                                    ? 'text-lime-400'
                                    : 'text-amber-400'
                            ">
                            {{ section.label }}
                        </span>
                        <div
                            v-for="b in section.items"
                            :key="b.id || b.bookingId"
                            class="flex items-baseline justify-between gap-2">
                            <div class="flex min-w-0 flex-col items-start space-y-1">
                                <span class="w-full truncate text-sm font-semibold">
                                    {{ b.guestName }}
                                </span>
                                <span class="text-xs text-zinc-400">
                                    {{
                                        formatDate(b.checkIn, {
                                            shortWeekday: true,
                                            shortMonth: true,
                                        })
                                    }}
                                    &rarr;
                                    {{
                                        formatDate(b.checkOut, {
                                            shortWeekday: true,
                                            shortMonth: true,
                                        })
                                    }}
                                    &bull; {{ pluralize(b.nights, 'night') }}
                                </span>
                                <span class="text-xs font-medium text-zinc-500">
                                    via {{ b.listing }}
                                </span>
                            </div>
                            <div class="flex shrink-0 flex-col items-end space-y-1">
                                <span class="font-mono text-xs font-semibold text-nowrap">
                                    {{ formatIDR(b.payout) }}
                                </span>
                                <StatusBadge
                                    class="mt-1"
                                    :status="b.status" />
                            </div>
                        </div>
                    </div>
                </div>
                <div
                    v-else
                    class="my-6 flex flex-col items-center justify-center space-y-1 text-xs text-zinc-500">
                    <HouseArrowLeft :size="24" />
                    <p class="text-zinc-400">No active in-house guest</p>
                    <p
                        v-if="nextUpcoming"
                        class="">
                        Next:
                        {{
                            formatDate(nextUpcoming.checkIn, {
                                shortWeekday: true,
                                shortMonth: true,
                                relativeDay: true,
                            })
                        }}
                        - {{ nextUpcoming.guestName }}
                    </p>
                    <p v-else>Unit is vacant and ready for check-in</p>
                </div>
            </div>

            <div
                v-else
                class="mt-2 mb-4 grid grid-cols-3 divide-x divide-zinc-800 text-center">
                <div class="px-1">
                    <span class="block text-[10px] font-semibold text-zinc-500 uppercase">
                        Occupancy
                    </span>
                    <span class="font-mono text-xs font-semibold text-lime-400">
                        {{ occupancyPercentage }}%
                    </span>
                </div>
                <div class="px-1">
                    <span class="block text-[10px] font-semibold text-zinc-500 uppercase">
                        Revenue
                    </span>
                    <span class="font-mono text-xs font-semibold">
                        {{ formatIDR(totalPayout) }}
                    </span>
                </div>
                <div class="px-1">
                    <span class="block text-[10px] font-semibold text-zinc-500 uppercase">
                        Bookings
                    </span>
                    <span class="font-mono text-xs font-semibold text-zinc-200">
                        {{ totalBookingsCount }}
                    </span>
                </div>
            </div>

            <!-- House Specs & Price Footer -->
            <div class="mt-2 border-t border-zinc-800 pt-3">
                <div class="flex items-center justify-between">
                    <div class="flex items-center gap-2 text-xs font-medium text-zinc-400">
                        <span class="flex items-center gap-1.5">
                            <Bed
                                class="text-zinc-300"
                                :size="16" />
                            {{ property.bedrooms }} Bedrooms
                        </span>
                        <span class="text-zinc-700">&bull;</span>
                        <span class="flex items-center gap-1.5">
                            <ShowerHead
                                class="text-zinc-300"
                                :size="16" />
                            {{ pluralize(property.bathrooms, 'Bathroom') }}
                        </span>
                        <span class="text-zinc-700">&bull;</span>
                        <span class="flex items-center gap-1.5">
                            <RulerDimensionLine
                                class="text-zinc-300"
                                :size="16" />
                            {{ property.plotSize }} m²
                        </span>
                    </div>
                    <div class="flex items-end gap-1">
                        <span class="font-mono text-sm font-semibold text-zinc-300">
                            {{ formatIDR(property.price) }}
                        </span>
                        <span class="text-xs text-zinc-500"> / night</span>
                    </div>
                </div>
            </div>
        </div>

        <!-- Photo -->
        <div class="relative w-50 shrink-0 self-stretch overflow-hidden bg-zinc-950">
            <img
                :src="`/images/${property.id}.jpg`"
                :alt="property.name"
                class="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                loading="lazy"
                @error="handleImageError" />
        </div>

        <OccupiedTag
            v-if="property.available"
            class="pointer-events-none absolute top-4 right-4"
            :is-occupied="isOccupied" />
    </RouterLink>
</template>

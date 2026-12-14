<script setup lang="ts">
import { ref, computed, watchEffect } from 'vue';
import { storeToRefs } from 'pinia';
import { useWindowSize } from '@vueuse/core';
import {
    ArrowDown,
    ArrowUp,
    ChevronDown,
    Houses,
    TrendingDown,
    TrendingUp,
    LineDotLeftHorizontal,
} from '@lucide/vue';
import { useDailyOperations } from '@/composables/useDailyOperations';
import { useMonthlyMetrics } from '@/composables/useMonthlyMetrics';
import { useBookingStore } from '@/stores/useBookingStore';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { useModalStore } from '@/stores/useModalStore';
import { usePropertyStore } from '@/stores/usePropertyStore';
import type { Booking } from '@/types/booking';
import { formatIDR } from '@/utils/money';
import { getCurrentMonth, formatDate } from '@/utils/date';

import CardTitle from '@/components/CardTitle.vue';
import PageTitle from '@/components/PageTitle.vue';
import PropertyCard from '@/features/properties/PropertyCard.vue';
import RevenuePerformance from '@/features/dashboard/RevenuePerformance.vue';
import UpcomingBookings from '@/features/bookings/UpcomingBookings.vue';

const bookingStore = useBookingStore();
const { bookings } = storeToRefs(bookingStore);
const financeStore = useFinanceStore();
const modalStore = useModalStore();
const propertyStore = usePropertyStore();
const { sortedProperties } = storeToRefs(propertyStore);

const { todaysTurnover } = useDailyOperations(bookings);
const { occupiedNights, totalCapacityNights, occupancyPercentage, totalBookingsCount } =
    useMonthlyMetrics(bookings);
const { height } = useWindowSize();
const currentMonth = getCurrentMonth();

const isPropertiesExpanded = ref(false);

const monthlyFinance = computed(() =>
    financeStore.getPropertyFinancialMetrics('all', currentMonth)
);
const totalPayout = computed(() => monthlyFinance.value.revenue);
const revenueGrowthPercent = computed(() => Math.round(monthlyFinance.value.revenueGrowthPct ?? 0));
const visibleProperties = computed(() =>
    isPropertiesExpanded.value ? sortedProperties.value : sortedProperties.value.slice(0, 2)
);

watchEffect(() => {
    isPropertiesExpanded.value = height.value > 1031;
});

function handleEditBooking(booking: Booking): void {
    modalStore.openBookingModal({ booking });
}
</script>

<template>
    <div class="flex h-full flex-col gap-4 overflow-y-auto p-4">
        <PageTitle class="shrink-0">
            <template #title> Dashboard </template>
            <template #subtitle>
                Live operational activity for
                <span class="font-semibold">
                    {{ formatDate(getCurrentMonth(), { monthHeader: true }) }}
                </span>
            </template>
        </PageTitle>

        <!-- Monthly Summary -->
        <div class="grid shrink-0 grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                    Monthly Revenue
                </h3>
                <p class="font-mono text-lg font-extrabold text-mist-200">
                    {{ formatIDR(totalPayout) }}
                </p>
                <p class="flex items-center gap-1 text-xs">
                    <span
                        class="inline-flex items-center gap-1 font-medium"
                        :class="
                            revenueGrowthPercent > 0
                                ? 'text-emerald-400'
                                : revenueGrowthPercent < 0
                                  ? 'text-rose-400'
                                  : 'text-mist-400'
                        ">
                        <component
                            :is="
                                revenueGrowthPercent > 0
                                    ? TrendingUp
                                    : revenueGrowthPercent < 0
                                      ? TrendingDown
                                      : LineDotLeftHorizontal
                            " />
                        {{ Math.abs(revenueGrowthPercent) }}%
                    </span>
                    <span class="text-mist-500">vs last month</span>
                </p>
            </div>
            <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                    Occupancy Rate
                </h3>
                <p class="flex items-center gap-1 font-mono text-lg font-extrabold text-lime-400">
                    <span>
                        {{ occupancyPercentage }}
                    </span>
                    <span>%</span>
                </p>
                <p class="text-xs text-mist-500">
                    {{ occupiedNights }} / {{ totalCapacityNights }} nights booked
                </p>
            </div>
            <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                    Monthly Bookings
                </h3>
                <p class="font-mono text-lg font-extrabold text-mist-200">
                    {{ totalBookingsCount }}
                </p>
                <p class="text-xs text-mist-500">Active bookings</p>
            </div>
            <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                    Today's Turnover
                </h3>
                <p class="flex gap-3 text-lg font-extrabold">
                    <span class="flex items-center gap-1 text-lime-400">
                        <ArrowDown />
                        <span class="font-mono">{{ todaysTurnover.in }}</span>
                        In
                    </span>
                    <span class="flex items-center gap-1 text-amber-400">
                        <ArrowUp />
                        <span class="font-mono">{{ todaysTurnover.out }}</span>
                        Out
                    </span>
                </p>
                <p class="text-xs text-mist-500">Scheduled for today</p>
            </div>
        </div>

        <!-- Recent Bookings & Revenue Performance -->
        <div class="grid shrink-0 grid-cols-1 gap-4 xl:grid-cols-2">
            <div class="relative min-h-0">
                <UpcomingBookings
                    class="xl:absolute xl:inset-0"
                    :bookings="bookings"
                    @edit-booking="handleEditBooking" />
            </div>

            <RevenuePerformance :bookings="bookings" />
        </div>

        <!-- Properties -->
        <div class="flex flex-1 flex-col">
            <div class="flex shrink-0 items-center justify-between">
                <CardTitle>
                    <template #title>Properties</template>
                    <template #subtitle> Operational status and unit specifications </template>
                </CardTitle>
                <button
                    v-if="sortedProperties.length > 2"
                    type="button"
                    class="flex cursor-pointer items-center gap-1.5 rounded-md border border-mist-800 bg-mist-950/50 py-2 pr-1.5 pl-3 text-xs text-mist-200 shadow-sm transition-colors hover:border-mist-700"
                    @click="isPropertiesExpanded = !isPropertiesExpanded">
                    <span>
                        {{
                            isPropertiesExpanded
                                ? 'Show Less'
                                : `Show All (${sortedProperties.length})`
                        }}
                    </span>
                    <ChevronDown
                        class="text-xs transition-transform duration-200"
                        :class="{ 'rotate-180': isPropertiesExpanded }" />
                </button>
            </div>

            <div
                v-if="sortedProperties.length === 0"
                class="flex min-h-48 flex-1 flex-col items-center justify-center space-y-1 rounded-md border border-mist-800 p-8 text-xs text-mist-400 shadow-md">
                <Houses :size="24" />
                <p>No properties registered</p>
            </div>

            <div
                v-else
                class="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <PropertyCard
                    v-for="property in visibleProperties"
                    :key="property.id"
                    :property="property"
                    :bookings="bookings"
                    :use-daily-ops="true" />
            </div>
        </div>
    </div>
</template>

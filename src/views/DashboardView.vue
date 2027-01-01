<script setup lang="ts">
import { ref, computed, watchEffect } from 'vue';
import { storeToRefs } from 'pinia';
import { useWindowSize } from '@vueuse/core';
import { ArrowDown, ArrowUp, ChevronDown, Houses } from '@lucide/vue';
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
import GrowthBadge from '@/components/GrowthBadge.vue';
import MetricCard from '@/components/MetricCard.vue';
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
        <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <MetricCard
                label="Monthly Revenue"
                :value="formatIDR(totalPayout)">
                <template #subtitle>
                    <GrowthBadge :value="revenueGrowthPercent" />
                    <span>vs last month</span>
                </template>
            </MetricCard>

            <MetricCard
                label="Occupancy Rate"
                :subtitle="`${occupiedNights} / ${totalCapacityNights} nights booked`">
                <template #value>
                    <p
                        class="flex items-center gap-1 font-mono text-lg font-extrabold text-lime-400">
                        <span>
                            {{ occupancyPercentage }}
                        </span>
                        <span> %</span>
                    </p>
                </template>
            </MetricCard>

            <MetricCard
                label="Monthly Bookings"
                :value="totalBookingsCount"
                value-class="text-zinc-200"
                subtitle="Active bookings" />

            <MetricCard
                label="Today's Turnover"
                subtitle="Scheduled for today">
                <template #value>
                    <p class="flex gap-3 text-lg font-extrabold">
                        <span class="flex items-center gap-1 text-lime-400">
                            <ArrowDown class="-mr-0.5" />
                            <span class="font-mono">{{ todaysTurnover.in }}</span>
                            In
                        </span>
                        <span class="flex items-center gap-1 text-amber-400">
                            <ArrowUp class="-mr-0.5" />
                            <span class="font-mono">{{ todaysTurnover.out }}</span>
                            Out
                        </span>
                    </p>
                </template>
            </MetricCard>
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
                    class="flex cursor-pointer items-center gap-1.5 rounded-md border border-white/10 bg-zinc-950/50 py-2 pr-1.5 pl-3 text-xs text-zinc-200 shadow-sm transition-colors hover:border-white/20"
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
                class="flex min-h-48 flex-1 flex-col items-center justify-center gap-1 rounded-md border border-white/10 p-8 text-xs text-zinc-400 shadow-md">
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

<script setup lang="ts">
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import { House, ChevronDown, Plus } from '@lucide/vue';
import { usePropertyDetails } from '@/composables/usePropertyDetails';
import { useBookingStore } from '@/stores/useBookingStore';
import { useModalStore } from '@/stores/useModalStore';
import { usePropertyStore } from '@/stores/usePropertyStore';
import type { Property } from '@/types/property';
import {
    getWeeklyComparison,
    getMonthlyComparison,
    type WeeklyData,
    type MonthlyData,
} from '@/utils/revenue';

import AppButton from '@/components/ui/AppButton.vue';
import CardTitle from '@/components/CardTitle.vue';
import PageTitle from '@/components/PageTitle.vue';
import ChannelDistribution from '@/features/properties/ChannelDistribution.vue';
import PortfolioMetrics from '@/features/properties/PortfolioMetrics.vue';
import PropertyCard from '@/features/properties/PropertyCard.vue';
import PropertyPerformance from '@/features/properties/PropertyPerformance.vue';
import MonthlyEarnings from '@/features/properties/MonthlyEarnings.vue';
import AnnualRevenue from '@/features/properties/AnnualRevenue.vue';

const bookingStore = useBookingStore();
const { bookings } = storeToRefs(bookingStore);
const modalStore = useModalStore();
const propertyStore = usePropertyStore();
const { sortedProperties } = storeToRefs(propertyStore);

const { totalYearRevenue } = usePropertyDetails(() => 'all');

const isPropertiesExpanded = ref<boolean>(false);

const visibleProperties = computed<Property[]>(() =>
    isPropertiesExpanded.value ? sortedProperties.value : sortedProperties.value.slice(0, 2)
);
const weeklyEarningsData = computed<WeeklyData>(() => getWeeklyComparison(bookings.value, 'all'));
const monthlyEarningsData = computed<MonthlyData>(() =>
    getMonthlyComparison(bookings.value, 'all')
);

function handleAddProperty(): void {
    modalStore.openPropertyModal();
}
</script>

<template>
    <div class="h-full space-y-4 overflow-y-auto p-4">
        <PageTitle>
            <template #title>Property Management</template>
            <template #subtitle>
                Portfolio performance, listing settings and unit comparisons
            </template>
        </PageTitle>

        <PortfolioMetrics
            :bookings="bookings"
            :properties="sortedProperties" />

        <div class="flex shrink-0 flex-col">
            <div class="flex items-center justify-between">
                <CardTitle>
                    <template #title>Properties</template>
                    <template #subtitle> Operational status and unit specifications </template>
                </CardTitle>

                <div class="flex items-center gap-2">
                    <button
                        v-if="sortedProperties.length > 2"
                        type="button"
                        class="flex cursor-pointer items-center gap-1.5 rounded-md border border-mist-800 bg-mist-950/50 py-2 pr-1.5 pl-3 text-xs text-mist-300 shadow-sm transition-colors hover:border-mist-700 hover:text-mist-100"
                        @click="isPropertiesExpanded = !isPropertiesExpanded">
                        <span>
                            {{
                                isPropertiesExpanded
                                    ? 'Show Less'
                                    : `Show All (${sortedProperties.length})`
                            }}
                        </span>
                        <ChevronDown
                            class="transition-transform duration-200"
                            :class="{ 'rotate-180': isPropertiesExpanded }" />
                    </button>

                    <AppButton
                        label="Add Property"
                        @click="handleAddProperty">
                        <template #icon>
                            <Plus />
                        </template>
                    </AppButton>
                </div>
            </div>

            <div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <div
                    v-if="sortedProperties.length === 0"
                    class="col-span-full flex flex-1 flex-col items-center justify-center rounded-md border border-mist-800 p-8 text-xs text-mist-400 shadow-md">
                    <House :size="24" />
                    <p class="mt-2">No properties registered</p>
                </div>
                <PropertyCard
                    v-for="property in visibleProperties"
                    :key="property.id"
                    :property="property"
                    :bookings="bookings"
                    :use-daily-ops="true" />
            </div>
        </div>

        <div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <MonthlyEarnings
                :weekly-data="weeklyEarningsData"
                :monthly-data="monthlyEarningsData" />

            <ChannelDistribution :bookings="bookings" />
        </div>

        <div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
            <AnnualRevenue
                class="h-98.25 xl:h-full"
                :bookings="bookings"
                :total-revenue="totalYearRevenue" />

            <PropertyPerformance
                :bookings="bookings"
                :properties="sortedProperties" />
        </div>
    </div>
</template>

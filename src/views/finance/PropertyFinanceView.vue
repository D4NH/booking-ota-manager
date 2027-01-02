<script setup lang="ts">
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { useRoute, useRouter } from 'vue-router';
import { usePropertyStore } from '@/stores/usePropertyStore';
import type { PropertyId } from '@/types/property';

import MonthSelector from '@/components/MonthSelector.vue';
import PropertySelector from '@/components/PropertySelector.vue';
import FinancePropertyMetrics from '@/features/finance/PropertyMetrics.vue';
import FinancePropertyTable from '@/features/finance/PropertyTable.vue';
import FinancePropertyBreakdown from '@/features/finance/PropertyBreakdown.vue';
import PropertyCashFlow from '@/features/finance/PropertyCashFlow.vue';
import PropertyPayoutSplitChart from '@/features/finance/PropertyPayoutSplitChart.vue';

const route = useRoute();
const router = useRouter();
const propertyStore = usePropertyStore();
const { sortedProperties } = storeToRefs(propertyStore);

const selectedProperty = computed<PropertyId | 'all'>(() => {
    const queryProp = String(route.query.property || '').toLowerCase();
    const match = sortedProperties.value.find((p) => p.id === queryProp);
    return match ? match.id : 'all';
});

function handlePropertyChange(propId: PropertyId | 'all'): void {
    router.replace({
        query: {
            ...route.query,
            property: propId === 'all' ? undefined : propId,
        },
    });
}
</script>

<template>
    <div class="-mt-4 flex flex-1 flex-col gap-4">
        <div
            class="sticky -top-4 z-20 -mx-4 flex items-center justify-between bg-zinc-900/25 px-4 py-2.5 backdrop-blur-lg">
            <PropertySelector
                :model-value="selectedProperty"
                @update:model-value="handlePropertyChange" />
            <MonthSelector />
        </div>

        <FinancePropertyMetrics
            :key="`metrics-${selectedProperty}`"
            class="-mt-2 shrink-0"
            :property-id="selectedProperty" />

        <div class="grid grid-cols-1 gap-4 xl:h-105 xl:grid-cols-3">
            <FinancePropertyBreakdown
                :key="`breakdown-${selectedProperty}`"
                :property-id="selectedProperty" />
            <PropertyPayoutSplitChart
                :key="`payout-split-${selectedProperty}`"
                :property-id="selectedProperty" />
            <PropertyCashFlow
                :key="`cashflow-${selectedProperty}`"
                :property-id="selectedProperty" />
        </div>

        <FinancePropertyTable
            :key="`table-${selectedProperty}`"
            :property-id="selectedProperty"
            class="min-h-64 flex-1" />
    </div>
</template>

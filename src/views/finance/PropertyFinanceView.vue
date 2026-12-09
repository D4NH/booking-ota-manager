<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { PROPERTY_LIST } from '@/config/properties';
import type { PropertyId } from '@/types/property';

import MonthSelector from '@/components/MonthSelector.vue';
import FinancePropertyMetrics from '@/features/finance/PropertyMetrics.vue';
import FinancePropertyTable from '@/features/finance/PropertyTable.vue';
import FinancePropertyBreakdown from '@/features/finance/PropertyBreakdown.vue';
import PropertyCashFlow from '@/features/finance/PropertyCashFlow.vue';

interface PropertyTabOption {
    id: PropertyId | 'all';
    label: string;
}

const PROPERTY_TABS: readonly PropertyTabOption[] = [
    { id: 'all', label: 'All' },
    ...PROPERTY_LIST.map((p) => ({
        id: p.id,
        label: p.name.replace(/^Mai House (?:Jogja|Bali) - /, ''),
    })),
] as const;

const route = useRoute();
const router = useRouter();

const selectedProperty = computed<PropertyId | 'all'>(() => {
    const queryProp = String(route.query.property || '').toLowerCase();
    const match = PROPERTY_TABS.find((t) => t.id === queryProp);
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
            class="sticky -top-4 z-20 -mx-4 flex items-center justify-between bg-mist-900/25 px-4 py-2.5 backdrop-blur-lg">
            <div
                class="flex items-center overflow-x-auto rounded-md border border-mist-800 bg-mist-950/50 p-0.5 text-xs select-none">
                <button
                    v-for="tab in PROPERTY_TABS"
                    :key="tab.id"
                    type="button"
                    class="flex cursor-pointer items-center gap-1.5 rounded-xs px-3 py-1.5 font-semibold transition"
                    :class="[
                        selectedProperty === tab.id
                            ? 'border border-mist-700/80 bg-mist-800 text-lime-400 shadow-sm'
                            : 'border border-transparent text-mist-400 hover:text-mist-200',
                    ]"
                    @click="handlePropertyChange(tab.id)">
                    <span>{{ tab.label }}</span>
                </button>
            </div>
            <MonthSelector />
        </div>

        <FinancePropertyMetrics
            :key="`metrics-${selectedProperty}`"
            class="-mt-2 shrink-0"
            :property-id="selectedProperty" />

        <div class="grid grid-cols-1 gap-4 xl:h-105 xl:grid-cols-2">
            <FinancePropertyBreakdown
                :key="`breakdown-${selectedProperty}`"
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

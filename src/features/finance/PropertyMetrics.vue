<script setup lang="ts">
import { computed, type Component } from 'vue';
import { Minus, Plus, LineDotLeftHorizontal } from '@lucide/vue';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type { PropertyFinancialMetrics } from '@/types/finance';
import type { PropertyId } from '@/types/property';
import { formatIDR } from '@/utils/money';

import GrowthBadge from '@/components/GrowthBadge.vue';

interface Props {
    propertyId?: PropertyId | 'all';
}

const { propertyId = 'all' } = defineProps<Props>();

const financeStore = useFinanceStore();

const metrics = computed<PropertyFinancialMetrics>(() =>
    financeStore.getPropertyFinancialMetrics(propertyId)
);
const growthState = computed<{ icon: Component; className: string }>(() => {
    const pct = metrics.value.revenueAfterDraws;

    if (pct === null || pct === 0) {
        return { icon: LineDotLeftHorizontal, className: 'text-mist-400' };
    }
    if (pct > 0) {
        return { icon: Plus, className: 'text-emerald-400' };
    }
    return { icon: Minus, className: 'text-rose-400' };
});
const growthIcon = computed(() => growthState.value.icon);
const growthClass = computed(() => growthState.value.className);
</script>

<template>
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
            <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">Earnings</h3>
            <p class="font-mono text-lg font-extrabold text-mist-200">
                {{ formatIDR(metrics.revenueAfterDraws) }}
            </p>
            <p class="flex items-center gap-1 text-xs">
                <GrowthBadge :value="metrics.revenueAfterDrawsGrowthPct" />
                <span class="text-mist-500">vs last month</span>
            </p>
        </div>

        <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
            <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">Expenses</h3>
            <p class="font-mono text-lg font-extrabold text-mist-200">
                {{ formatIDR(metrics.expenses) }}
            </p>
            <p class="flex items-center gap-1 text-xs">
                <GrowthBadge
                    :value="metrics.expenseGrowthPct"
                    invert
                    invert-arrows />
                <span class="text-mist-500">vs last month</span>
            </p>
        </div>

        <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
            <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">Net Profit</h3>
            <p class="font-mono text-lg font-extrabold text-mist-200">
                {{ formatIDR(metrics.netProfitAfterDraws) }}
            </p>
            <p class="text-xs text-mist-500">Operating margin</p>
        </div>

        <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
            <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                Annual Run-Rate
            </h3>
            <p class="font-mono text-lg font-extrabold text-mist-200">
                {{ formatIDR(metrics.annualRevenueAfterDraws) }}
            </p>
            <p class="flex items-center gap-1 text-xs">
                <span
                    class="flex items-center gap-0.5 font-medium"
                    :class="growthClass">
                    <component
                        :is="growthIcon"
                        class="-ml-0.5"
                        :size="9"
                        :stroke-width="3" />
                    {{ formatIDR(Math.abs(metrics.revenueAfterDraws)) }}
                </span>
                <span class="text-mist-500">this cycle</span>
            </p>
        </div>
    </div>
</template>

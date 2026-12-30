<script setup lang="ts">
import { computed } from 'vue';
import { useAnimatedNumber } from '@/composables/useAnimatedNumber';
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
const growthState = computed<{ className: string }>(() => {
    const pct = metrics.value.revenueAfterDraws;

    if (pct > 0) {
        return { className: 'text-emerald-400' };
    }
    return { className: 'text-rose-400' };
});
const growthClass = computed(() => growthState.value.className);

const animatedRevenueAfterDraws = useAnimatedNumber(() => metrics.value.revenueAfterDraws, {
    cacheKey: 'revenue',
});
</script>

<template>
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div
            class="flex flex-col justify-center gap-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
            <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">Earnings</h3>
            <p class="font-mono text-lg font-extrabold text-zinc-200">
                {{ formatIDR(animatedRevenueAfterDraws) }}
            </p>
            <p class="flex items-center gap-1 text-xs">
                <GrowthBadge :value="metrics.revenueAfterDrawsGrowthPct" />
                <span class="text-zinc-500">vs last month</span>
            </p>
        </div>

        <div
            class="flex flex-col justify-center gap-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
            <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">Expenses</h3>
            <p class="font-mono text-lg font-extrabold text-zinc-200">
                {{ formatIDR(metrics.expenses) }}
            </p>
            <p class="flex items-center gap-1 text-xs">
                <GrowthBadge
                    :value="metrics.expenseGrowthPct"
                    invert
                    invert-arrows />
                <span class="text-zinc-500">vs last month</span>
            </p>
        </div>

        <div
            class="flex flex-col justify-center gap-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
            <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">Net Profit</h3>
            <div class="flex gap-1 font-mono text-lg font-extrabold">
                <span
                    v-if="metrics.netProfitAfterDraws < 0"
                    class="text-rose-400">
                    -
                </span>
                <span class="text-zinc-200">
                    {{ formatIDR(Math.abs(metrics.netProfitAfterDraws)) }}
                </span>
            </div>
            <p class="text-xs text-zinc-500">Operating margin</p>
        </div>

        <div
            class="flex flex-col justify-center gap-1 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
            <h3 class="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                Annual Run-Rate
            </h3>
            <p class="font-mono text-lg font-extrabold text-zinc-200">
                {{ formatIDR(metrics.annualRevenueAfterDraws) }}
            </p>
            <p class="flex items-center gap-1 text-xs">
                <span
                    class="flex items-center gap-1 font-medium"
                    :class="growthClass">
                    {{ metrics.revenueAfterDraws > 0 ? '+' : '-' }}
                    {{ formatIDR(Math.abs(metrics.revenueAfterDraws)) }}
                </span>
                <span class="text-zinc-500">this cycle</span>
            </p>
        </div>
    </div>
</template>

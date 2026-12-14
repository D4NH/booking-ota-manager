<script setup lang="ts">
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { TrendingDown, TrendingUp, LineDotLeftHorizontal } from '@lucide/vue';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type { PropertyMonthlyMetrics } from '@/types/finance';
import type { PropertyId } from '@/types/property';
import { formatIDR } from '@/utils/money';

interface Props {
    propertyId?: PropertyId | 'all';
}

const { propertyId = 'all' } = defineProps<Props>();

const financeStore = useFinanceStore();
const { selectedMonth } = storeToRefs(financeStore);

const metrics = computed<PropertyMonthlyMetrics>(() =>
    financeStore.getPropertyFinancialMetrics(propertyId)
);
const annualRevenueAfterDraws = computed<number>(() =>
    financeStore.getAnnualRevenueAfterDraws(propertyId, selectedMonth.value.slice(0, 4))
);
</script>

<template>
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
            <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">Earnings</h3>
            <p class="font-mono text-lg font-extrabold text-mist-200">
                {{ formatIDR(metrics.revenueAfterDraws) }}
            </p>
            <p class="flex items-center gap-1 text-xs">
                <span
                    v-if="metrics.revenueAfterDrawsGrowthPct !== null"
                    class="inline-flex items-center gap-1 font-medium"
                    :class="
                        metrics.revenueAfterDrawsGrowthPct > 0
                            ? 'text-emerald-400'
                            : metrics.revenueAfterDrawsGrowthPct < 0
                              ? 'text-rose-400'
                              : 'text-mist-400'
                    ">
                    <component
                        :is="
                            metrics.revenueAfterDrawsGrowthPct > 0
                                ? TrendingUp
                                : metrics.revenueAfterDrawsGrowthPct < 0
                                  ? TrendingDown
                                  : LineDotLeftHorizontal
                        " />
                    {{ Math.abs(metrics.revenueAfterDrawsGrowthPct) }}%
                </span>
                <span
                    v-else
                    class="inline-flex items-center gap-1 font-medium text-mist-400">
                    <LineDotLeftHorizontal /> 0%
                </span>
                <span class="text-mist-500">vs last month</span>
            </p>
        </div>

        <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
            <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">Expenses</h3>
            <p class="font-mono text-lg font-extrabold text-mist-200">
                {{ formatIDR(metrics.expenses) }}
            </p>
            <p class="flex items-center gap-1 text-xs">
                <span
                    v-if="metrics.expenseGrowthPct !== null"
                    class="inline-flex items-center gap-1 font-medium"
                    :class="
                        metrics.expenseGrowthPct > 0
                            ? 'text-rose-400'
                            : metrics.expenseGrowthPct < 0
                              ? 'text-emerald-400'
                              : 'text-mist-400'
                    ">
                    <component
                        :is="
                            metrics.expenseGrowthPct > 0
                                ? TrendingUp
                                : metrics.expenseGrowthPct < 0
                                  ? TrendingDown
                                  : LineDotLeftHorizontal
                        " />
                    {{ Math.abs(metrics.expenseGrowthPct) }}%
                </span>
                <span
                    v-else
                    class="inline-flex items-center gap-1 font-medium text-mist-400">
                    <LineDotLeftHorizontal /> 0%
                </span>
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
                {{ formatIDR(annualRevenueAfterDraws) }}
            </p>
            <p class="flex items-center gap-1 text-xs">
                <span
                    class="font-medium"
                    :class="
                        metrics.revenueAfterDraws > 0
                            ? 'text-emerald-400'
                            : metrics.revenueAfterDraws < 0
                              ? 'text-rose-400'
                              : 'text-mist-400'
                    ">
                    {{
                        metrics.revenueAfterDraws > 0
                            ? '+'
                            : metrics.revenueAfterDraws < 0
                              ? '-'
                              : ''
                    }}
                    {{ formatIDR(Math.abs(metrics.revenueAfterDraws)) }}
                </span>
                <span class="text-mist-500">this cycle</span>
            </p>
        </div>
    </div>
</template>

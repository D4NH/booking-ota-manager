<script setup lang="ts">
import { computed } from 'vue';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type { PropertyFinancialMetrics } from '@/types/finance';
import type { PropertyId } from '@/types/property';
import { formatIDR } from '@/utils/money';

import GrowthBadge from '@/components/GrowthBadge.vue';
import MetricCard from '@/components/MetricCard.vue';

interface Props {
    propertyId?: PropertyId | 'all';
}

const { propertyId = 'all' } = defineProps<Props>();

const financeStore = useFinanceStore();

const metrics = computed<PropertyFinancialMetrics>(() =>
    financeStore.getPropertyFinancialMetrics(propertyId)
);
</script>

<template>
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <MetricCard
            label="Earnings"
            :value="formatIDR(metrics.revenueAfterDraws)">
            <template #subtitle>
                <GrowthBadge :value="metrics.revenueAfterDrawsGrowthPct" />
                <span>vs last month</span>
            </template>
        </MetricCard>

        <MetricCard
            label="Expenses"
            :value="formatIDR(metrics.expenses)">
            <template #subtitle>
                <GrowthBadge
                    :value="metrics.expenseGrowthPct"
                    invert
                    invert-arrows />
                <span>vs last month</span>
            </template>
        </MetricCard>

        <MetricCard
            label="Net Profit"
            :value="formatIDR(Math.abs(metrics.netProfitAfterDraws))"
            :negative="metrics.netProfitAfterDraws < 0"
            subtitle="Operating margin" />

        <MetricCard
            label="Annual Run-Rate"
            :value="formatIDR(metrics.annualRevenueAfterDraws)">
            <template #subtitle>
                <GrowthBadge
                    is-revenue
                    :value="metrics.revenueAfterDraws" />
                <span>vs last month</span>
            </template>
        </MetricCard>
    </div>
</template>

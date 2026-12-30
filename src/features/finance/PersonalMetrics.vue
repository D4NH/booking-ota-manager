<script setup lang="ts">
import { computed } from 'vue';
import { storeToRefs } from 'pinia';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type { PersonalOwner, OwnerFinancialMetrics } from '@/types/finance';
import { formatIDR } from '@/utils/money';

import GrowthBadge from '@/components/GrowthBadge.vue';
import MetricCard from '@/components/MetricCard.vue';

interface Props {
    owner?: PersonalOwner | 'Shared';
}

const { owner = 'Danh Nguyen' } = defineProps<Props>();

const financeStore = useFinanceStore();
const { goldAccountAllocation, sbnAccountAllocation, dynamicSavingsAccounts } =
    storeToRefs(financeStore);

const metrics = computed<OwnerFinancialMetrics>(() => financeStore.getOwnerFinancialMetrics(owner));
const totalAssets = computed<number>(() => calculateAssets(owner));

function calculateAssets(targetOwner: PersonalOwner | 'Shared'): number {
    const gold = goldAccountAllocation.value.find((a) => a.owner === targetOwner);
    const sbn = sbnAccountAllocation.value.find((a) => a.owner === targetOwner);
    const savingAccounts = dynamicSavingsAccounts.value.filter((a) => a.owner === targetOwner);

    const savingsTotal = savingAccounts.reduce((sum, acc) => {
        const balance = Number(acc.balance) || 0;
        const balanceIdr =
            acc.currency === 'EUR' ? Math.round(balance * financeStore.eurToIdrRate) : balance;
        return sum + balanceIdr;
    }, 0);

    const goldValuation = Number(gold?.valuation || 0);
    const sbnPrincipal = Number(sbn?.principalAmount || 0);

    return goldValuation + sbnPrincipal + savingsTotal;
}
</script>

<template>
    <div class="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <MetricCard
            label="Total Income"
            :value="formatIDR(metrics.inflow)">
            <template #subtitle>
                <GrowthBadge :value="metrics.revenueGrowthPct" />
                <span>vs last month</span>
            </template>
            <template
                v-if="owner !== 'Shared'"
                #extra>
                <p class="text-[10px] text-zinc-400">Property Payout</p>
                <p class="font-mono text-xs font-bold text-zinc-200">
                    {{ formatIDR(metrics.propertyShare15Pct) }}
                </p>
            </template>
        </MetricCard>

        <MetricCard
            label="Total Expenses"
            :value="formatIDR(metrics.outflow + metrics.savings)"
            subtitle="Fixed costs &amp; variable spending" />

        <MetricCard
            label="Net Position"
            :value="formatIDR(Math.abs(metrics.net))"
            :negative="metrics.net < 0"
            subtitle="Current cycle cash retention" />

        <MetricCard
            label="Total Assets"
            :value="formatIDR(totalAssets)"
            subtitle="Reserve deposits" />
    </div>
</template>

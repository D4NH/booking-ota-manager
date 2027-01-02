<script setup lang="ts">
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type { PropertyId } from '@/types/property';
import { formatDate } from '@/utils/date';
import { calculatePropertyPayoutAmounts, getPropertyPayoutSplit } from '@/utils/finance';
import { formatIDR } from '@/utils/money';

import CardTitle from '@/components/CardTitle.vue';

interface Props {
    propertyId?: PropertyId | 'all';
}

interface PayoutSlice {
    key: 'danh' | 'citra' | 'shared';
    label: string;
    amount: number;
    pct: number;
    color: string;
    dotClass: string;
    textClass: string;
    dashArray: string;
    dashOffset: number;
}

const RADIUS = 44;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const { propertyId = 'all' } = defineProps<Props>();

const financeStore = useFinanceStore();
const { filteredPropertyFinances, selectedMonth } = storeToRefs(financeStore);

const hoveredKey = ref<PayoutSlice['key'] | null>(null);

const totals = computed<{
    gross: number;
    danh: number;
    citra: number;
    shared: number;
    danhPct: number;
    citraPct: number;
    sharedPct: number;
}>(() => {
    const list = filteredPropertyFinances.value || [];
    let gross = 0;
    let danh = 0;
    let citra = 0;
    let shared = 0;

    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item || item.type !== 'income') continue;
        if (propertyId !== 'all' && item.propertyId !== propertyId) continue;

        const amount = Number(item.amount) || 0;
        if (amount <= 0) continue;

        const splitAmounts = calculatePropertyPayoutAmounts(amount, item.propertyId);
        gross += amount;
        danh += splitAmounts.danh;
        citra += splitAmounts.citra;
        shared += splitAmounts.shared;
    }

    if (gross <= 0) {
        const fallbackSplit = getPropertyPayoutSplit(
            propertyId === 'all' ? 'piyungan' : propertyId
        );
        return {
            gross: 0,
            danh: 0,
            citra: 0,
            shared: 0,
            danhPct: fallbackSplit.danhPct,
            citraPct: fallbackSplit.citraPct,
            sharedPct: fallbackSplit.sharedPct,
        };
    }

    const danhPct = Number(((danh / gross) * 100).toFixed(1));
    const citraPct = Number(((citra / gross) * 100).toFixed(1));
    const sharedPct = Number(Math.max(0, 100 - danhPct - citraPct).toFixed(1));

    return { gross, danh, citra, shared, danhPct, citraPct, sharedPct };
});
const slices = computed<PayoutSlice[]>(() => {
    const t = totals.value;
    const raw: Omit<PayoutSlice, 'dashArray' | 'dashOffset'>[] = [
        {
            key: 'shared',
            label: 'Shared',
            amount: t.shared,
            pct: t.sharedPct,
            color: '#fbbf24',
            dotClass: 'bg-amber-400',
            textClass: 'text-amber-300',
        },
        {
            key: 'danh',
            label: 'Danh',
            amount: t.danh,
            pct: t.danhPct,
            color: '#a3e635',
            dotClass: 'bg-lime-400',
            textClass: 'text-lime-300',
        },
        {
            key: 'citra',
            label: 'Citra',
            amount: t.citra,
            pct: t.citraPct,
            color: '#38bdf8',
            dotClass: 'bg-sky-400',
            textClass: 'text-sky-300',
        },
    ];

    let accumulated = 0;
    return raw.map((item): PayoutSlice => {
        const length = (item.pct / 100) * CIRCUMFERENCE;
        const dashOffset = -accumulated;
        accumulated += length;

        return {
            ...item,
            dashArray: `${length} ${CIRCUMFERENCE}`,
            dashOffset,
        };
    });
});
const activeSlice = computed<PayoutSlice | null>(
    () => slices.value.find((s) => s.key === hoveredKey.value) ?? null
);
const subtitleText = computed<string>(() => {
    const monthLabel = formatDate(selectedMonth.value, { monthHeader: true });
    if (propertyId === 'all') return `${monthLabel} • Weighted across properties`;
    const split = getPropertyPayoutSplit(propertyId);
    return `${monthLabel} • ${split.sharedPct}% / ${split.danhPct}% / ${split.citraPct}% split`;
});

function setHovered(key: PayoutSlice['key'] | null): void {
    hoveredKey.value = key;
}
</script>

<template>
    <div class="flex h-full min-h-0 flex-col">
        <CardTitle>
            <template #title>Payout Split</template>
            <template #subtitle>{{ subtitleText }}</template>
        </CardTitle>

        <div
            class="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md sm:flex-row"
            @mouseleave="setHovered(null)">
            <div class="relative h-60 w-60 shrink-0">
                <svg
                    viewBox="0 0 120 120"
                    class="h-full w-full -rotate-90 select-none">
                    <circle
                        cx="60"
                        cy="60"
                        :r="RADIUS"
                        fill="none"
                        class="stroke-zinc-800/80"
                        stroke-width="11" />
                    <circle
                        v-for="slice in slices"
                        :key="slice.key"
                        cx="60"
                        cy="60"
                        :r="RADIUS"
                        fill="none"
                        :stroke="slice.color"
                        :stroke-width="hoveredKey === slice.key ? 14 : 11"
                        :stroke-dasharray="slice.dashArray"
                        :stroke-dashoffset="slice.dashOffset"
                        class="cursor-pointer transition-all duration-300"
                        :class="
                            hoveredKey && hoveredKey !== slice.key
                                ? 'opacity-35'
                                : totals.gross > 0
                                  ? 'opacity-90'
                                  : 'opacity-45'
                        "
                        @mouseenter="setHovered(slice.key)" />
                </svg>

                <div
                    class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
                    <span class="text-[10px] font-medium tracking-wider text-zinc-400 uppercase">
                        {{ activeSlice ? activeSlice.label : 'Gross Revenue' }}
                    </span>
                    <span
                        class="mt-0.5 font-mono text-xs font-bold"
                        :class="activeSlice ? activeSlice.textClass : 'text-zinc-100'">
                        {{
                            totals.gross > 0
                                ? formatIDR(activeSlice ? activeSlice.amount : totals.gross)
                                : `${activeSlice ? activeSlice.pct : 100}%`
                        }}
                    </span>
                    <span
                        v-if="activeSlice && totals.gross > 0"
                        class="font-mono text-[10px] text-zinc-400">
                        {{ activeSlice.pct }}%
                    </span>
                </div>
            </div>

            <div class="w-full max-w-52 space-y-2.5 text-xs">
                <div
                    v-for="slice in slices"
                    :key="slice.key"
                    class="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-transparent px-2.5 py-2 transition"
                    :class="
                        hoveredKey === slice.key
                            ? 'border-white/10 bg-zinc-800/70'
                            : 'hover:bg-zinc-800/40'
                    "
                    @mouseenter="setHovered(slice.key)">
                    <div class="flex items-center gap-2">
                        <span
                            class="h-2.5 w-2.5 shrink-0 rounded-full"
                            :class="slice.dotClass" />
                        <div>
                            <p class="font-medium text-zinc-200">{{ slice.label }}</p>
                            <p class="font-mono text-[10px] text-zinc-500">{{ slice.pct }}%</p>
                        </div>
                    </div>
                    <span class="font-mono font-semibold text-zinc-200">
                        {{ formatIDR(slice.amount) }}
                    </span>
                </div>
            </div>
        </div>
    </div>
</template>

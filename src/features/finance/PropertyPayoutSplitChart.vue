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

type SliceKey = 'danh' | 'citra' | 'shared';

interface PayoutSlice {
    key: SliceKey;
    label: string;
    amount: number;
    actualAmount: number;
    pct: number;
    actualPctOfGross: number;
    targetPct: number | null;
    showActualTracking: boolean;
    color: string;
    dotClass: string;
    textClass: string;
    dashArray: string;
    dashOffset: number;
}

const RADIUS = 44;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const DRAW_CATEGORIES: ReadonlySet<string> = new Set([
    'Owner Payout Outflow',
    'Owner Payout',
    'Mai House Jogja Share',
]);
const REGEX_PAYOUT_TARGET = /Payout to (Danh Nguyen|Citra Ayu Wardani|Shared)/i;

const { propertyId = 'all' } = defineProps<Props>();

const financeStore = useFinanceStore();
const { filteredPropertyFinances, selectedMonth } = storeToRefs(financeStore);

const hoveredKey = ref<SliceKey | null>(null);

const configuredSplit = computed(() =>
    propertyId === 'all' ? null : getPropertyPayoutSplit(propertyId)
);
const totals = computed<{
    gross: number;
    danh: number;
    citra: number;
    shared: number;
    actualDanh: number;
    actualCitra: number;
    actualShared: number;
    danhPct: number;
    citraPct: number;
    sharedPct: number;
}>(() => {
    const list = filteredPropertyFinances.value || [];
    const targetProp = propertyId === 'all' ? 'all' : propertyId.trim().toLowerCase();

    let gross = 0;
    let danh = 0;
    let citra = 0;
    let shared = 0;
    let actualDanh = 0;
    let actualCitra = 0;
    let actualShared = 0;

    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item) continue;

        const itemPropId = String(item.propertyId || '')
            .trim()
            .toLowerCase();
        if (targetProp !== 'all' && itemPropId !== targetProp) continue;

        const amount = Number(item.amount) || 0;
        if (amount <= 0) continue;

        if (item.category === 'Owner Payout Outflow') {
            const recipient = resolveTransferTarget(item.targetAccount, item.notes);
            if (recipient === 'danh') actualDanh += amount;
            else if (recipient === 'citra') actualCitra += amount;
            else actualShared += amount;
            continue;
        }

        if (item.type !== 'income' || DRAW_CATEGORIES.has(item.category)) continue;

        const splitAmounts = calculatePropertyPayoutAmounts(amount, itemPropId);
        gross += amount;
        danh += splitAmounts.danh;
        citra += splitAmounts.citra;
        shared += splitAmounts.shared;
    }

    if (gross <= 0) {
        return {
            gross: 0,
            danh: 0,
            citra: 0,
            shared: 0,
            actualDanh,
            actualCitra,
            actualShared,
            danhPct: 0,
            citraPct: 0,
            sharedPct: 0,
        };
    }

    const danhPct = Number(((danh / gross) * 100).toFixed(1));
    const citraPct = Number(((citra / gross) * 100).toFixed(1));
    const sharedPct = Number(Math.max(0, 100 - danhPct - citraPct).toFixed(1));

    return {
        gross,
        danh,
        citra,
        shared,
        actualDanh,
        actualCitra,
        actualShared,
        danhPct,
        citraPct,
        sharedPct,
    };
});
const hasRevenue = computed<boolean>(() => totals.value.gross > 0);
const slices = computed<PayoutSlice[]>(() => {
    const t = totals.value;
    const target = configuredSplit.value;
    const raw: Omit<PayoutSlice, 'dashArray' | 'dashOffset'>[] = [
        {
            key: 'shared',
            label: 'Shared',
            amount: t.shared,
            actualAmount: t.actualShared,
            pct: t.sharedPct,
            actualPctOfGross:
                t.gross > 0 ? Number(((t.actualShared / t.gross) * 100).toFixed(1)) : 0,
            targetPct: target ? target.sharedPct : null,
            showActualTracking: t.actualShared > 0,
            color: '#fbbf24',
            dotClass: 'bg-amber-400',
            textClass: 'text-amber-300',
        },
        {
            key: 'danh',
            label: 'Danh',
            amount: t.danh,
            actualAmount: t.actualDanh,
            pct: t.danhPct,
            actualPctOfGross: t.gross > 0 ? Number(((t.actualDanh / t.gross) * 100).toFixed(1)) : 0,
            targetPct: target ? target.danhPct : null,
            showActualTracking: true,
            color: '#a3e635',
            dotClass: 'bg-lime-400',
            textClass: 'text-lime-300',
        },
        {
            key: 'citra',
            label: 'Citra',
            amount: t.citra,
            actualAmount: t.actualCitra,
            pct: t.citraPct,
            actualPctOfGross:
                t.gross > 0 ? Number(((t.actualCitra / t.gross) * 100).toFixed(1)) : 0,
            targetPct: target ? target.citraPct : null,
            showActualTracking: true,
            color: '#FF637E',
            dotClass: 'bg-pink-400',
            textClass: 'text-pink-300',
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
    if (configuredSplit.value) {
        const split = configuredSplit.value;
        return `${monthLabel} • ${split.sharedPct}% / ${split.danhPct}% / ${split.citraPct}% split`;
    }
    return hasRevenue.value
        ? `${monthLabel} • Weighted across properties`
        : `${monthLabel} • No revenue recorded`;
});

function resolveTransferTarget(targetAccount?: string, notes?: string): SliceKey {
    const raw = (targetAccount || REGEX_PAYOUT_TARGET.exec(notes || '')?.[1] || 'Shared')
        .trim()
        .toLowerCase();
    if (raw.includes('danh')) return 'danh';
    if (raw.includes('citra')) return 'citra';
    return 'shared';
}
function getPayoutStatusText(slice: PayoutSlice): { label: string; className: string } | null {
    if (!slice.showActualTracking) return null;
    if (slice.amount <= 0) {
        return slice.actualAmount > 0
            ? { label: 'Prior/extra', className: 'text-amber-300' }
            : null;
    }
    if (slice.actualAmount > slice.amount) {
        return {
            label: `+${formatIDR(slice.actualAmount - slice.amount)} over`,
            className: 'text-amber-300',
        };
    }
    if (slice.actualAmount === slice.amount) {
        return { label: 'Settled', className: 'text-emerald-400' };
    }
    return {
        label: `${formatIDR(slice.amount - slice.actualAmount)} left`,
        className: 'text-zinc-500',
    };
}
function setHovered(key: SliceKey | null): void {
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
                    <template v-if="hasRevenue">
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
                                hoveredKey && hoveredKey !== slice.key ? 'opacity-35' : 'opacity-90'
                            "
                            @mouseenter="setHovered(slice.key)" />
                    </template>
                </svg>

                <div
                    class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
                    <span class="text-[10px] font-medium tracking-wider text-zinc-400 uppercase">
                        {{ activeSlice ? activeSlice.label : 'Gross Revenue' }}
                    </span>
                    <span
                        class="mt-0.5 font-mono text-sm font-bold"
                        :class="
                            activeSlice
                                ? activeSlice.textClass
                                : hasRevenue
                                  ? 'text-zinc-100'
                                  : 'text-zinc-400'
                        ">
                        {{ formatIDR(activeSlice ? activeSlice.amount : totals.gross) }}
                    </span>
                    <span
                        v-if="hasRevenue && activeSlice"
                        class="font-mono text-[10px] text-zinc-400">
                        {{ activeSlice.pct }}%
                    </span>
                    <span
                        v-else-if="!hasRevenue"
                        class="font-mono text-[10px] text-zinc-500">
                        {{
                            activeSlice?.targetPct !== null && activeSlice?.targetPct !== undefined
                                ? `Target ${activeSlice.targetPct}%`
                                : 'No revenue'
                        }}
                    </span>
                </div>
            </div>

            <div class="w-full space-y-1 text-xs">
                <div
                    v-for="slice in slices"
                    :key="slice.key"
                    class="cursor-pointer space-y-2 rounded-md px-2.5 py-2 text-xs transition"
                    :class="
                        hoveredKey === slice.key
                            ? 'bg-zinc-800/80 shadow-xs'
                            : 'hover:bg-zinc-800/40'
                    "
                    @mouseenter="setHovered(slice.key)">
                    <div class="flex items-center justify-between gap-2">
                        <span class="flex items-center gap-2">
                            <span
                                class="h-2 w-2 shrink-0 rounded-full"
                                :class="slice.dotClass" />
                            <span class="font-medium text-zinc-200">
                                {{ slice.label }}
                            </span>
                            <span class="text-xs text-zinc-500">&bull;</span>
                            <span class="font-mono text-[11px] text-zinc-400">
                                {{
                                    hasRevenue
                                        ? `${slice.pct}%`
                                        : slice.targetPct !== null
                                          ? `Target ${slice.targetPct}%`
                                          : '0%'
                                }}
                            </span>
                        </span>

                        <span class="font-mono font-semibold text-zinc-200">
                            {{ formatIDR(slice.amount) }}
                        </span>
                    </div>

                    <div class="relative h-1.5 w-full overflow-hidden rounded-full bg-zinc-950/60">
                        <div
                            class="h-full rounded-full transition-all duration-500"
                            :class="slice.showActualTracking ? 'opacity-25' : ''"
                            :style="{
                                width: `${hasRevenue ? slice.pct : 0}%`,
                                backgroundColor: slice.color,
                            }" />
                        <div
                            v-if="
                                slice.showActualTracking && hasRevenue && slice.actualPctOfGross > 0
                            "
                            class="absolute inset-y-0 left-0 rounded-full transition-all duration-500"
                            :style="{
                                width: `${Math.min(100, slice.actualPctOfGross)}%`,
                                backgroundColor: slice.color,
                            }" />
                    </div>

                    <div
                        v-if="hasRevenue || slice.actualAmount > 0"
                        class="flex items-center justify-between gap-2 font-mono text-[10px]">
                        <template v-if="slice.showActualTracking">
                            <span
                                :class="slice.actualAmount > 0 ? slice.textClass : 'text-zinc-500'">
                                Received {{ formatIDR(slice.actualAmount) }}
                            </span>
                        </template>
                        <span
                            v-else
                            class="text-zinc-500">
                            Retained in pool
                        </span>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

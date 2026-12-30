<script setup lang="ts">
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import { ListX, Zap } from '@lucide/vue';
import { MONTH_NAMES_SHORT } from '@/config/constants';
import { useBookingStore } from '@/stores/useBookingStore';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type { Booking } from '@/types/booking';
import type { PropertyId } from '@/types/property';
import { formatDate, normalizeDate } from '@/utils/date';
import { pluralize } from '@/utils/pluralize';
import { formatIDR } from '@/utils/money';

import CardTitle from '@/components/CardTitle.vue';

interface Props {
    propertyId?: PropertyId;
}

type LogFilter = 'all' | 'reading' | 'topup';

interface MeterTimelineEvent {
    id: string;
    date: string;
    timestamp: string;
    kind: 'topup' | 'reading';
    readingKwh: number | null;
    addedKwh: number;
    costIdr: number;
    notes: string;
}

interface ReadingLogRow extends MeterTimelineEvent {
    usedKwh: number | null;
    estCostIdr: number | null;
    guestName: string | null;
    nights: number | null;
}

interface MonthlyUsagePoint {
    monthStr: string;
    label: string;
    tooltipLabel: string;
    usedKwh: number;
    topUpKwh: number;
    costIdr: number;
    readingCount: number;
}

interface YAxisTick {
    value: number;
    y: number;
    label: string;
}

interface BarItem extends MonthlyUsagePoint {
    centerX: number;
    usedBarX: number;
    usedBarY: number;
    usedBarHeight: number;
    topUpBarX: number;
    topUpBarY: number;
    topUpBarHeight: number;
    barWidth: number;
    stepX: number;
    triggerX: number;
}

interface ReadingStats {
    usedByMonth: Map<string, number>;
    topUpKwhByMonth: Map<string, number>;
    costByMonth: Map<string, number>;
    readingsByMonth: Map<string, number>;
    rows: ReadingLogRow[];
    latestKnownBalance: number | null;
}

const REGEX_PLN_TAG = /\[PLN:\s*([\d.]+)\s*kWh(?:\s*\|\s*prev:\s*([\d.]+)\s*kWh)?\]/i;
const LOG_FILTER_OPTIONS: readonly { label: string; value: LogFilter }[] = [
    { label: 'All', value: 'all' },
    { label: 'Checkouts', value: 'reading' },
    { label: 'Top-ups', value: 'topup' },
];
const SVG_WIDTH = 600;
const SVG_HEIGHT = 160;
const PADDING_TOP = 12;
const PADDING_BOTTOM = 12;
const PADDING_LEFT = 16;
const PADDING_RIGHT = 16;
const BAR_GAP = 3;
const chartPlotWidth = SVG_WIDTH - PADDING_LEFT - PADDING_RIGHT;
const chartPlotHeight = SVG_HEIGHT - PADDING_TOP - PADDING_BOTTOM;

const { propertyId = 'piyungan' } = defineProps<Props>();

const bookingStore = useBookingStore();
const financeStore = useFinanceStore();
const { bookings } = storeToRefs(bookingStore);
const { sheetPropertyFinances, meterReadings, selectedMonth } = storeToRefs(financeStore);

const activeTab = ref<'chart' | 'log'>('chart');
const activeView = ref<'6M' | 'YTD'>('6M');
const logFilter = ref<LogFilter>('all');
const hoveredIndex = ref<number | null>(null);

const activeYear = computed<string>(() => selectedMonth.value.slice(0, 4));
const checkoutBookingByDate = computed<Map<string, Booking>>(() => {
    const map = new Map<string, Booking>();
    const list = bookings.value;

    for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (!b || b.propertyId !== propertyId || b.status === 'Unavailable' || !b.checkOut) {
            continue;
        }
        map.set(toIsoDate(b.checkOut), b);
    }

    return map;
});
const timelineEvents = computed<MeterTimelineEvent[]>(() => {
    const events: MeterTimelineEvent[] = [];

    const financeList = sheetPropertyFinances.value;
    for (let i = 0; i < financeList.length; i++) {
        const item = financeList[i];
        if (!item || item.propertyId !== propertyId || item.type !== 'expense') continue;

        const match = REGEX_PLN_TAG.exec(item.notes || '');
        if (!match) continue;

        const addedKwh = Number(match[1]) || 0;
        const parsedRemaining = match[2] !== undefined ? Number(match[2]) : null;
        const remainingKwh =
            parsedRemaining !== null && !Number.isNaN(parsedRemaining) ? parsedRemaining : null;
        if (addedKwh <= 0) continue;

        const date = toIsoDate(item.date);
        events.push({
            id: item.id,
            date,
            timestamp: date,
            kind: 'topup',
            readingKwh: remainingKwh,
            addedKwh,
            costIdr: Number(item.amount) || 0,
            notes: item.notes.replace(REGEX_PLN_TAG, '').trim(),
        });
    }

    const readingList = meterReadings.value;
    for (let i = 0; i < readingList.length; i++) {
        const r = readingList[i];
        if (!r || r.propertyId !== propertyId || r.type !== 'PLN') continue;

        events.push({
            id: r.id,
            date: r.date,
            timestamp: r.timestamp || r.date,
            kind: 'reading',
            readingKwh: Number(r.reading) || 0,
            addedKwh: 0,
            costIdr: 0,
            notes: r.notes || '',
        });
    }

    return events.sort(compareTimelineEvents);
});
const avgPricePerKwh = computed<number>(() => {
    const list = timelineEvents.value;
    let totalCost = 0;
    let totalKwh = 0;

    for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        if (!entry || entry.kind !== 'topup') continue;
        totalCost += entry.costIdr;
        totalKwh += entry.addedKwh;
    }

    return totalKwh > 0 ? Math.round(totalCost / totalKwh) : 0;
});
const latestEvent = computed<MeterTimelineEvent | null>(() => {
    const list = timelineEvents.value;
    return list.length > 0 ? list[list.length - 1]! : null;
});
const readingStats = computed<ReadingStats>(() => {
    const usedByMonth = new Map<string, number>();
    const topUpKwhByMonth = new Map<string, number>();
    const costByMonth = new Map<string, number>();
    const readingsByMonth = new Map<string, number>();
    const rows: ReadingLogRow[] = [];
    const list = timelineEvents.value;
    const bookingMap = checkoutBookingByDate.value;
    const pricePerKwh = avgPricePerKwh.value;

    let lastKnownBalance: number | null = null;
    let lastBalanceDate: string | null = null;

    for (let i = 0; i < list.length; i++) {
        const curr = list[i];
        if (!curr) continue;

        const monthKey = curr.date.slice(0, 7);
        if (curr.kind === 'topup') {
            topUpKwhByMonth.set(monthKey, (topUpKwhByMonth.get(monthKey) ?? 0) + curr.addedKwh);
            costByMonth.set(monthKey, (costByMonth.get(monthKey) ?? 0) + curr.costIdr);
        } else {
            readingsByMonth.set(monthKey, (readingsByMonth.get(monthKey) ?? 0) + 1);
        }

        let usedKwh: number | null = null;
        let estCostIdr: number | null = null;

        if (curr.readingKwh !== null) {
            if (lastKnownBalance !== null && lastBalanceDate !== null) {
                const consumed = Math.max(0, lastKnownBalance - curr.readingKwh);
                usedKwh = Number(consumed.toFixed(1));
                estCostIdr = pricePerKwh > 0 ? Math.round(consumed * pricePerKwh) : null;

                if (consumed > 0) {
                    distributeUsageAcrossMonths(lastBalanceDate, curr.date, consumed, usedByMonth);
                }
            }
            lastKnownBalance = curr.readingKwh + curr.addedKwh;
            lastBalanceDate = curr.date;
        } else if (curr.kind === 'topup' && lastKnownBalance !== null) {
            lastKnownBalance += curr.addedKwh;
        }

        const matchedBooking = curr.kind === 'reading' ? bookingMap.get(curr.date) : undefined;
        rows.push({
            ...curr,
            usedKwh,
            estCostIdr,
            guestName: matchedBooking?.guestName ?? null,
            nights: matchedBooking?.nights ?? null,
        });
    }

    return {
        usedByMonth,
        topUpKwhByMonth,
        costByMonth,
        readingsByMonth,
        rows: rows.reverse(),
        latestKnownBalance: lastKnownBalance !== null ? Number(lastKnownBalance.toFixed(1)) : null,
    };
});
const filteredLogRows = computed<ReadingLogRow[]>(() => {
    if (logFilter.value === 'all') return readingStats.value.rows;
    return readingStats.value.rows.filter((row) => row.kind === logFilter.value);
});
const monthsToInspect = computed<string[]>(() => {
    if (activeView.value === 'YTD') {
        return Array.from({ length: 12 }, (_, i) => {
            const m = String(i + 1).padStart(2, '0');
            return `${activeYear.value}-${m}`;
        });
    }

    const [yStr, mStr] = selectedMonth.value.split('-');
    const currentYear = Number(yStr);
    const currentMonth = Number(mStr);

    const list: string[] = [];
    for (let i = 5; i >= 0; i--) {
        const d = new Date(currentYear, currentMonth - 1 - i, 1);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        list.push(`${y}-${m}`);
    }
    return list;
});
const chartData = computed<MonthlyUsagePoint[]>(() => {
    const isYtd = activeView.value === 'YTD';
    const { usedByMonth, topUpKwhByMonth, costByMonth, readingsByMonth } = readingStats.value;

    return monthsToInspect.value.map((cycle): MonthlyUsagePoint => {
        const [y, m] = cycle.split('-');
        const monthIdx = Number(m) - 1;
        const shortMonth = MONTH_NAMES_SHORT[monthIdx] || m || cycle;
        const tooltipLabel = `${shortMonth} ${y?.slice(2) ?? ''}`.trim();

        return {
            monthStr: cycle,
            label: isYtd ? shortMonth : tooltipLabel,
            tooltipLabel,
            topUpKwh: Number((topUpKwhByMonth.get(cycle) ?? 0).toFixed(1)),
            usedKwh: Number((usedByMonth.get(cycle) ?? 0).toFixed(1)),
            costIdr: Math.round(costByMonth.get(cycle) ?? 0),
            readingCount: readingsByMonth.get(cycle) ?? 0,
        };
    });
});
const currentMonthPoint = computed<MonthlyUsagePoint>(() => {
    return (
        chartData.value.find((d) => d.monthStr === selectedMonth.value) || {
            monthStr: selectedMonth.value,
            label: selectedMonth.value,
            tooltipLabel: selectedMonth.value,
            usedKwh: 0,
            topUpKwh: 0,
            costIdr: 0,
            readingCount: 0,
        }
    );
});
const maxVal = computed<number>(() => {
    const points = chartData.value;
    let highest = 0;

    for (let i = 0; i < points.length; i++) {
        const point = points[i];
        if (!point) continue;
        if (point.usedKwh > highest) highest = point.usedKwh;
        if (point.topUpKwh > highest) highest = point.topUpKwh;
    }

    if (highest <= 0) return 300;
    const step = highest > 600 ? 200 : 100;
    return Math.ceil(highest / step) * step;
});
const yAxisTicks = computed<YAxisTick[]>(() => {
    const max = maxVal.value;
    const mid = Math.round(max / 2);

    return [
        { value: max, y: PADDING_TOP, label: `${max}` },
        { value: mid, y: PADDING_TOP + chartPlotHeight / 2, label: `${mid}` },
        { value: 0, y: PADDING_TOP + chartPlotHeight, label: '0' },
    ];
});
const bars = computed<BarItem[]>(() => {
    const points = chartData.value;
    const len = points.length;
    if (len === 0) return [];

    const max = maxVal.value;
    const stepX = chartPlotWidth / len;
    const barWidth = Math.min(20, Math.max(6, (stepX * 0.58 - BAR_GAP) / 2));

    return points.map((d, i): BarItem => {
        const centerX = PADDING_LEFT + i * stepX + stepX / 2;
        const usedNorm = max > 0 ? d.usedKwh / max : 0;
        const topUpNorm = max > 0 ? d.topUpKwh / max : 0;
        const usedBarHeight = Math.max(0, usedNorm * chartPlotHeight);
        const topUpBarHeight = Math.max(0, topUpNorm * chartPlotHeight);

        return {
            ...d,
            centerX,
            topUpBarX: centerX - BAR_GAP / 2 - barWidth, // Left bar
            topUpBarY: PADDING_TOP + chartPlotHeight - topUpBarHeight,
            topUpBarHeight,
            usedBarX: centerX + BAR_GAP / 2, // Right bar
            usedBarY: PADDING_TOP + chartPlotHeight - usedBarHeight,
            usedBarHeight,
            barWidth,
            stepX,
            triggerX: PADDING_LEFT + i * stepX,
        };
    });
});

function toIsoDate(raw: string): string {
    if (raw.length >= 10 && raw[4] === '-') {
        return raw.slice(0, 10);
    }
    return normalizeDate(raw).slice(0, 10);
}
function compareTimelineEvents(a: MeterTimelineEvent, b: MeterTimelineEvent): number {
    if (a.date !== b.date) {
        return a.date.localeCompare(b.date);
    }

    const aHasTime = a.timestamp.includes(':');
    const bHasTime = b.timestamp.includes(':');
    if (aHasTime && bHasTime) {
        const tsDiff = a.timestamp.localeCompare(b.timestamp);
        if (tsDiff !== 0) return tsDiff;
    }

    const kindDiff = (a.kind === 'reading' ? 0 : 1) - (b.kind === 'reading' ? 0 : 1);
    if (kindDiff !== 0) return kindDiff;

    return a.id.localeCompare(b.id);
}
function distributeUsageAcrossMonths(
    startStr: string,
    endStr: string,
    totalKwh: number,
    targetMap: Map<string, number>
): void {
    const [sy, sm, sd] = startStr.split('-').map(Number);
    const [ey, em, ed] = endStr.split('-').map(Number);
    if (!sy || !sm || !sd || !ey || !em || !ed) return;

    const startMs = Date.UTC(sy, sm - 1, sd);
    const endMs = Date.UTC(ey, em - 1, ed);
    const totalDays = Math.round((endMs - startMs) / 86_400_000);

    if (totalDays <= 0) {
        const key = endStr.slice(0, 7);
        targetMap.set(key, (targetMap.get(key) ?? 0) + totalKwh);
        return;
    }

    const perDay = totalKwh / totalDays;
    const cursor = new Date(startMs);
    for (let d = 0; d < totalDays; d++) {
        const monthKey = cursor.toISOString().slice(0, 7);
        targetMap.set(monthKey, (targetMap.get(monthKey) ?? 0) + perDay);
        cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
}
function formatNetKwh(bar: MonthlyUsagePoint): string {
    const net = Number((bar.topUpKwh - bar.usedKwh).toFixed(1));
    return net > 0 ? `+${net} kWh` : `${net} kWh`;
}
function setActiveTab(tab: 'chart' | 'log'): void {
    activeTab.value = tab;
    hoveredIndex.value = null;
}
function setActiveView(view: '6M' | 'YTD'): void {
    activeView.value = view;
    hoveredIndex.value = null;
}
</script>

<template>
    <div class="flex h-full min-h-0 flex-col">
        <div class="flex shrink-0 flex-wrap items-center justify-between gap-2">
            <CardTitle>
                <template #title>Electricity Usage</template>
                <template #subtitle>
                    Prepaid PLN meter &bull;
                    {{
                        activeTab === 'chart'
                            ? activeView === '6M'
                                ? '6-Month Rolling (kWh)'
                                : `Year ${activeYear} (kWh)`
                            : 'Checkout readings & top-ups'
                    }}
                </template>
            </CardTitle>

            <div class="flex items-center gap-2">
                <div
                    class="flex items-center rounded-md border border-white/10 bg-zinc-950/50 p-0.5 text-xs select-none">
                    <button
                        type="button"
                        class="cursor-pointer rounded-xs px-2.5 py-1.5 transition"
                        :class="
                            activeTab === 'chart'
                                ? 'bg-zinc-800 text-amber-300 shadow-sm'
                                : 'text-zinc-400 hover:text-zinc-200'
                        "
                        @click="setActiveTab('chart')">
                        Chart
                    </button>
                    <button
                        type="button"
                        class="cursor-pointer rounded-xs px-2.5 py-1.5 transition"
                        :class="
                            activeTab === 'log'
                                ? 'bg-zinc-800 text-amber-300 shadow-sm'
                                : 'text-zinc-400 hover:text-zinc-200'
                        "
                        @click="setActiveTab('log')">
                        Log
                    </button>
                </div>

                <div
                    v-if="activeTab === 'chart'"
                    class="flex items-center rounded-md border border-white/10 bg-zinc-950/50 p-0.5 text-xs select-none">
                    <button
                        type="button"
                        class="cursor-pointer rounded-xs px-2.5 py-1.5 transition"
                        :class="
                            activeView === '6M'
                                ? 'bg-zinc-800 text-amber-300 shadow-sm'
                                : 'text-zinc-400 hover:text-zinc-200'
                        "
                        @click="setActiveView('6M')">
                        6M
                    </button>
                    <button
                        type="button"
                        class="cursor-pointer rounded-xs px-2.5 py-1.5 transition"
                        :class="
                            activeView === 'YTD'
                                ? 'bg-zinc-800 text-amber-300 shadow-sm'
                                : 'text-zinc-400 hover:text-zinc-200'
                        "
                        @click="setActiveView('YTD')">
                        1Y
                    </button>
                </div>

                <div
                    v-else
                    class="flex items-center rounded-md border border-white/10 bg-zinc-950/50 p-0.5 text-xs select-none">
                    <button
                        v-for="opt in LOG_FILTER_OPTIONS"
                        :key="opt.value"
                        type="button"
                        class="cursor-pointer rounded-xs px-2 py-1.5 transition"
                        :class="
                            logFilter === opt.value
                                ? 'bg-zinc-800 text-amber-300 shadow-sm'
                                : 'text-zinc-400 hover:text-zinc-200'
                        "
                        @click="logFilter = opt.value">
                        {{ opt.label }}
                    </button>
                </div>
            </div>
        </div>

        <div
            v-if="activeTab === 'chart'"
            class="flex min-h-0 flex-1 flex-col justify-between gap-3 rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md"
            @mouseleave="hoveredIndex = null">
            <div class="flex shrink-0 flex-wrap items-start justify-between gap-2">
                <div class="flex flex-col gap-0.5">
                    <div class="flex items-center gap-1.5 font-mono text-base font-semibold">
                        <Zap class="text-amber-400" />
                        <span>{{ currentMonthPoint.usedKwh }} kWh</span>
                    </div>
                    <p class="text-xs text-zinc-500">
                        <template v-if="timelineEvents.length >= 2 && avgPricePerKwh > 0">
                            Avg {{ formatIDR(avgPricePerKwh) }}/kWh
                        </template>
                        <template v-else-if="timelineEvents.length === 1">
                            Log next reading or top-up to compute usage
                        </template>
                        <template v-else>No PLN readings or top-ups logged yet</template>
                    </p>
                </div>

                <div class="flex flex-col items-end gap-1">
                    <div
                        v-if="latestEvent"
                        class="text-right font-mono text-xs text-zinc-400">
                        <div>
                            Latest:
                            <span class="text-zinc-200">
                                {{
                                    readingStats.latestKnownBalance !== null
                                        ? `${readingStats.latestKnownBalance} kWh`
                                        : `+${latestEvent.addedKwh} kWh`
                                }}
                            </span>
                        </div>
                        <div class="text-[11px] text-zinc-500">
                            {{
                                formatDate(latestEvent.date, {
                                    shortMonth: true,
                                    includeYear: true,
                                })
                            }}
                            &bull;
                            {{
                                latestEvent.kind === 'topup'
                                    ? `+${latestEvent.addedKwh} kWh`
                                    : 'Check'
                            }}
                        </div>
                    </div>

                    <div class="flex items-center gap-3 text-[11px] text-zinc-400 select-none">
                        <span class="flex items-center gap-1.5">
                            <span class="h-2 w-2 rounded-full bg-yellow-400/25" />
                            Top-up
                        </span>
                        <span class="flex items-center gap-1.5">
                            <span class="h-2 w-2 rounded-full bg-amber-400/85" />
                            Usage
                        </span>
                    </div>
                </div>
            </div>

            <div class="flex min-h-0 flex-1 items-stretch">
                <div
                    class="flex w-10 shrink-0 flex-col justify-between py-1.5 pr-2 text-right font-mono text-xs text-zinc-500 select-none">
                    <span
                        v-for="tick in yAxisTicks"
                        :key="tick.value">
                        {{ tick.label }}
                    </span>
                </div>

                <div class="relative flex min-h-0 min-w-0 flex-1 flex-col justify-between">
                    <div
                        v-if="hoveredIndex !== null && bars[hoveredIndex]"
                        :style="{
                            left: `${(bars[hoveredIndex]!.centerX / SVG_WIDTH) * 100}%`,
                        }"
                        :class="[
                            hoveredIndex === 0
                                ? 'translate-x-0'
                                : hoveredIndex === bars.length - 1
                                  ? '-translate-x-full'
                                  : '-translate-x-1/2',
                        ]"
                        class="pointer-events-none absolute -top-3 z-30 space-y-2 rounded-md border border-white/10 bg-zinc-950 px-3 py-2 font-mono text-xs whitespace-nowrap shadow-lg backdrop-blur-sm transition-all duration-75">
                        <div class="flex justify-between gap-3">
                            <span class="font-medium text-zinc-300">
                                {{ bars[hoveredIndex]!.tooltipLabel }}
                            </span>
                            <span class="font-mono text-[10px] text-zinc-500">
                                {{ pluralize(bars[hoveredIndex]!.readingCount, 'checkout') }}
                            </span>
                        </div>

                        <div class="space-y-1 font-mono text-[11px]">
                            <div class="flex items-center justify-between gap-4">
                                <span class="flex items-center gap-1.5 font-sans text-zinc-400">
                                    <span class="h-1.5 w-1.5 rounded-full bg-yellow-400/25" />
                                    Top-up
                                </span>
                                <span class="text-yellow-400/50">
                                    +{{ bars[hoveredIndex]!.topUpKwh }} kWh
                                </span>
                            </div>

                            <div class="flex items-center justify-between gap-4">
                                <span class="flex items-center gap-1.5 font-sans text-zinc-400">
                                    <span class="h-1.5 w-1.5 rounded-full bg-amber-400" />
                                    Usage
                                </span>
                                <span class="font-medium text-amber-400">
                                    {{ bars[hoveredIndex]!.usedKwh }} kWh
                                </span>
                            </div>

                            <div class="flex items-center justify-between gap-4">
                                <span class="font-sans text-zinc-400">Net</span>
                                <span
                                    :class="
                                        bars[hoveredIndex]!.topUpKwh -
                                            bars[hoveredIndex]!.usedKwh >=
                                        0
                                            ? 'text-zinc-200'
                                            : 'text-rose-400'
                                    ">
                                    {{ formatNetKwh(bars[hoveredIndex]!) }}
                                </span>
                            </div>

                            <div
                                class="flex items-center justify-between gap-4 border-t border-white/10 pt-1">
                                <span class="font-sans text-zinc-400">Top-up Cost</span>
                                <span class="font-semibold text-zinc-100">
                                    {{ formatIDR(bars[hoveredIndex]!.costIdr) }}
                                </span>
                            </div>
                        </div>
                    </div>

                    <div class="relative min-h-0 w-full flex-1">
                        <svg
                            class="h-full w-full overflow-visible select-none"
                            :viewBox="`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`"
                            preserveAspectRatio="none">
                            <g
                                v-for="tick in yAxisTicks"
                                :key="tick.value">
                                <line
                                    :x1="0"
                                    :y1="tick.y"
                                    :x2="SVG_WIDTH"
                                    :y2="tick.y"
                                    class="stroke-zinc-800"
                                    stroke-width="1"
                                    vector-effect="non-scaling-stroke" />
                            </g>

                            <g
                                v-for="(bar, idx) in bars"
                                :key="bar.monthStr">
                                <line
                                    v-if="hoveredIndex === idx"
                                    :x1="bar.centerX"
                                    :y1="PADDING_TOP"
                                    :x2="bar.centerX"
                                    :y2="PADDING_TOP + chartPlotHeight"
                                    class="stroke-zinc-500/50"
                                    stroke-width="1"
                                    stroke-dasharray="2 2"
                                    vector-effect="non-scaling-stroke" />

                                <rect
                                    :x="bar.usedBarX"
                                    :y="bar.usedBarY"
                                    :width="bar.barWidth"
                                    :height="bar.usedBarHeight"
                                    rx="2"
                                    class="transition-all duration-200"
                                    :class="
                                        hoveredIndex === idx ? 'fill-amber-300' : 'fill-amber-400'
                                    " />

                                <rect
                                    :x="bar.topUpBarX"
                                    :y="bar.topUpBarY"
                                    :width="bar.barWidth"
                                    :height="bar.topUpBarHeight"
                                    rx="2"
                                    class="fill-yellow-400/25" />

                                <rect
                                    :x="bar.triggerX"
                                    :y="0"
                                    :width="bar.stepX"
                                    :height="SVG_HEIGHT"
                                    fill="transparent"
                                    @mouseenter="hoveredIndex = idx" />
                            </g>
                        </svg>
                    </div>

                    <div
                        class="relative mt-2 h-3.5 w-full text-[10px] text-zinc-500 select-none sm:text-xs">
                        <span
                            v-for="(bar, idx) in bars"
                            :key="bar.monthStr"
                            class="absolute -translate-x-1/2 whitespace-nowrap transition-colors"
                            :style="{ left: `${(bar.centerX / SVG_WIDTH) * 100}%` }"
                            :class="{
                                'font-bold text-amber-300':
                                    hoveredIndex === idx || bar.monthStr === selectedMonth,
                            }">
                            {{ bar.label }}
                        </span>
                    </div>
                </div>
            </div>
        </div>

        <div
            v-else
            class="min-h-0 flex-1 overflow-auto rounded-md border border-white/10 bg-zinc-900 shadow-md">
            <div
                v-if="filteredLogRows.length === 0"
                class="flex h-full flex-col items-center justify-center gap-1 p-8 text-xs text-zinc-400">
                <ListX :size="24" />
                <p>
                    No matching PLN readings or top-ups for
                    <span class="capitalize">{{ propertyId }}</span>
                </p>
            </div>
            <table
                v-else
                class="w-full min-w-120 table-fixed border-collapse text-left text-xs text-zinc-200">
                <thead
                    class="sticky top-0 z-10 border-b border-white/10 bg-zinc-950/60 text-xs font-semibold text-zinc-400 uppercase backdrop-blur-sm">
                    <tr>
                        <th class="w-30 px-3 py-2.5">Date</th>
                        <th class="px-3 py-2.5">Event / Guest</th>
                        <th class="w-24 px-3 py-2.5 text-right">Meter</th>
                        <th class="w-32 px-3 py-2.5 text-right">Delta</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-zinc-800">
                    <tr
                        v-for="row in filteredLogRows"
                        :key="row.id"
                        class="hover:bg-zinc-800/40">
                        <td class="px-3 py-2 font-mono text-zinc-400">
                            {{ formatDate(row.date, { shortMonth: true, includeYear: true }) }}
                        </td>
                        <td class="truncate px-3 py-2">
                            <template v-if="row.kind === 'topup'">
                                <span class="font-medium text-yellow-300">Top-up</span>
                                <span
                                    v-if="row.notes"
                                    class="ml-1.5 text-zinc-400">
                                    {{ row.notes }}
                                </span>
                            </template>
                            <template v-else>
                                <span class="font-medium text-zinc-200">
                                    {{ row.guestName || row.notes || 'Meter Check' }}
                                </span>
                                <span
                                    v-if="row.nights"
                                    class="ml-1 text-zinc-500">
                                    ({{ row.nights }}n)
                                </span>
                            </template>
                        </td>
                        <td class="px-3 py-2 text-right font-mono text-zinc-300">
                            {{ row.readingKwh !== null ? `${row.readingKwh} kWh` : '—' }}
                        </td>
                        <td class="px-3 py-2 text-right font-mono">
                            <template v-if="row.kind === 'topup'">
                                <span class="font-semibold text-yellow-300">
                                    +{{ row.addedKwh }} kWh
                                </span>
                                <span class="block text-[10px] text-zinc-500">
                                    {{ formatIDR(row.costIdr) }}
                                </span>
                                <span
                                    v-if="row.usedKwh !== null"
                                    class="block text-[10px] text-amber-400/90">
                                    -{{ row.usedKwh }} kWh used
                                </span>
                            </template>
                            <template v-else-if="row.usedKwh !== null">
                                <span class="font-semibold text-amber-300">
                                    -{{ row.usedKwh }} kWh
                                </span>
                                <span
                                    v-if="row.estCostIdr !== null"
                                    class="block text-[10px] text-zinc-500">
                                    {{ formatIDR(row.estCostIdr) }}
                                </span>
                            </template>
                            <span
                                v-else
                                class="text-zinc-500">
                                Baseline
                            </span>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
    </div>
</template>

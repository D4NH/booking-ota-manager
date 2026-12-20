<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { ChevronDown, ListX } from '@lucide/vue';
import type { Booking } from '@/types/booking';
import { formatIDR } from '@/utils/money';
import CardTitle from '@/components/CardTitle.vue';

interface Props {
    bookings: Booking[];
}

interface ChannelEntry {
    name: string;
    count: number;
    revenue: number;
    value: number;
    percentage: number;
    color: string;
}

interface ChannelStats {
    entries: ChannelEntry[];
    totalCount: number;
    totalRevenue: number;
    total: number;
}

interface DonutSegment extends ChannelEntry {
    path: string;
    isHovered: boolean;
}

const CENTER = 50;
const RADIUS = 38;
const CHANNEL_COLORS: Record<string, string> = {
    Airbnb: '#f43f5e',
    'Booking.com': '#2563eb',
    'Tiket.com': '#06b6d4',
    'Trip.com': '#6366f1',
    Whatsapp: '#25D366',
    Other: '#71717a',
};

const { bookings } = defineProps<Props>();

const hoveredIndex = ref<number | null>(null);

const yearOptions = computed<number[]>(() => {
    const years = new Set<number>();

    for (const b of bookings) {
        if (b.checkIn && b.checkIn.length >= 4) {
            const year = Number(b.checkIn.slice(0, 4));
            if (!Number.isNaN(year)) years.add(year);
        }
    }

    if (years.size === 0) {
        years.add(new Date().getFullYear());
    }

    return Array.from(years).sort((a, b) => b - a);
});

const selectedYear = ref<number>(
    yearOptions.value.includes(new Date().getFullYear())
        ? new Date().getFullYear()
        : (yearOptions.value[0] ?? new Date().getFullYear())
);

const channelStats = computed<ChannelStats>(() => {
    const targetYearStr = String(selectedYear.value);
    const counts = new Map<string, number>();
    const revenues = new Map<string, number>();
    let totalCount = 0;
    let totalRevenue = 0;

    for (const b of bookings) {
        if (b.status === 'Unavailable') continue;
        if (!b.checkIn || b.checkIn.slice(0, 4) !== targetYearStr) continue;

        const channel = b.listing || 'Other';
        const payout = b.payout || 0;

        counts.set(channel, (counts.get(channel) ?? 0) + 1);
        revenues.set(channel, (revenues.get(channel) ?? 0) + payout);

        totalCount += 1;
        totalRevenue += payout;
    }

    const total = totalCount;

    const entries: ChannelEntry[] = Array.from(counts.entries()).map(([name, value]) => ({
        name,
        count: value,
        revenue: revenues.get(name) ?? 0,
        value,
        percentage: total > 0 ? Math.round((value / total) * 100) : 0,
        color: CHANNEL_COLORS[name] ?? CHANNEL_COLORS.Other ?? '#71717a',
    }));

    entries.sort((a, b) => b.value - a.value);
    return { entries, totalCount, totalRevenue, total };
});
const donutSegments = computed<DonutSegment[]>(() => {
    const total = channelStats.value.total || 1;
    let currentAngle = -90;

    return channelStats.value.entries.map((entry, idx) => {
        const sweep = (entry.value / total) * 360;
        const startAngle = currentAngle;
        const endAngle = currentAngle + sweep;
        currentAngle = endAngle;

        return {
            ...entry,
            path: buildArcPath(startAngle, endAngle),
            isHovered: hoveredIndex.value === idx,
        };
    });
});

watch(yearOptions, (available) => {
    if (!available.includes(selectedYear.value) && available.length > 0) {
        selectedYear.value = available[0]!;
    }
});

function polarToCartesian(angleDeg: number): { x: number; y: number } {
    const rad = (angleDeg * Math.PI) / 180;
    return {
        x: CENTER + RADIUS * Math.cos(rad),
        y: CENTER + RADIUS * Math.sin(rad),
    };
}
function buildArcPath(startAngle: number, endAngle: number): string {
    const sweep = endAngle - startAngle;
    if (sweep >= 359.999) {
        const top = polarToCartesian(-90);
        const bottom = polarToCartesian(90);
        return `M ${top.x} ${top.y} A ${RADIUS} ${RADIUS} 0 1 1 ${bottom.x} ${bottom.y} A ${RADIUS} ${RADIUS} 0 1 1 ${top.x} ${top.y}`;
    }

    const start = polarToCartesian(startAngle);
    const end = polarToCartesian(endAngle);
    const largeArcFlag = sweep > 180 ? 1 : 0;
    return `M ${start.x} ${start.y} A ${RADIUS} ${RADIUS} 0 ${largeArcFlag} 1 ${end.x} ${end.y}`;
}
function clearHighlight(): void {
    hoveredIndex.value = null;
}
</script>

<template>
    <div class="flex flex-col">
        <div class="flex items-center justify-between">
            <CardTitle>
                <template #title>Channel Distribution</template>
                <template #subtitle>Share breakdown by volume and gross revenue</template>
            </CardTitle>

            <div class="relative w-18">
                <select
                    v-model.number="selectedYear"
                    class="w-full cursor-pointer appearance-none rounded-md border border-mist-800 bg-mist-950/50 px-3 py-2 text-xs text-mist-400 transition-colors hover:border-mist-700 focus:border-lime-500 focus:outline-none">
                    <option
                        v-for="year in yearOptions"
                        :key="year"
                        :value="year"
                        class="bg-mist-900">
                        {{ year }}
                    </option>
                </select>
                <div
                    class="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2 text-mist-400">
                    <ChevronDown />
                </div>
            </div>
        </div>

        <div
            class="flex h-full min-h-60 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
            <div
                v-if="channelStats.total === 0"
                class="flex flex-1 flex-col items-center justify-center space-y-1 text-xs text-mist-400">
                <ListX :size="24" />
                <p>No data recorded for {{ selectedYear }}</p>
            </div>
            <div
                v-else
                class="flex flex-1 flex-col items-center gap-4 sm:flex-row">
                <div
                    class="relative flex h-60 w-60 shrink-0 items-center justify-center"
                    @mouseleave="clearHighlight">
                    <svg
                        class="h-full w-full"
                        viewBox="0 0 100 100">
                        <circle
                            :cx="CENTER"
                            :cy="CENTER"
                            :r="RADIUS"
                            stroke="#1c2731"
                            stroke-width="11"
                            fill="none"
                            pointer-events="none" />

                        <path
                            v-for="(seg, idx) in donutSegments"
                            :key="seg.name"
                            :d="seg.path"
                            :stroke="seg.color"
                            :stroke-width="seg.isHovered ? 14 : 11"
                            fill="none"
                            pointer-events="stroke"
                            class="cursor-pointer transition-[stroke-width,opacity] duration-200"
                            :class="{
                                'opacity-100': hoveredIndex === null || seg.isHovered,
                                'opacity-40': hoveredIndex !== null && !seg.isHovered,
                            }"
                            @mouseenter="hoveredIndex = idx"
                            @mouseleave="clearHighlight" />
                    </svg>

                    <div
                        class="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
                        <span class="font-mono text-xl font-bold">
                            {{
                                hoveredIndex !== null && channelStats.entries[hoveredIndex]
                                    ? channelStats.entries[hoveredIndex]?.count
                                    : channelStats.totalCount
                            }}
                        </span>
                        <span
                            class="mt-0.5 text-[10px] font-semibold tracking-wider text-mist-400 uppercase">
                            {{
                                hoveredIndex !== null && channelStats.entries[hoveredIndex]
                                    ? channelStats.entries[hoveredIndex]?.name
                                    : 'Total Bookings'
                            }}
                        </span>
                    </div>
                </div>

                <div class="w-full flex-1 space-y-1 overflow-y-auto">
                    <div
                        v-for="(ch, index) in channelStats.entries"
                        :key="ch.name"
                        class="cursor-pointer rounded-md px-2.5 pt-1 pb-2 text-xs transition"
                        :class="
                            hoveredIndex === index
                                ? 'bg-mist-800/80 shadow-xs'
                                : 'hover:bg-mist-800/40'
                        "
                        @mouseenter="hoveredIndex = index"
                        @mouseleave="clearHighlight">
                        <div class="flex items-center justify-between">
                            <span class="flex items-center gap-2">
                                <span
                                    class="h-2 w-2 shrink-0 rounded-full"
                                    :style="{ backgroundColor: ch.color }" />
                                <span class="font-medium text-mist-200">
                                    {{ ch.name }}
                                </span>
                                <span class="text-xs text-mist-500">&bull;</span>
                                <span class="font-mono text-[11px] text-mist-400">
                                    {{ ch.count }} stays
                                </span>
                            </span>
                            <div class="flex items-center gap-2 font-mono">
                                <span class="text-xs text-mist-300">
                                    {{ formatIDR(ch.revenue) }}
                                </span>
                                <span
                                    class="min-w-8 text-right text-[11px] font-bold text-mist-200">
                                    {{ ch.percentage }}%
                                </span>
                            </div>
                        </div>

                        <div class="mt-1.5">
                            <div class="h-1.5 w-full overflow-hidden rounded-full bg-mist-950/60">
                                <div
                                    class="h-full rounded-full transition-all duration-500"
                                    :style="{
                                        width: `${ch.percentage}%`,
                                        backgroundColor: ch.color,
                                    }" />
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>

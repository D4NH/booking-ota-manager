<script setup lang="ts">
import { computed } from 'vue';
import { getStatusMeta, type StatusMeta } from '@/config/status';
import type { BookingStatus } from '@/types/booking';

interface Props {
    status: BookingStatus | string;
    label?: string;
}

const { status, label = '' } = defineProps<Props>();

const meta = computed<StatusMeta>(() => getStatusMeta(status));
const displayLabel = computed<string>(() => label || status);
</script>

<template>
    <span
        class="inline-flex items-center gap-1.5 rounded-sm px-2 py-1 text-[11px] leading-none font-medium text-nowrap capitalize"
        :class="meta.badgeClass">
        <component
            :is="meta.icon"
            class="shrink-0"
            :class="meta.iconClass"
            :size="13" />
        <span>{{ displayLabel }}</span>
    </span>
</template>

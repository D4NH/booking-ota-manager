<script setup lang="ts">
import { useGrowthIndicator } from '@/composables/useGrowthIndicator';

interface Props {
    value?: number | null;
    invert?: boolean;
    invertArrows?: boolean;
    isRevenue?: boolean;
}

const {
    value = null,
    invert = false,
    invertArrows = false,
    isRevenue = false,
} = defineProps<Props>();

const { growthIcon, growthClass, formattedPct } = useGrowthIndicator(() => value, {
    invert: () => invert,
    invertArrows: () => invertArrows,
    isRevenue: () => isRevenue,
});
</script>

<template>
    <span
        class="inline-flex items-center font-medium"
        :class="[growthClass, isRevenue ? 'gap-0.5' : 'gap-1']">
        <component
            :is="growthIcon"
            :size="isRevenue ? 11 : 14" />
        {{ formattedPct }}
    </span>
</template>

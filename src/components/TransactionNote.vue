<script setup lang="ts">
import { computed, type Component } from 'vue';
import { RefreshCw, ArrowRightLeft } from '@lucide/vue';

interface NoteIconRule {
    id: string;
    pattern: RegExp;
    icon: Component;
    tooltip: string;
    className: string;
    stripMatch?: boolean;
}

interface Props {
    notes?: string;
}

const NOTE_RULES: readonly NoteIconRule[] = [
    {
        id: 'recurring',
        pattern: /\[RECURRING\]/i,
        icon: RefreshCw,
        tooltip: 'Recurring Commitment',
        className: 'text-lime-400',
        stripMatch: true,
    },
    {
        id: 'payout',
        pattern: /\bpayout\b/i,
        icon: ArrowRightLeft,
        tooltip: 'Owner Payout',
        className: 'text-lime-400',
    },
];

const { notes = '' } = defineProps<Props>();

const matchedRules = computed<readonly NoteIconRule[]>(() =>
    NOTE_RULES.filter((rule) => rule.pattern.test(notes))
);

const cleanNote = computed<string>(() => {
    let text = notes;
    for (const rule of NOTE_RULES) {
        if (rule.stripMatch) {
            text = text.replace(new RegExp(rule.pattern.source, 'gi'), '');
        }
    }
    return text.trim();
});
</script>

<template>
    <span class="inline-flex flex-wrap items-center gap-1.5">
        <span
            v-for="rule in matchedRules"
            :key="rule.id"
            :title="rule.tooltip"
            class="inline-flex items-center"
            :class="rule.className">
            <component :is="rule.icon" />
        </span>
        <span v-if="cleanNote">{{ cleanNote }}</span>
    </span>
</template>

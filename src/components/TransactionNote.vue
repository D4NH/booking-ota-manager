<script setup lang="ts">
import { computed, type Component } from 'vue';
import { RefreshCw, ArrowRightLeft, HandCoins, PiggyBank, Zap } from '@lucide/vue';

interface NoteIconRule {
    id: string;
    pattern: RegExp;
    icon: Component;
    size?: number;
    strokeWidth?: number;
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
    {
        id: 'loan',
        pattern: /\[LOAN\]/i,
        icon: HandCoins,
        size: 18,
        strokeWidth: 1.4,
        tooltip: 'Loan Repayment',
        className: 'text-lime-400',
        stripMatch: true,
    },
    {
        id: 'savings',
        pattern: /\[SAVINGS\]/i,
        icon: PiggyBank,
        size: 16,
        tooltip: 'Transfer to Savings',
        className: 'text-lime-400',
        stripMatch: true,
    },
    {
        id: 'pln',
        pattern: /\[PLN\b[^\]]*\]/i,
        icon: Zap,
        tooltip: 'Electricity Top-Up',
        className: 'text-amber-400',
        stripMatch: true,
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
    return text.replace(/\s{2,}/g, ' ').trim();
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
            <component
                :is="rule.icon"
                :size="rule.size"
                :stroke-width="rule.strokeWidth" />
        </span>
        <span v-if="cleanNote">{{ cleanNote }}</span>
    </span>
</template>

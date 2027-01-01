<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { BanknoteCheck } from '@lucide/vue';
import { useBookingSync } from '@/composables/useBookingSync';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { useBookingStore } from '@/stores/useBookingStore';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { usePropertyStore } from '@/stores/usePropertyStore';
import type { Booking } from '@/types/booking';
import type { OwnerTransfer, TransferTargetAccount } from '@/types/finance';
import { getCurrentDate } from '@/utils/date';
import {
    calculateOwnerPayout,
    calculateTotalOwnerPayout,
    extractBookingIdFromNotes,
} from '@/utils/finance';

import AppButton from '@/components/ui/AppButton.vue';
import AppModal from '@/components/ui/AppModal.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface DropdownOption<T = string> {
    label: string;
    value: T;
}

interface TransferFieldErrors {
    sourcePropertyId: string;
    date: string;
    amount: string;
}

interface Props {
    initialTransfer?: Partial<Omit<OwnerTransfer, 'id'>> | null;
    bookingToComplete?: Booking | null;
}

const TARGET_OPTIONS: readonly DropdownOption<TransferTargetAccount>[] = [
    { label: 'Citra / Danh', value: 'Split' },
    { label: 'Citra Ayu Wardani', value: 'Citra Ayu Wardani' },
    { label: 'Danh Nguyen', value: 'Danh Nguyen' },
];
const SINGLE_OWNERS: ReadonlySet<TransferTargetAccount> = new Set([
    'Danh Nguyen',
    'Citra Ayu Wardani',
]);

const { initialTransfer = null, bookingToComplete = null } = defineProps<Props>();
const emit = defineEmits<{
    closed: [];
}>();
const isOpen = defineModel<boolean>({ default: false });

const bookingStore = useBookingStore();
const financeStore = useFinanceStore();
const propertyStore = usePropertyStore();
const { isLoading } = storeToRefs(financeStore);
const { sortedProperties } = storeToRefs(propertyStore);
const { markBookingComplete } = useBookingSync();
const { executeOwnerTransfer } = useFinanceSync();

const sourcePropertyId = ref<string>('piyungan');
const targetAccount = ref<TransferTargetAccount>('Split');
const amount = ref<number | null>(null);
const date = ref<string>(getCurrentDate());
const notes = ref<string>('');
const isSubmitting = ref<boolean>(false);
const hasAttemptedSubmit = ref<boolean>(false);
const submitAttemptCount = ref<number>(0);

const sourceOptions = computed<DropdownOption[]>(() => {
    const options: DropdownOption[] = sortedProperties.value.map((p) => ({
        label: p.name,
        value: p.id,
    }));

    const currentId = sourcePropertyId.value;
    if (currentId && !options.some((opt) => opt.value === currentId)) {
        options.unshift({ label: currentId, value: currentId });
    }

    return options;
});
const isBothMode = computed<boolean>(() => targetAccount.value === 'Split');
const isBusy = computed<boolean>(() => isLoading.value || isSubmitting.value);
const fieldErrors = computed<TransferFieldErrors>(() => {
    const show = hasAttemptedSubmit.value;
    return {
        sourcePropertyId: show && !sourcePropertyId.value ? 'Select a source entity' : '',
        date: show && !date.value ? 'Select a date' : '',
        amount: show && !(Number(amount.value) > 0) ? 'Enter a valid amount' : '',
    };
});
const hasValidationErrors = computed<boolean>(() => Object.values(fieldErrors.value).some(Boolean));
const isSingleOwner = computed<boolean>(() => SINGLE_OWNERS.has(targetAccount.value));
const baseGrossPayout = computed<number | null>(() => {
    const gross = Number(bookingToComplete?.payout) || 0;
    return gross > 0 ? gross : null;
});
const amountInputLabel = computed<string>(() => {
    if (isBothMode.value) {
        return baseGrossPayout.value !== null ? 'Payout Amount (15% Each)' : 'Payout Amount (Each)';
    }
    if (isSingleOwner.value && baseGrossPayout.value !== null) {
        return 'Payout Amount (30% Total)';
    }
    return 'Amount';
});

watch(
    () => [isOpen.value, initialTransfer] as const,
    ([open, prefill]) => {
        if (!open) return;

        hasAttemptedSubmit.value = false;
        submitAttemptCount.value = 0;
        sourcePropertyId.value = prefill?.sourcePropertyId || 'piyungan';
        targetAccount.value = prefill?.targetAccount || 'Split';
        amount.value = prefill?.amount ?? null;
        date.value = prefill?.date || getCurrentDate();
        notes.value = prefill?.notes || '';
    },
    { immediate: true, flush: 'sync' }
);
watch(targetAccount, (nextTarget, prevTarget) => {
    const gross = baseGrossPayout.value;
    if (!isOpen.value || gross === null) return;

    const prevExpected = getSuggestedPayout(gross, prevTarget);
    const nextExpected = getSuggestedPayout(gross, nextTarget);

    if (prevExpected !== null && nextExpected !== null && Number(amount.value) === prevExpected) {
        amount.value = nextExpected;
    }
});

function getSuggestedPayout(gross: number, target: TransferTargetAccount): number | null {
    if (target === 'Split') return calculateOwnerPayout(gross);
    if (SINGLE_OWNERS.has(target)) return calculateTotalOwnerPayout(gross);
    return null;
}
function handleClosed(): void {
    emit('closed');
}
async function handleTransfer(): Promise<void> {
    if (isSubmitting.value) return;

    hasAttemptedSubmit.value = true;
    if (hasValidationErrors.value) {
        submitAttemptCount.value += 1;
        return;
    }

    isSubmitting.value = true;
    const targetDate = date.value;

    try {
        const success = await executeOwnerTransfer({
            sourcePropertyId: sourcePropertyId.value,
            targetAccount: targetAccount.value,
            amount: Number(amount.value),
            date: targetDate,
            notes: notes.value.trim(),
        });

        if (success) {
            const memoBookingId = extractBookingIdFromNotes(notes.value) || notes.value.trim();
            const targetBooking =
                bookingToComplete ??
                (memoBookingId
                    ? bookingStore.bookings.find(
                          (b) =>
                              b.bookingId === memoBookingId &&
                              b.propertyId === sourcePropertyId.value &&
                              b.listing !== 'Unavailable' &&
                              b.status !== 'Completed'
                      )
                    : undefined);

            if (targetBooking && targetBooking.status !== 'Completed') {
                await markBookingComplete(targetBooking);
            }
            financeStore.selectedMonth = targetDate.slice(0, 7);
            amount.value = null;
            notes.value = '';
            isOpen.value = false;
            emit('closed');
        }
    } finally {
        isSubmitting.value = false;
    }
}
</script>

<template>
    <AppModal
        v-model="isOpen"
        title="Transfer Funds"
        subtitle="Creates an outflow / inflow under transactions and a permanent Transfers entry"
        :busy="isBusy"
        @closed="handleClosed">
        <form
            id="property-transfer-form"
            class="space-y-6 pt-6"
            novalidate
            @submit.prevent="handleTransfer">
            <p
                v-if="bookingToComplete"
                class="mb-2 rounded-md border border-lime-500/25 bg-lime-500/10 px-3 py-2 text-center text-xs text-lime-300">
                Booking <span class="font-bold">{{ bookingToComplete.guestName }}</span> will be
                marked <span class="font-bold">Completed</span> once this payout succeeds
            </p>

            <SelectDropdown
                v-model="sourcePropertyId"
                input-label="Source Entity"
                placeholder="Select source"
                required
                :error="fieldErrors.sourcePropertyId"
                :shake-key="submitAttemptCount"
                :options="sourceOptions" />

            <SelectDropdown
                v-model="targetAccount"
                input-label="Target Account"
                placeholder="Select account"
                required
                :options="TARGET_OPTIONS" />

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DatePicker
                    v-model="date"
                    input-label="Date"
                    required
                    :error="fieldErrors.date"
                    :shake-key="submitAttemptCount"
                    :select-today-by-default="true" />

                <TextInput
                    id="payout"
                    v-model.number="amount"
                    :input-label="amountInputLabel"
                    type="number"
                    min="1"
                    placeholder="100000"
                    required
                    :error="fieldErrors.amount"
                    :shake-key="submitAttemptCount">
                    <template #icon>
                        <BanknoteCheck :size="17" />
                    </template>
                </TextInput>
            </div>

            <TextInput
                id="notes"
                v-model.trim="notes"
                input-label="Transfer Memo"
                type="text"
                placeholder="..." />
        </form>

        <template #footer="{ close }">
            <div class="flex justify-end gap-2">
                <AppButton
                    label="Cancel"
                    variant="text"
                    :disabled="isBusy"
                    @click="close" />
                <AppButton
                    form="property-transfer-form"
                    type="submit"
                    :disabled="isBusy"
                    :label="
                        isSubmitting ? 'Saving...' : isBothMode ? 'Payout Both' : 'Confirm Payout'
                    ">
                    <template
                        v-if="isSubmitting"
                        #icon>
                        <span
                            class="mx-1 h-3 w-3 animate-spin rounded-full border-2 border-zinc-900 border-t-transparent" />
                    </template>
                </AppButton>
            </div>
        </template>
    </AppModal>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { Coins } from '@lucide/vue';
import { useBookingSync } from '@/composables/useBookingSync';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { usePropertyStore } from '@/stores/usePropertyStore';
import type { Booking } from '@/types/booking';
import type { OwnerTransfer, TransferTargetAccount } from '@/types/finance';
import { getCurrentDate } from '@/utils/date';

import AppButton from '@/components/ui/AppButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface DropdownOption<T = string> {
    label: string;
    value: T;
}

interface Props {
    initialTransfer?: Partial<Omit<OwnerTransfer, 'id'>> | null;
    bookingToComplete?: Booking | null;
}

const TARGET_OPTIONS: readonly DropdownOption<TransferTargetAccount>[] = [
    { label: 'Shared Household', value: 'Shared' },
    { label: 'Citra / Danh', value: 'Split' },
    { label: 'Citra Ayu Wardani', value: 'Citra Ayu Wardani' },
    { label: 'Danh Nguyen', value: 'Danh Nguyen' },
];

const { initialTransfer = null, bookingToComplete = null } = defineProps<Props>();
const emit = defineEmits<{
    closed: [];
}>();
const isOpen = defineModel<boolean>({ default: false });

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
const isValid = computed<boolean>(
    () => Boolean(sourcePropertyId.value) && Number(amount.value) > 0 && Boolean(date.value)
);

watch(
    () => [isOpen.value, initialTransfer] as const,
    ([open, prefill]) => {
        if (!open) return;

        sourcePropertyId.value = prefill?.sourcePropertyId || 'piyungan';
        targetAccount.value = prefill?.targetAccount || 'Split';
        amount.value = prefill?.amount ?? null;
        date.value = prefill?.date || getCurrentDate();
        notes.value = prefill?.notes || '';
    },
    { immediate: true }
);

function handleClosed(): void {
    emit('closed');
}
async function handleTransfer(): Promise<void> {
    if (isSubmitting.value || !isValid.value) return;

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
            if (bookingToComplete && bookingToComplete.status !== 'Completed') {
                await markBookingComplete(bookingToComplete);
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
    <BaseModal
        v-model="isOpen"
        title="Transfer Funds"
        subtitle="Creates an outflow under Property Ledger, an inflow under the target ledger, and a permanent Transfers audit entry."
        :busy="isBusy"
        @closed="handleClosed">
        <form
            id="property-transfer-form"
            class="space-y-4 pt-1"
            @submit.prevent="handleTransfer">
            <p
                v-if="bookingToComplete"
                class="rounded-md border border-lime-500/25 bg-lime-500/10 px-3 py-2 text-xs text-lime-300">
                Booking <strong>{{ bookingToComplete.bookingId }}</strong> ({{
                    bookingToComplete.guestName
                }}) will be marked <strong>Completed</strong> once this payout succeeds.
            </p>

            <SelectDropdown
                v-model="sourcePropertyId"
                input-label="Source Entity"
                placeholder="Select source"
                :options="sourceOptions" />

            <SelectDropdown
                v-model="targetAccount"
                input-label="Target Account"
                placeholder="Select account"
                :options="TARGET_OPTIONS" />

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DatePicker
                    v-model="date"
                    input-label="Date"
                    :select-today-by-default="true" />

                <TextInput
                    id="payout"
                    v-model.number="amount"
                    :input-label="isBothMode ? 'Payout Amount (Each)' : 'Amount'"
                    type="number"
                    min="1"
                    placeholder="100000"
                    required>
                    <template #icon>
                        <Coins />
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
                    :disabled="isBusy || !isValid"
                    :label="
                        isSubmitting ? 'Saving...' : isBothMode ? 'Payout Both' : 'Confirm Payout'
                    ">
                    <template
                        v-if="isSubmitting"
                        #icon>
                        <span
                            class="mx-1 h-3 w-3 animate-spin rounded-full border-2 border-mist-900 border-t-transparent" />
                    </template>
                </AppButton>
            </div>
        </template>
    </BaseModal>
</template>

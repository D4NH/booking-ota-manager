<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { Coins, X } from '@lucide/vue';
import { useEscapeKey } from '@/composables/useEscapeKey';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { PROPERTY_LIST } from '@/config/properties';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { getCurrentDate } from '@/utils/date';
import type { OwnerTransfer, TransferTargetAccount } from '@/types/finance';

import AppButton from '@/components/ui/AppButton.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface DropdownOption<T = string> {
    label: string;
    value: T;
}

interface Props {
    initialTransfer?: Partial<Omit<OwnerTransfer, 'id'>> | null;
}

const SOURCE_OPTIONS: readonly DropdownOption<string>[] = PROPERTY_LIST.map((p) => ({
    label: p.name,
    value: p.id,
}));
const TARGET_OPTIONS: readonly DropdownOption<TransferTargetAccount>[] = [
    { label: 'Shared Household', value: 'Shared' },
    { label: 'Citra / Danh', value: 'Split' },
    { label: 'Citra Ayu Wardani', value: 'Citra Ayu Wardani' },
    { label: 'Danh Nguyen', value: 'Danh Nguyen' },
];

const { initialTransfer = null } = defineProps<Props>();
const emit = defineEmits<{
    closed: [];
}>();
const isOpen = defineModel<boolean>({ default: false });

const financeStore = useFinanceStore();
const { isLoading } = storeToRefs(financeStore);
const { executeOwnerTransfer } = useFinanceSync();
useEscapeKey(closeModal, {
    enabled: isOpen,
    disabled: () => isLoading.value || isSubmitting.value,
});

const sourcePropertyId = ref<string>('piyungan');
const targetAccount = ref<TransferTargetAccount>('Split');
const amount = ref<number | null>(null);
const date = ref<string>(getCurrentDate());
const notes = ref<string>('');
const isSubmitting = ref<boolean>(false);

const isBothMode = computed<boolean>(() => targetAccount.value === 'Split');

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

function closeModal(): void {
    isOpen.value = false;
    emit('closed');
}
async function handleTransfer(): Promise<void> {
    if (isSubmitting.value || !amount.value || !date.value) return;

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
            financeStore.selectedMonth = targetDate.slice(0, 7);
            amount.value = null;
            notes.value = '';
            closeModal();
        }
    } finally {
        setTimeout(() => {
            isSubmitting.value = false;
        }, 1000);
    }
}
</script>

<template>
    <Teleport to="body">
        <div
            v-if="isOpen"
            class="fixed inset-0 z-50 flex items-center justify-center bg-mist-950/75 backdrop-blur-sm">
            <div
                class="w-full max-w-2xl animate-in space-y-4 overflow-hidden rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md duration-150 zoom-in-95 fade-in">
                <div
                    class="-mt-4 -mr-4 -ml-4 flex items-center justify-between border-b border-mist-800 bg-mist-950/60 p-4">
                    <h2 class="text-base font-semibold">Transfer Funds</h2>
                    <AppButton
                        variant="icon"
                        @click="closeModal">
                        <template #icon>
                            <X />
                        </template>
                    </AppButton>
                </div>

                <p class="text-xs leading-relaxed text-mist-400">
                    Transfers create a 3-way record: An outflow under Property Ledger, an inflow
                    under the target ledger, and a permanent entry in the Transfers audit table.
                </p>

                <form
                    class="max-h-[80vh] space-y-4 overflow-y-auto"
                    @submit.prevent="handleTransfer">
                    <SelectDropdown
                        v-model="sourcePropertyId"
                        input-label="Source Entity"
                        placeholder="Select source"
                        :options="SOURCE_OPTIONS" />

                    <SelectDropdown
                        v-model="targetAccount"
                        input-label="Target Account"
                        placeholder="Select account"
                        :options="TARGET_OPTIONS" />

                    <div class="grid grid-cols-2 gap-4">
                        <DatePicker
                            v-model="date"
                            input-label="Date"
                            :width="311"
                            :select-today-by-default="true" />

                        <TextInput
                            id="payout"
                            v-model.number="amount"
                            :input-label="isBothMode ? 'Payout Amount' : 'Amount'"
                            type="number"
                            min="1"
                            placeholder="100.000"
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

                    <div class="flex justify-end space-x-2">
                        <AppButton
                            label="Cancel"
                            variant="text"
                            @click="closeModal" />
                        <AppButton
                            type="submit"
                            :disabled="isLoading || isSubmitting"
                            :label="isBothMode ? 'Payout Both' : 'Confirm Payout'">
                            <template
                                v-if="isSubmitting"
                                #icon>
                                <span
                                    class="mx-1 h-3 w-3 animate-spin rounded-full border-2 border-mist-900 border-t-transparent" />
                            </template>
                            <span v-if="isSubmitting">Saving..</span>
                        </AppButton>
                    </div>
                </form>
            </div>
        </div>
    </Teleport>
</template>

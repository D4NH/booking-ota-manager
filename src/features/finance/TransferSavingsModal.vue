<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { storeToRefs } from 'pinia';
import { toast } from 'vue-toastflow';
import { Coins, HardDrive, IdCard, X } from '@lucide/vue';
import { useEscapeKey } from '@/composables/useEscapeKey';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type { AggregatedSavingsAccount, PersonalOwner } from '@/types/finance';
import { formatIDR, formatEUR } from '@/utils/money';
import { getCurrentDate } from '@/utils/date';

import AppButton from '@/components/ui/AppButton.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface Props {
    preselectedKey?: string;
    owner?: PersonalOwner | 'Shared';
}

interface SelectOption<T = string> {
    label: string;
    value: T;
}

interface TransferFormState {
    sourceKey: string;
    targetOwner: PersonalOwner | 'Shared';
    amount: number | '';
    date: string;
    notes: string;
}

const TARGET_OPTIONS: readonly SelectOption<PersonalOwner | 'Shared'>[] = [
    { label: 'Citra Ayu Wardani', value: 'Citra Ayu Wardani' },
    { label: 'Danh Nguyen', value: 'Danh Nguyen' },
    { label: 'Shared', value: 'Shared' },
];

const { preselectedKey = '', owner = 'Danh Nguyen' } = defineProps<Props>();
const emit = defineEmits<{
    closed: [];
}>();
const isOpen = defineModel<boolean>({ default: false });

const route = useRoute();
useEscapeKey(closeModal, {
    enabled: isOpen,
    disabled: () => isSubmitting.value,
});
const financeStore = useFinanceStore();
const { dynamicSavingsAccounts } = storeToRefs(financeStore);
const { addPersonalTransaction, addSharedTransaction } = useFinanceSync();

const isSubmitting = ref<boolean>(false);
const transferForm = ref<TransferFormState>({
    sourceKey: '',
    targetOwner: resolveActiveOwner(),
    amount: '',
    date: getCurrentDate(),
    notes: '',
});

const activeOwner = computed<PersonalOwner | 'Shared'>(() => resolveActiveOwner());
const scopedSourceAccounts = computed<AggregatedSavingsAccount[]>(() => {
    const allAccounts = dynamicSavingsAccounts.value;
    const ownerAccounts = allAccounts.filter((acc) => acc.owner === activeOwner.value);
    return ownerAccounts.length > 0 ? ownerAccounts : allAccounts;
});
const accountOptions = computed<SelectOption[]>(() =>
    scopedSourceAccounts.value.map((account) => ({
        label: `${account.owner} (${account.institution}) - ${account.currency === 'IDR' ? formatIDR(account.balance) : formatEUR(account.balance)}`,
        value: account.key,
    }))
);
const selectedSourceAccount = computed<AggregatedSavingsAccount | undefined>(() =>
    dynamicSavingsAccounts.value.find((acc) => acc.key === transferForm.value.sourceKey)
);

watch(
    () => [isOpen.value, preselectedKey, owner, route.query.user] as const,
    ([open]) => {
        if (!open) return;

        const targetOwner = resolveActiveOwner();
        const defaultSource = preselectedKey || scopedSourceAccounts.value[0]?.key || '';

        transferForm.value = {
            sourceKey: defaultSource,
            targetOwner,
            amount: '',
            date: getCurrentDate(),
            notes: '',
        };
    },
    { immediate: true }
);

function resolveActiveOwner(): PersonalOwner | 'Shared' {
    if (owner) return owner;

    const queryUser = String(route.query.user || '').toLowerCase();
    if (queryUser === 'citra') return 'Citra Ayu Wardani';
    if (queryUser === 'shared') return 'Shared';
    return 'Danh Nguyen';
}
function closeModal(): void {
    isOpen.value = false;
    emit('closed');
}
async function executeSavingsTransfer(): Promise<void> {
    if (isSubmitting.value) return;

    const source = selectedSourceAccount.value;
    const amountNum = Number(transferForm.value.amount);

    if (!source || !amountNum || amountNum <= 0) {
        toast.warning({
            title: 'Invalid Amount',
            description: 'Please enter a valid transfer amount greater than 0.',
        });
        return;
    }

    if (amountNum > source.balance) {
        toast.error({
            title: 'Insufficient Balance',
            description: `Transfer amount exceeds available balance (${formatIDR(source.balance)}).`,
        });
        return;
    }

    isSubmitting.value = true;
    try {
        const cleanDate = transferForm.value.date || getCurrentDate();
        const customNote = transferForm.value.notes?.trim();

        const debitNote = [`Withdrawal to ${transferForm.value.targetOwner} checking`, customNote]
            .filter(Boolean)
            .join(' | ');

        const debitOk = await addPersonalTransaction({
            owner: source.owner,
            type: 'expense',
            category: 'Savings',
            amount: -Math.abs(amountNum),
            date: cleanDate,
            notes: debitNote,
            savingsInstitution: source.institution,
        });

        if (!debitOk) return;

        const creditNote = [
            `Transferred from ${source.owner} ${source.institution} savings`,
            customNote,
        ]
            .filter(Boolean)
            .join(' | ');

        const creditOk =
            transferForm.value.targetOwner === 'Shared'
                ? await addSharedTransaction({
                      type: 'income',
                      category: 'Other',
                      amount: Math.abs(amountNum),
                      date: cleanDate,
                      notes: creditNote,
                  })
                : await addPersonalTransaction({
                      owner: transferForm.value.targetOwner,
                      type: 'income',
                      category: 'Other',
                      amount: Math.abs(amountNum),
                      date: cleanDate,
                      notes: creditNote,
                  });

        if (creditOk) {
            closeModal();
        }
    } finally {
        isSubmitting.value = false;
    }
}
</script>

<template>
    <Teleport to="body">
        <transition
            enter-active-class="transition ease-out duration-150"
            enter-from-class="opacity-0"
            enter-to-class="opacity-100"
            leave-active-class="transition ease-in duration-100"
            leave-from-class="opacity-100"
            leave-to-class="opacity-0">
            <div
                v-if="isOpen"
                class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-mist-950/75 p-4 backdrop-blur-xs">
                <div
                    class="w-full max-w-xl animate-in space-y-4 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-lg duration-150 zoom-in-95 fade-in">
                    <div
                        class="-mt-4 -mr-4 -ml-4 flex items-center justify-between rounded-t-md border-b border-mist-800 bg-mist-950/60 p-4">
                        <h2 class="ml-1 text-base font-semibold">Transfer Savings</h2>
                        <AppButton
                            variant="icon"
                            @click="closeModal">
                            <template #icon>
                                <X />
                            </template>
                        </AppButton>
                    </div>

                    <form
                        class="space-y-4 text-xs"
                        @submit.prevent="executeSavingsTransfer">
                        <SelectDropdown
                            v-model="transferForm.sourceKey"
                            input-label="Savings Account"
                            :options="accountOptions">
                            <template #icon>
                                <HardDrive />
                            </template>
                        </SelectDropdown>

                        <SelectDropdown
                            v-model="transferForm.targetOwner"
                            input-label="Target Owner"
                            :options="TARGET_OPTIONS">
                            <template #icon>
                                <IdCard />
                            </template>
                        </SelectDropdown>

                        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <DatePicker
                                v-model="transferForm.date"
                                input-label="Date"
                                :width="265"
                                :select-today-by-default="true" />
                            <TextInput
                                id="transferAmount"
                                v-model.number="transferForm.amount"
                                input-label="Amount"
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
                            id="transferNotes"
                            v-model.trim="transferForm.notes"
                            input-label="Notes / Reference"
                            type="text"
                            placeholder="Allocation for vacation" />

                        <div class="flex justify-end gap-2">
                            <AppButton
                                label="Cancel"
                                variant="text"
                                @click="closeModal" />
                            <AppButton
                                color="blue"
                                type="submit"
                                :disabled="
                                    isSubmitting ||
                                    !selectedSourceAccount ||
                                    !(Number(transferForm.amount) > 0)
                                "
                                :label="isSubmitting ? 'Processing...' : 'Transfer'">
                                <template
                                    v-if="isSubmitting"
                                    #icon>
                                    <span
                                        class="mx-1 h-3 w-3 animate-spin rounded-full border-2 border-mist-900 border-t-transparent" />
                                </template>
                            </AppButton>
                        </div>
                    </form>
                </div>
            </div>
        </transition>
    </Teleport>
</template>

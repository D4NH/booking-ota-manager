<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { storeToRefs } from 'pinia';
import { BanknoteCheck, HardDrive, IdCard } from '@lucide/vue';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type { AggregatedSavingsAccount, PersonalOwner } from '@/types/finance';
import { getCurrentDate } from '@/utils/date';
import { formatEUR, formatIDR } from '@/utils/money';

import AppButton from '@/components/ui/AppButton.vue';
import AppModal from '@/components/ui/AppModal.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface Props {
    preselectedKey?: string;
    owner?: PersonalOwner | 'Shared';
}

interface SelectOption<T = string> {
    label: string;
    value: T;
}

interface TransferSavingsFieldErrors {
    sourceKey: string;
    date: string;
    amount: string;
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

const { preselectedKey = '', owner = null } = defineProps<Props>();
const emit = defineEmits<{
    closed: [];
}>();
const isOpen = defineModel<boolean>({ default: false });

const route = useRoute();
const financeStore = useFinanceStore();
const { dynamicSavingsAccounts } = storeToRefs(financeStore);
const { addPersonalTransaction, addSharedTransaction } = useFinanceSync();

const isSubmitting = ref<boolean>(false);
const hasAttemptedSubmit = ref<boolean>(false);
const submitAttemptCount = ref<number>(0);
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
        label: `${account.owner} (${account.institution}) - ${formatBalance(account)}`,
        value: account.key,
    }))
);
const selectedSourceAccount = computed<AggregatedSavingsAccount | undefined>(() =>
    dynamicSavingsAccounts.value.find((acc) => acc.key === transferForm.value.sourceKey)
);
const fieldErrors = computed<TransferSavingsFieldErrors>(() => {
    const show = hasAttemptedSubmit.value;
    const source = selectedSourceAccount.value;
    const amountNum = Number(transferForm.value.amount);

    let amountError = '';
    if (show && !(amountNum > 0)) {
        amountError = 'Enter a valid amount';
    } else if (show && source && amountNum > source.balance) {
        amountError = `Exceeds balance (${formatBalance(source)})`;
    }

    return {
        sourceKey: show && !source ? 'Select a savings account' : '',
        date: show && !transferForm.value.date ? 'Select a date' : '',
        amount: amountError,
    };
});
const hasValidationErrors = computed<boolean>(() => Object.values(fieldErrors.value).some(Boolean));

watch(
    () => [isOpen.value, preselectedKey, owner, route.query.user] as const,
    ([open]) => {
        if (!open) return;

        hasAttemptedSubmit.value = false;
        submitAttemptCount.value = 0;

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
    { immediate: true, flush: 'sync' }
);

function formatBalance(account: AggregatedSavingsAccount): string {
    return account.currency === 'EUR' ? formatEUR(account.balance) : formatIDR(account.balance);
}
function resolveActiveOwner(): PersonalOwner | 'Shared' {
    if (owner) return owner;

    const queryUser = String(route.query.user || '').toLowerCase();
    if (queryUser === 'citra') return 'Citra Ayu Wardani';
    if (queryUser === 'shared') return 'Shared';
    return 'Danh Nguyen';
}
function handleClosed(): void {
    emit('closed');
}
async function executeSavingsTransfer(): Promise<void> {
    if (isSubmitting.value) return;

    hasAttemptedSubmit.value = true;
    const source = selectedSourceAccount.value;
    if (hasValidationErrors.value || !source) {
        submitAttemptCount.value += 1;
        return;
    }

    const amountNum = Number(transferForm.value.amount);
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
        title="Transfer Savings"
        :busy="isSubmitting"
        @closed="handleClosed">
        <form
            id="transfer-savings-form"
            class="space-y-6 pt-6"
            novalidate
            @submit.prevent="executeSavingsTransfer">
            <SelectDropdown
                v-model="transferForm.sourceKey"
                input-label="Savings Account"
                required
                :error="fieldErrors.sourceKey"
                :shake-key="submitAttemptCount"
                :options="accountOptions">
                <template #icon>
                    <HardDrive />
                </template>
            </SelectDropdown>

            <SelectDropdown
                v-model="transferForm.targetOwner"
                input-label="Target Owner"
                required
                :options="TARGET_OPTIONS">
                <template #icon>
                    <IdCard />
                </template>
            </SelectDropdown>

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DatePicker
                    v-model="transferForm.date"
                    input-label="Date"
                    required
                    :error="fieldErrors.date"
                    :shake-key="submitAttemptCount"
                    :select-today-by-default="true" />
                <TextInput
                    id="transferAmount"
                    v-model.number="transferForm.amount"
                    input-label="Amount"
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
                id="transferNotes"
                v-model.trim="transferForm.notes"
                input-label="Notes / Reference"
                type="text"
                placeholder="Allocation for vacation" />
        </form>

        <template #footer="{ close }">
            <div class="flex justify-end gap-2">
                <AppButton
                    label="Cancel"
                    variant="text"
                    :disabled="isSubmitting"
                    @click="close" />
                <AppButton
                    form="transfer-savings-form"
                    color="blue"
                    type="submit"
                    :disabled="isSubmitting"
                    :label="isSubmitting ? 'Processing...' : 'Transfer'">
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

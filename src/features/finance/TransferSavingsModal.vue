<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { storeToRefs } from 'pinia';
import { toast } from 'vue-toastflow';
import { Coins, HardDrive, IdCard } from '@lucide/vue';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type { AggregatedSavingsAccount, PersonalOwner } from '@/types/finance';
import { getCurrentDate } from '@/utils/date';
import { formatEUR, formatIDR } from '@/utils/money';

import AppButton from '@/components/ui/AppButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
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
const isValid = computed<boolean>(
    () => Boolean(selectedSourceAccount.value) && Number(transferForm.value.amount) > 0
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
function handleClosed(): void {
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
        const formattedBalance =
            source.currency === 'IDR' ? formatIDR(source.balance) : formatEUR(source.balance);
        toast.error({
            title: 'Insufficient Balance',
            description: `Transfer amount exceeds available balance (${formattedBalance}).`,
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
        title="Transfer Savings"
        :busy="isSubmitting"
        @closed="handleClosed">
        <form
            id="transfer-savings-form"
            class="space-y-6 pt-6"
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
                    :select-today-by-default="true" />
                <TextInput
                    id="transferAmount"
                    v-model.number="transferForm.amount"
                    input-label="Amount"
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
                    :disabled="isSubmitting || !isValid"
                    :label="isSubmitting ? 'Processing...' : 'Transfer'">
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

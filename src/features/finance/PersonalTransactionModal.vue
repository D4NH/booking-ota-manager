<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { Coins, Trash, X } from '@lucide/vue';
import { useEscapeKey } from '@/composables/useEscapeKey';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { getCurrentDate, getPreviousMonthName } from '@/utils/date';
import {
    CATEGORIES_PERSONAL,
    CATEGORIES_SHARED,
    type TransactionType,
    type PersonalFinance,
    type SharedFinance,
    type PersonalOwner,
    type LoanAccount,
    type OwnerLoanSummary,
    type LoanActionMode,
    type ActiveLoan,
} from '@/types/finance';

import AppButton from '@/components/ui/AppButton.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import TextInput from '@/components/ui/TextInput.vue';
import LoanDetailsCard from '@/features/finance/LoanDetailsCard.vue';

interface Props {
    owner?: PersonalOwner | 'Shared';
    itemToEdit?: PersonalFinance | SharedFinance | null;
    activeLoans?: OwnerLoanSummary[];
    initialLoanPreset?: {
        mode: LoanActionMode;
        loanKey?: string;
    } | null;
}

interface SelectOption<T = string> {
    label: string;
    value: T;
}

interface MappedActiveLoan extends ActiveLoan {
    rawCounterparty: LoanAccount;
}

const DEFAULT_PERSONAL_CATEGORY = 'Food & Drinks';
const DEFAULT_SHARED_CATEGORY = 'Groceries';
const FLEXIBLE_TYPE_CATEGORIES = new Set<string>(['loan', 'other', 'creditcard', 'investments']);
const SAVINGS_INSTITUTION_OPTIONS: SelectOption[] = [
    { label: 'BCA', value: 'BCA' },
    { label: 'Jago', value: 'Jago' },
    { label: 'Seabank', value: 'Seabank' },
    { label: 'Mandiri', value: 'Mandiri' },
];
const BASE_ENTRY_TYPES: SelectOption[] = [
    { label: 'Income', value: 'income' },
    { label: 'Expense', value: 'expense' },
];
const LOAN_ACCOUNTS: readonly SelectOption<LoanAccount>[] = [
    { label: 'Danh Nguyen', value: 'Danh Nguyen' },
    { label: 'Citra Ayu Wardani', value: 'Citra Ayu Wardani' },
    { label: 'Shared', value: 'Shared' },
];

const {
    owner = 'Danh Nguyen',
    itemToEdit = null,
    activeLoans = [],
    initialLoanPreset = null,
} = defineProps<Props>();
const emit = defineEmits<{
    closed: [];
    'delete-item': [PersonalFinance | SharedFinance];
}>();
const isOpen = defineModel<boolean>({ default: false });

useEscapeKey(closeModal, {
    enabled: isOpen,
    disabled: () => isSubmitting.value,
});

const financeStore = useFinanceStore();
const {
    addPersonalTransaction,
    addSharedTransaction,
    editPersonalTransaction,
    editSharedTransaction,
    executePeerLoan,
} = useFinanceSync();
const { isLoading } = storeToRefs(financeStore);

const formType = ref<TransactionType>('expense');
const formCategory = ref<string>(DEFAULT_PERSONAL_CATEGORY);
const formSavingsInstitution = ref<string>('BCA');
const formLoanMode = ref<LoanActionMode>('lend');
const formLoanCounterparty = ref<LoanAccount>(getDefaultLoanCounterparty(owner));
const formSelectedLoanKey = ref<string | null>(null);
const formAmount = ref<number | null>(null);
const formDate = ref<string>(getCurrentDate());
const formNotes = ref<string>('');
const isSubmitting = ref<boolean>(false);

const isEditing = computed<boolean>(() => Boolean(itemToEdit));
const isSavingsCategory = computed<boolean>(
    () => formCategory.value.trim().toLowerCase() === 'savings'
);
const isLoanEntry = computed<boolean>(
    () => !isEditing.value && formCategory.value.trim().toLowerCase() === 'loan'
);
const isTypeDisabled = computed<boolean>(
    () =>
        isLoanEntry.value || !FLEXIBLE_TYPE_CATEGORIES.has(formCategory.value.trim().toLowerCase())
);
const activeAccountLabel = computed<string>(
    () => LOAN_ACCOUNTS.find((acc) => acc.value === owner)?.label ?? owner
);
const loanCounterpartyList = computed<{ id: LoanAccount; name: string }[]>(() =>
    LOAN_ACCOUNTS.filter((acc) => acc.value !== owner).map((acc) => ({
        id: acc.value,
        name: acc.label,
    }))
);
const mappedActiveLoans = computed<MappedActiveLoan[]>(() =>
    activeLoans.map((loan) => {
        const counterpartyLabel =
            LOAN_ACCOUNTS.find((acc) => acc.value === loan.counterparty)?.label ??
            loan.counterparty;
        const isReceivable = loan.remainingBalance > 0;

        return {
            id: loan.key,
            label: isReceivable
                ? `${counterpartyLabel} owes ${activeAccountLabel.value}`
                : `${activeAccountLabel.value} owes ${counterpartyLabel}`,
            counterparty: counterpartyLabel,
            rawCounterparty: loan.counterparty,
            direction: isReceivable ? 'receivable' : 'payable',
            remainingBalance: Math.abs(loan.remainingBalance),
        };
    })
);
const selectedLoan = computed<MappedActiveLoan | undefined>(() =>
    mappedActiveLoans.value.find((loan) => loan.id === formSelectedLoanKey.value)
);
const availableEntryTypes = computed<SelectOption[]>(() => {
    if (itemToEdit?.type === 'fixed_cost') {
        return [...BASE_ENTRY_TYPES, { label: 'Fixed Cost', value: 'fixed_cost' }];
    }
    return BASE_ENTRY_TYPES;
});
const availableCategories = computed<SelectOption[]>(() => {
    const baseList: readonly string[] =
        owner === 'Shared' ? CATEGORIES_SHARED : CATEGORIES_PERSONAL;
    const options: SelectOption[] = baseList.map((category) => ({
        label: category,
        value: category,
    }));
    const existingCategory = itemToEdit?.category?.trim();
    if (existingCategory && !baseList.includes(existingCategory)) {
        options.unshift({
            label: existingCategory,
            value: existingCategory,
        });
    }
    return options;
});
const defaultCategory = computed<string>(() =>
    owner === 'Shared' ? DEFAULT_SHARED_CATEGORY : DEFAULT_PERSONAL_CATEGORY
);
const submitButtonLabel = computed<string>(() => {
    if (isEditing.value) return 'Save Changes';
    if (!isLoanEntry.value) return 'Add Entry';
    if (formLoanMode.value === 'payback') return 'Record Payback';
    if (formLoanMode.value === 'borrow') return 'Record Borrowed';
    return 'Create Loan';
});

watch(
    () => [isOpen.value, itemToEdit, owner, initialLoanPreset] as const,
    ([open, item, currentOwner, preset]) => {
        if (!open) return;

        if (item) {
            formType.value = item.type;
            formCategory.value = item.category || defaultCategory.value;
            formAmount.value = item.amount;
            formDate.value = item.date;
            formNotes.value = item.notes || '';
            formSavingsInstitution.value =
                'savingsInstitution' in item && item.savingsInstitution
                    ? item.savingsInstitution
                    : 'BCA';
        } else if (preset) {
            formCategory.value = 'Loan';
            formLoanMode.value =
                preset.mode === 'payback' && mappedActiveLoans.value.length === 0
                    ? 'lend'
                    : preset.mode;
            formLoanCounterparty.value = getDefaultLoanCounterparty(currentOwner);
            formSelectedLoanKey.value = preset.loanKey ?? mappedActiveLoans.value[0]?.id ?? null;
            formAmount.value = null;
            formDate.value = getCurrentDate();
            formNotes.value = '';
        } else {
            formType.value = 'expense';
            formCategory.value = defaultCategory.value;
            formSavingsInstitution.value = 'BCA';
            formLoanMode.value = mappedActiveLoans.value.length > 0 ? 'payback' : 'lend';
            formLoanCounterparty.value = getDefaultLoanCounterparty(currentOwner);
            formSelectedLoanKey.value = mappedActiveLoans.value[0]?.id ?? null;
            formAmount.value = null;
            formDate.value = getCurrentDate();
            formNotes.value = '';
        }
    },
    { immediate: true }
);
watch(formCategory, (newCat, oldCat) => {
    const normalized = newCat?.trim().toLowerCase() || '';
    const prevNormalized = oldCat?.trim().toLowerCase() || '';

    if (isEditing.value && newCat === itemToEdit?.category) {
        return;
    }

    if (!FLEXIBLE_TYPE_CATEGORIES.has(normalized)) {
        formType.value = 'expense';
    }

    if (!isEditing.value) {
        const autoNote = getCreditcardAutoNote();

        if (normalized === 'creditcard') {
            if (!formNotes.value.trim()) {
                formNotes.value = autoNote;
            }
        } else if (prevNormalized === 'creditcard' && formNotes.value === autoNote) {
            formNotes.value = '';
        }
    }

    if (normalized === 'loan') {
        if (formLoanCounterparty.value === owner) {
            formLoanCounterparty.value = getDefaultLoanCounterparty(owner);
        }
        if (!formSelectedLoanKey.value) {
            formSelectedLoanKey.value = mappedActiveLoans.value[0]?.id ?? null;
        }
    }
});
watch(
    [isLoanEntry, formLoanMode, selectedLoan],
    ([isLoan, mode, loan]) => {
        if (!isLoan) return;

        if (mode === 'lend') {
            formType.value = 'expense';
        } else if (mode === 'borrow') {
            formType.value = 'income';
        } else if (mode === 'payback') {
            formType.value = loan?.direction === 'payable' ? 'expense' : 'income';
        }
    },
    { immediate: true }
);

function getDefaultLoanCounterparty(activeOwner: PersonalOwner | 'Shared'): LoanAccount {
    if (activeOwner === 'Danh Nguyen') return 'Citra Ayu Wardani';
    if (activeOwner === 'Citra Ayu Wardani') return 'Danh Nguyen';
    return 'Danh Nguyen';
}
function getCreditcardAutoNote(): string {
    return `Debt ${getPreviousMonthName()}`;
}
function closeModal(): void {
    isOpen.value = false;
    emit('closed');
}
async function submitRecord(): Promise<void> {
    if (isSubmitting.value || !formAmount.value || formAmount.value <= 0 || !formDate.value) {
        return;
    }

    isSubmitting.value = true;
    const resolvedCategory = formCategory.value.trim() || defaultCategory.value;
    const resolvedAmount = Number(formAmount.value);
    const resolvedNotes = formNotes.value.trim();
    const resolvedInstitution = isSavingsCategory.value ? formSavingsInstitution.value : undefined;

    try {
        let success = false;

        if (isEditing.value && itemToEdit) {
            if (owner === 'Shared') {
                success = await editSharedTransaction(itemToEdit.id, {
                    type: formType.value,
                    category: resolvedCategory,
                    amount: resolvedAmount,
                    date: formDate.value,
                    notes: resolvedNotes,
                });
            } else {
                success = await editPersonalTransaction(itemToEdit.id, {
                    owner,
                    type: formType.value,
                    category: resolvedCategory,
                    amount: resolvedAmount,
                    date: formDate.value,
                    notes: resolvedNotes,
                    savingsInstitution: resolvedInstitution,
                });
            }
        } else if (isLoanEntry.value) {
            const isRepayment = formLoanMode.value === 'payback';
            let fromOwner: LoanAccount;
            let toOwner: LoanAccount;

            if (isRepayment && selectedLoan.value) {
                const otherParty = selectedLoan.value.rawCounterparty;
                fromOwner = selectedLoan.value.direction === 'receivable' ? otherParty : owner;
                toOwner = selectedLoan.value.direction === 'receivable' ? owner : otherParty;
            } else {
                fromOwner = formLoanMode.value === 'borrow' ? formLoanCounterparty.value : owner;
                toOwner = formLoanMode.value === 'borrow' ? owner : formLoanCounterparty.value;
            }

            success = await executePeerLoan({
                fromOwner,
                toOwner,
                amount: resolvedAmount,
                date: formDate.value,
                isRepayment,
                notes: resolvedNotes || undefined,
            });
        } else if (owner === 'Shared') {
            success = await addSharedTransaction({
                type: formType.value,
                category: resolvedCategory,
                amount: resolvedAmount,
                date: formDate.value,
                notes: resolvedNotes,
            });
        } else {
            success = await addPersonalTransaction({
                owner,
                type: formType.value,
                category: resolvedCategory,
                amount: resolvedAmount,
                date: formDate.value,
                notes: resolvedNotes,
                savingsInstitution: resolvedInstitution,
            });
        }

        if (success) {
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
                        <h2 class="ml-1 text-base font-semibold">
                            {{ isEditing ? 'Edit Entry for' : 'Add Entry for' }} {{ owner }}
                        </h2>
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
                        @submit.prevent="submitRecord">
                        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <SelectDropdown
                                v-model="formType"
                                input-label="Transaction Type"
                                :disabled="isTypeDisabled"
                                :options="availableEntryTypes" />
                            <SelectDropdown
                                v-model="formCategory"
                                input-label="Category"
                                :options="availableCategories" />
                        </div>

                        <div
                            v-if="isSavingsCategory"
                            class="space-y-1.5 rounded-md border border-mist-800 bg-mist-950/70 p-3">
                            <SelectDropdown
                                v-model="formSavingsInstitution"
                                input-label="Destination Savings Account"
                                :options="SAVINGS_INSTITUTION_OPTIONS" />
                            <p class="font-mono text-[11px] text-mist-400">
                                Inflows automatically update your Savings breakdown.
                            </p>
                        </div>

                        <LoanDetailsCard
                            v-if="isLoanEntry"
                            v-model:mode="formLoanMode"
                            v-model:counterparty-id="formLoanCounterparty"
                            v-model:selected-loan-id="formSelectedLoanKey"
                            :active-loans="mappedActiveLoans"
                            :counterparties="loanCounterpartyList" />

                        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <DatePicker
                                v-model="formDate"
                                select-today-by-default
                                input-label="Date" />
                            <TextInput
                                id="personalAmount"
                                v-model.number="formAmount"
                                :input-label="formCategory === 'Loan' ? 'Loan Amount' : 'Amount'"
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
                            id="personalNotes"
                            v-model.trim="formNotes"
                            input-label="Notes"
                            type="text"
                            placeholder="Description, reference..." />

                        <div
                            class="flex gap-3"
                            :class="isEditing ? 'justify-between' : 'justify-end'">
                            <AppButton
                                v-if="isEditing && itemToEdit"
                                label="Delete entry"
                                variant="text"
                                color="rose"
                                class="-ml-2"
                                @click="emit('delete-item', itemToEdit)">
                                <template #icon>
                                    <Trash />
                                </template>
                            </AppButton>

                            <div class="flex justify-end gap-2">
                                <AppButton
                                    label="Cancel"
                                    variant="text"
                                    @click="closeModal" />
                                <AppButton
                                    type="submit"
                                    :disabled="
                                        isLoading || isSubmitting || !(Number(formAmount) > 0)
                                    "
                                    :label="submitButtonLabel">
                                    <template
                                        v-if="isSubmitting"
                                        #icon>
                                        <span
                                            class="mx-1 h-3 w-3 animate-spin rounded-full border-2 border-mist-900 border-t-transparent" />
                                    </template>
                                    <span v-if="isSubmitting">Submitting..</span>
                                </AppButton>
                            </div>
                        </div>
                    </form>
                </div>
            </div>
        </transition>
    </Teleport>
</template>

export type PropertyFinanceType = 'income' | 'expense';
export type PropertyCategory =
    | 'Payout'
    | 'Cleaning'
    | 'Maintenance'
    | 'Electricity'
    | 'Internet'
    | 'Owner Payout Outflow'
    | 'Other'
    | (string & {});

export interface PropertyFinance {
    id: string;
    propertyId: string;
    bookingId?: string;
    type: PropertyFinanceType;
    category: PropertyCategory;
    amount: number;
    date: string;
    notes: string;
    targetAccount?: TransferTargetAccount;
    createdAt?: string;
}

export interface FinanceProperty {
    id: string;
    name: string;
    address: string;
}

export type Property = FinanceProperty;

export const PERSONAL_OWNERS = ['Danh Nguyen', 'Citra Ayu Wardani'] as const;
export type PersonalOwner = (typeof PERSONAL_OWNERS)[number];
export const ACCOUNT_OWNERS = [...PERSONAL_OWNERS, 'Shared'] as const;
export const TRANSACTION_TYPES = ['income', 'fixed_cost', 'expense'] as const;
export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export const CATEGORIES_PERSONAL = [
    'Creditcard',
    'Food & Drinks',
    'Gifts',
    'Groceries',
    'Healthcare',
    'House',
    'Insurance',
    'Investments',
    'Loan',
    'Miscellaneous',
    'Savings',
    'Shopping',
    'Subscriptions',
    'Travel & Transport',
    'Utilities',
] as const;

export const CATEGORIES_SHARED = [
    'Creditcard',
    'Food & Drinks',
    'Gifts',
    'Groceries',
    'Healthcare',
    'House',
    'Insurance',
    'Investments',
    'Kirana',
    'Loan',
    'Miscellaneous',
    'Savings',
    'Shopping',
    'Subscriptions',
    'Travel & Transport',
    'Utilities',
] as const;

export type PersonalCategory = (typeof CATEGORIES_PERSONAL)[number] | (string & {});
export type SharedCategory = (typeof CATEGORIES_SHARED)[number] | (string & {});

export type SavingsCurrency = 'IDR' | 'EUR';

export interface PersonalFinance {
    id: string;
    owner: PersonalOwner;
    type: TransactionType;
    category: PersonalCategory;
    amount: number;
    date: string;
    notes: string;
    savingsInstitution?: string;
    currency?: SavingsCurrency;
    goldWeightGrams?: number;
    createdAt?: string;
}

export interface PersonalSavings {
    id: string;
    owner: PersonalOwner | 'Shared';
    institution: string;
    accountNumber?: string;
    balance: number;
    updatedAt: string;
    notes?: string;
    currency?: SavingsCurrency;
}

export interface AggregatedSavingsAccount {
    key: string;
    owner: PersonalFinance['owner'];
    institution: string;
    balance: number;
    lastUpdated: string;
    transactionCount: number;
    currency: SavingsCurrency;
}

export interface SharedFinance {
    id: string;
    type: TransactionType;
    category: SharedCategory;
    amount: number;
    date: string;
    notes: string;
    savingsInstitution?: string;
    goldWeightGrams?: number;
    createdAt?: string;
}

export const TRANSFER_TARGET_ACCOUNTS = [...ACCOUNT_OWNERS, 'Split'] as const;
export type TransferTargetAccount = (typeof TRANSFER_TARGET_ACCOUNTS)[number];
export interface OwnerTransfer {
    id: string;
    sourcePropertyId: string;
    targetAccount: TransferTargetAccount;
    amount: number;
    date: string;
    notes: string;
}

export interface MonthlyBudgetSummary {
    month: string;
    propertyRevenue: number;
    propertyExpenses: number;
    propertyNetProfit: number;
    danhIncome: number;
    danhFixedCosts: number;
    danhExpenses: number;
    danhNetBalance: number;
    citraIncome: number;
    citraFixedCosts: number;
    citraExpenses: number;
    citraNetBalance: number;
    sharedIncome: number;
    sharedFixedCosts: number;
    sharedExpenses: number;
    sharedNetBalance: number;
    totalOwnerDraws: number;
}

export const GOLD_TYPES = ['Antam', 'UBS', 'Semar', 'Digital Pegadaian', 'Pluang'] as const;
export type GoldType = (typeof GOLD_TYPES)[number];

export interface GoldAsset {
    id: string;
    owner: PersonalOwner | 'Shared';
    type: GoldType;
    weightGrams: number;
    buyPriceTotal: number;
    purchaseDate: string;
    certificateNumber?: string;
    notes?: string;
}

export interface BrandGoldBreakdown {
    brand: string;
    weightGrams: number;
    buyPriceTotal: number;
    valuation: number;
    unrealizedPnL: number;
    pctOfTotal: number;
    certificateCount: number;
    color: string;
}

export interface AccountGoldBreakdown {
    owner: PersonalOwner | 'Shared';
    label: string;
    badgeClass: string;
    weightGrams: number;
    buyPriceTotal: number;
    valuation: number;
    unrealizedPnL: number;
    pnLPct: number;
    pctOfTotal: number;
    certificateCount: number;
    brands: BrandGoldBreakdown[];
}

export const RECURRENCE_FREQUENCIES = ['monthly', 'yearly'] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];
export const RECURRENCE_TARGET_LEDGERS = ['Property', 'Personal', 'Shared'] as const;
export type RecurrenceTargetLedger = (typeof RECURRENCE_TARGET_LEDGERS)[number];

export interface RecurringTemplate {
    id: string;
    targetLedger: RecurrenceTargetLedger;
    owner?: PersonalOwner;
    propertyId?: string;
    type: TransactionType;
    category: string;
    amount: number;
    dueDayOfMonth: number;
    dueMonthOfYear?: number;
    frequency: RecurrenceFrequency;
    active: boolean;
    notes?: string;
}

export interface ProjectedRecurringItem extends RecurringTemplate {
    cycleMonth: string;
    dueDate: string;
    isSettled: boolean;
    matchedTransactionId?: string;
}

export const SBN_SERIES = ['SR022-T3', 'SR022-T5', 'SR021', 'ORI026'] as const;
export type SbnSeries = (typeof SBN_SERIES)[number];

export interface SbnInvestment {
    id: string;
    series: SbnSeries;
    owner: PersonalOwner | 'Shared';
    principalAmount: number;
    couponRatePct: number;
    taxRatePct: number;
    issueDate: string;
    maturityDate: string;
    payoutDayOfMonth: number;
    active: boolean;
    notes?: string;
}

export interface InvestmentPortfolioSummary {
    sbnTotalPrincipal: number;
    sbnMonthlyGrossYield: number;
    sbnMonthlyNetYield: number;
    sbnTotalCollectedYield: number;
    goldTotalGrams: number;
    goldTotalCostBasis: number;
    goldCurrentValuation: number;
    goldUnrealizedPnL: number;
    goldPnLPct: number;
    totalPortfolioValue: number;
}

export interface AccountSbnBreakdown {
    owner: PersonalOwner | 'Shared';
    label: string;
    badgeClass: string;
    principalAmount: number;
    monthlyGrossYield: number;
    monthlyNetYield: number;
    totalCollectedYield: number;
    pctOfTotal: number;
    activeCount: number;
    investments: SbnInvestment[];
}

export interface SavingGoal {
    id: string;
    name: string;
    owner: PersonalOwner | 'Shared';
    targetAmount: number;
    priority?: number;
    deadline?: string;
    notes?: string;
}

export interface ComputedSavingGoal extends SavingGoal {
    allocatedAmount: number;
    progressPct: number;
    isCompleted: boolean;
    remainingAmount: number;
}

export interface OwnerFinancialMetrics {
    inflow: number;
    outflow: number;
    savings: number;
    loan: number;
    net: number;
    prevInflow: number;
    prevOutflow: number;
    revenueGrowthPct: number | null;
    expenseGrowthPct: number | null;
    propertyShare15Pct: number;
    propertyPayoutReceived: number;
    potentialPropertyIncome: number;
    annualInflow: number;
    annualOutflow: number;
    annualSavings: number;
    annualNet: number;
}

export interface PropertyFinancialMetrics {
    revenue: number;
    expenses: number;
    netProfit: number;
    ownerDraws: number;
    prevRevenue: number;
    prevExpenses: number;
    prevRevenueAfterDraws: number;
    revenueAfterDraws: number;
    netProfitAfterDraws: number;
    danhShare: number;
    citraShare: number;
    revenueGrowthPct: number | null;
    revenueAfterDrawsGrowthPct: number | null;
    expenseGrowthPct: number | null;
    annualRevenue: number;
    annualRevenueAfterDraws: number;
    annualExpenses: number;
    annualNetProfitAfterDraws: number;
}

export type OwnerMonthlyMetrics = OwnerFinancialMetrics;
export type PropertyMonthlyMetrics = PropertyFinancialMetrics;

export type LoanAccount = PersonalOwner | 'Shared';

export interface OwnerLoanSummary {
    key: string;
    owner: LoanAccount;
    counterparty: LoanAccount;
    totalLentOrBorrowed: number;
    totalRepaid: number;
    remainingBalance: number;
    progressPct: number;
}

export type LoanActionMode = 'lend' | 'borrow' | 'payback';

export interface LoanFormState {
    mode: LoanActionMode;
    counterpartyId: string;
    selectedLoanId: string | null;
}

export interface ActiveLoan {
    id: string;
    label: string;
    counterparty: string;
    direction: 'receivable' | 'payable';
    remainingBalance: number;
}

export type MeterReadingType = 'PLN' | 'Water';

export interface MeterReading {
    id: string;
    timestamp: string;
    date: string;
    propertyId: string;
    type: MeterReadingType;
    reading: number;
    notes?: string;
}

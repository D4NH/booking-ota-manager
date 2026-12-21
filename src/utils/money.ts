export type CurrencyCode = 'IDR' | 'EUR';

const rupiahFormatter = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
});

const euroFormatter = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
});

/**
 * Formats a number to Indonesian Rupiah (7460057 -> "Rp 7.460.057")
 */
export function formatIDR(value: number): string {
    const num = Number(value) || 0;
    const prefix = num < 0 ? '-Rp ' : 'Rp ';
    return `${prefix}${rupiahFormatter.format(Math.abs(num))}`;
}

/**
 * Formats a number to Euro using period for thousands and comma for decimals
 * (1250.5 -> "€ 1.250,50")
 */
export function formatEUR(value: number): string {
    const num = Number(value) || 0;
    const prefix = num < 0 ? '-€ ' : '€ ';
    return `${prefix}${euroFormatter.format(Math.abs(num))}`;
}

/**
 * Formats a number using the specified currency ('IDR' or 'EUR').
 */
export function formatCurrency(value: number, currency: CurrencyCode = 'IDR'): string {
    return currency === 'EUR' ? formatEUR(value) : formatIDR(value);
}

/**
 * Formats numbers specifically for compact chart axes and labels.
 * Examples:
 *   0          -> "0"
 *   500_000    -> "500rb"
 *   1_000_000  -> "1jt"
 *   1_500_000  -> "1.5jt"
 *   10_000_000 -> "10jt"
 */
export function formatChartCurrency(value: number): string {
    if (value === 0) return '0';

    if (Math.abs(value) >= 1_000_000) {
        const formatted = (value / 1_000_000).toFixed(1);
        return `${formatted.replace(/\.0$/, '')}jt`;
    }

    if (Math.abs(value) >= 1_000) {
        const formatted = (value / 1_000).toFixed(1);
        return `${formatted.replace(/\.0$/, '')}rb`;
    }

    return value.toString();
}

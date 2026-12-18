/**
 * Formats a count with the appropriate singular or plural label.
 *
 * @param count - The numeric value to display and evaluate. Defaults to `0` if `null` or `undefined`.
 * @param singular - The singular form of the word (used when `count` is `1`).
 * @param plural - The plural form of the word. Defaults to appending `"s"` to `singular`.
 * @returns The formatted string combining the count and the matching word (e.g., `"2 Bathrooms"`).
 *
 * @example
 * pluralize(1, 'Bathroom');          // "1 Bathroom"
 * pluralize(3, 'Bathroom');          // "3 Bathrooms"
 * pluralize(2, 'Person', 'People');  // "2 People"
 */

export function pluralize(
    count: number | null | undefined,
    singular: string,
    plural: string = `${singular}s`
): string {
    const safeCount = count ?? 0;
    return `${safeCount} ${safeCount === 1 ? singular : plural}`;
}

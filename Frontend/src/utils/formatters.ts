/**
 * Formats a number with commas as thousand separators
 * @param value - The number to format
 * @returns Formatted number string
 */
export function formatNumber(value: number): string {
  if (value == null || isNaN(value)) return '0';
  return value.toLocaleString('en-US');
}

/**
 * Formats a number as currency with commas as thousand separators
 * @param value - The number to format
 * @param locale - Optional locale code ('au' for AUD, 'kr' for KRW). Defaults to 'au'.
 * @returns Formatted currency string
 */
export function formatCurrency(value: number, locale: 'au' | 'kr' = 'au', maximumFractionDigits = 0): string {
  if (value == null || isNaN(value)) return locale === 'kr' ? '₩0' : '$0';
  if (locale === 'kr') {
    return value.toLocaleString('ko-KR', {
      style: 'currency',
      currency: 'KRW',
      minimumFractionDigits: 0,
      maximumFractionDigits
    });
  }
  return value.toLocaleString('en-AU', { 
    style: 'currency', 
    currency: 'AUD',
    minimumFractionDigits: 0,
    maximumFractionDigits
  });
}

/**
 * Parses a formatted number string back into a number
 * @param value - The formatted string to parse
 * @returns Parsed number value
 */
export function parseFormattedNumber(value: string): number {
  // Remove currency symbol, commas and other non-numeric characters except decimal point
  const cleanValue = value.replace(/[^0-9.-]/g, '');
  const parsedValue = parseFloat(cleanValue);
  return isNaN(parsedValue) ? 0 : parsedValue;
}

/**
 * Formats a decimal value as a percentage string, eliminating floating point precision issues
 * @param value - The decimal value to format (e.g., 0.03 for 3%)
 * @returns Formatted percentage string without trailing zeros
 */
export function formatPercentage(value: number): string {
  if (value == null || isNaN(value)) return '0';
  
  // Convert to percentage and round to 2 decimal places to eliminate precision errors
  const percentage = Math.round((value * 100) * 100) / 100;
  
  // Format with up to 2 decimal places, removing trailing zeros
  return percentage.toString();
}

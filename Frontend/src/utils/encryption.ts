import CryptoJS from 'crypto-js';

// Generate a stable device-based key for client-side encryption (localStorage only)
// This provides protection against casual browsing but is not cryptographically secure
function generateSessionKey(): string {
  const userAgent = navigator.userAgent;
  const deviceId = localStorage.getItem('deviceId') || Math.random().toString(36);

  // Store device ID in localStorage so it persists across browser sessions
  if (!localStorage.getItem('deviceId')) {
    localStorage.setItem('deviceId', deviceId);
  }

  // Create a deterministic but device-specific key
  return CryptoJS.SHA256(userAgent + deviceId).toString();
}

/**
 * Encrypts sensitive data before storing in localStorage
 * @param data The data object to encrypt
 * @returns Encrypted string
 */
export function encryptSensitiveData<T>(data: T): string {
  // First, try to stringify the data to check for circular references
  let jsonString: string;
  try {
    jsonString = JSON.stringify(data);
  } catch (jsonError) {
    console.warn('Failed to encrypt data, storing unencrypted:', jsonError);
    return '{}'; // Return empty object JSON if stringify fails
  }

  try {
    const key = generateSessionKey();
    const encrypted = CryptoJS.AES.encrypt(jsonString, key).toString();
    
    // Add a prefix to identify encrypted data
    return 'encrypted:' + encrypted;
  } catch (error) {
    console.warn('Failed to encrypt data, storing unencrypted:', error);
    // If encryption fails but stringify worked, return the JSON string
    return jsonString;
  }
}

/**
 * Decrypts sensitive data from localStorage
 * @param encryptedData The encrypted string from localStorage
 * @returns Decrypted data object or null if decryption fails
 */
export function decryptSensitiveData<T>(encryptedData: string): T | null {
  try {
    // Check if data is encrypted
    if (!encryptedData.startsWith('encrypted:')) {
      // Legacy unencrypted data - parse as JSON
      return JSON.parse(encryptedData);
    }
    
    const key = generateSessionKey();
    const encryptedContent = encryptedData.substring('encrypted:'.length);
    const decrypted = CryptoJS.AES.decrypt(encryptedContent, key);
    const jsonString = decrypted.toString(CryptoJS.enc.Utf8);
    
    if (!jsonString) {
      console.warn('Failed to decrypt data - key mismatch or corrupted data');
      return null;
    }
    
    return JSON.parse(jsonString);
  } catch (error) {
    console.warn('Failed to decrypt data:', error);
    return null;
  }
}

/**
 * Securely stores sensitive data in localStorage with encryption
 * @param key The localStorage key
 * @param data The data to store
 */
export function setSecureItem<T>(key: string, data: T): void {
  const encrypted = encryptSensitiveData(data);
  localStorage.setItem(key, encrypted);
}

/**
 * Securely retrieves sensitive data from localStorage with decryption
 * @param key The localStorage key
 * @returns Decrypted data or null if not found or decryption fails
 */
export function getSecureItem<T>(key: string): T | null {
  const stored = localStorage.getItem(key);
  if (!stored) return null;
  
  return decryptSensitiveData<T>(stored);
}

/**
 * Removes sensitive data from localStorage
 * @param key The localStorage key
 */
export function removeSecureItem(key: string): void {
  localStorage.removeItem(key);
}

/**
 * Clears all encrypted financial data from localStorage
 */
export function clearAllSecureData(): void {
  // Remove known encrypted data keys
  removeSecureItem('financial-input');
  // Clear device key to invalidate any remaining encrypted data
  localStorage.removeItem('deviceId');
}

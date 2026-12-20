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

// Prefix that marks a stored value as encrypted. A value without it was written
// by an earlier version of the app as plaintext JSON.
const ENCRYPTED_PREFIX = 'encrypted:';

/**
 * Encrypts sensitive data before storing in localStorage
 * @param data The data object to encrypt
 * @returns Encrypted string, or null when the data cannot be encrypted. It is never returned as plaintext.
 */
export function encryptSensitiveData<T>(data: T): string | null {
  // First, try to stringify the data to check for circular references
  let jsonString: string;
  try {
    jsonString = JSON.stringify(data);
  } catch (jsonError) {
    console.warn('Failed to encrypt data, it will not be stored:', jsonError);
    return null;
  }

  try {
    const key = generateSessionKey();
    const encrypted = CryptoJS.AES.encrypt(jsonString, key).toString();
    
    return ENCRYPTED_PREFIX + encrypted;
  } catch (error) {
    console.warn('Failed to encrypt data, it will not be stored:', error);
    return null;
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
 * Securely stores sensitive data in localStorage, in encrypted form only
 * @param key The localStorage key
 * @param data The data to store
 * @returns True when the data was stored. False when it could not be encrypted: nothing is written, so the plan is never stored as plaintext.
 */
export function setSecureItem<T>(key: string, data: T): boolean {
  const encrypted = encryptSensitiveData(data);
  if (encrypted === null) {
    return false;
  }

  localStorage.setItem(key, encrypted);
  return true;
}

/**
 * Checks whether a stored value is still in the plaintext format of an earlier version
 * @param key The localStorage key
 * @returns True when the value exists and is not encrypted
 */
export function isPlaintextItem(key: string): boolean {
  const stored = localStorage.getItem(key);
  return stored !== null && !stored.startsWith(ENCRYPTED_PREFIX);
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

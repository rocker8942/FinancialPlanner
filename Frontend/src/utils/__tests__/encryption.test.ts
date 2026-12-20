import { describe, it, expect, beforeEach, vi } from 'vitest';
import { 
  encryptSensitiveData, 
  decryptSensitiveData, 
  setSecureItem, 
  getSecureItem,
  isPlaintextItem,
  removeSecureItem,
  clearAllSecureData
} from '../encryption';

// Mock localStorage with stateful store so generateSessionKey() returns consistent keys
const localStorageStore: Record<string, string> = {};
const localStorageMock = {
  getItem: vi.fn((key: string) => localStorageStore[key] ?? null),
  setItem: vi.fn((key: string, value: string) => { localStorageStore[key] = value; }),
  removeItem: vi.fn((key: string) => { delete localStorageStore[key]; }),
  clear: vi.fn(() => { Object.keys(localStorageStore).forEach(k => delete localStorageStore[k]); }),
};

// Mock sessionStorage
const sessionStorageMock = {
  getItem: vi.fn(),
  setItem: vi.fn(),
  removeItem: vi.fn(),
  clear: vi.fn(),
};

// Mock navigator.userAgent
Object.defineProperty(navigator, 'userAgent', {
  value: 'Mozilla/5.0 (Test Browser)',
  configurable: true
});

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock
});

Object.defineProperty(window, 'sessionStorage', {
  value: sessionStorageMock
});

describe('Encryption Utilities', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Clear stateful localStorage store between tests
    Object.keys(localStorageStore).forEach(k => delete localStorageStore[k]);
    // Re-install stateful implementations (mockReturnValue in tests can override them)
    localStorageMock.getItem.mockImplementation((key: string) => localStorageStore[key] ?? null);
    localStorageMock.setItem.mockImplementation((key: string, value: string) => { localStorageStore[key] = value; });
    localStorageMock.removeItem.mockImplementation((key: string) => { delete localStorageStore[key]; });
    // Mock consistent session ID for testing
    sessionStorageMock.getItem.mockReturnValue('test-session-id');
  });

  describe('Basic Encryption/Decryption', () => {
    it('should encrypt and decrypt simple data', () => {
      const testData = { salary: 100000, savings: 50000 };
      
      const encrypted = encryptSensitiveData(testData)!;
      expect(encrypted).toContain('encrypted:');
      expect(encrypted).not.toContain('100000'); // Should not contain plaintext data
      
      const decrypted = decryptSensitiveData(encrypted);
      expect(decrypted).toEqual(testData);
    });

    it('should handle complex financial data', () => {
      const complexData = {
        propertyAssets: 800000,
        savings: 200000,
        mortgageBalance: 400000,
        mortgageRate: 0.055,
        salary: 120000,
        partnerSalary: 90000,
        expenses: 80000,
        currentAge: 35,
        relationshipStatus: 'couple' as const,
        isHomeowner: true
      };

      const encrypted = encryptSensitiveData(complexData)!;
      const decrypted = decryptSensitiveData(encrypted);
      
      expect(decrypted).toEqual(complexData);
    });

    it('should return null for corrupted encrypted data', () => {
      const corrupted = 'encrypted:invalid_base64_data';
      const result = decryptSensitiveData(corrupted);
      expect(result).toBeNull();
    });

    it('should handle legacy unencrypted data', () => {
      const legacyData = { salary: 50000 };
      const jsonString = JSON.stringify(legacyData);
      
      const result = decryptSensitiveData(jsonString);
      expect(result).toEqual(legacyData);
    });
  });

  describe('Secure Storage Functions', () => {
    it('should store and retrieve encrypted data', () => {
      const testData = { salary: 75000, expenses: 45000 };
      const key = 'test-key';

      setSecureItem(key, testData);
      
      // Verify localStorage.setItem was called with encrypted data
      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        key, 
        expect.stringContaining('encrypted:')
      );

      // Stateful mock already stores the encrypted value via setItem implementation
      const retrieved = getSecureItem(key);
      expect(retrieved).toEqual(testData);
    });

    it('should return null for non-existent keys', () => {
      localStorageMock.getItem.mockReturnValue(null as unknown as string);
      
      const result = getSecureItem('non-existent-key');
      expect(result).toBeNull();
    });

    it('should remove secure items', () => {
      removeSecureItem('test-key');
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('test-key');
    });

    it('should clear all secure data', () => {
      clearAllSecureData();
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('financial-input');
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('deviceId');
    });
  });

  describe('Error Handling', () => {
    it('should return null when the data cannot be stringified', () => {
      // Mock CryptoJS to fail
      const circularObj: any = {};
      circularObj.self = circularObj; // Create circular reference
      
      const result = encryptSensitiveData(circularObj);
      expect(result).toBeNull();
    });

    it('should store nothing and report failure when encryption fails', () => {
      // The key comes from localStorage, so denied storage access fails the encryption
      localStorageMock.getItem.mockImplementation(() => { throw new Error('Access is denied'); });

      const stored = setSecureItem('test-key', { salary: 75000 });

      expect(stored).toBe(false);
      expect(localStorageMock.setItem).not.toHaveBeenCalled();
      expect(Object.keys(localStorageStore)).toHaveLength(0);
    });

    it('should keep the saved value when new data cannot be encrypted', () => {
      setSecureItem('test-key', { salary: 75000 });
      const savedValue = localStorageStore['test-key'];
      localStorageMock.getItem.mockImplementation(() => { throw new Error('Access is denied'); });

      const stored = setSecureItem('test-key', { salary: 90000 });

      expect(stored).toBe(false);
      expect(localStorageStore['test-key']).toBe(savedValue);
    });

    it('should report a value of an earlier version as plaintext', () => {
      expect(isPlaintextItem('test-key')).toBe(false);

      setSecureItem('test-key', { salary: 75000 });
      expect(isPlaintextItem('test-key')).toBe(false);

      localStorageStore['test-key'] = JSON.stringify({ salary: 75000 });
      expect(isPlaintextItem('test-key')).toBe(true);
    });

    it('should handle decryption failures gracefully', () => {
      const invalidData = 'encrypted:clearly_not_valid_encryption';
      const result = decryptSensitiveData(invalidData);
      expect(result).toBeNull();
    });
  });

  describe('Session Key Generation', () => {
    it('should generate consistent keys within the same session', () => {
      const testData1 = { test: 'data1' };
      const testData2 = { test: 'data2' };
      
      // Mock consistent session ID
      sessionStorageMock.getItem.mockReturnValue('consistent-session-id');
      
      const encrypted1 = encryptSensitiveData(testData1)!;
      const encrypted2 = encryptSensitiveData(testData2)!;
      
      // Both should decrypt successfully with the same key
      const decrypted1 = decryptSensitiveData(encrypted1);
      const decrypted2 = decryptSensitiveData(encrypted2);
      
      expect(decrypted1).toEqual(testData1);
      expect(decrypted2).toEqual(testData2);
    });
  });
});

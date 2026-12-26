<template>
  <div class="house-purchase-form">
    <!-- Toggle -->
    <div class="toggle-row">
      <label class="toggle-label">
        <input
          type="checkbox"
          class="toggle-checkbox"
          :checked="modelValue.enabled"
          @change="toggleEnabled(($event.target as HTMLInputElement).checked)"
        />
        <span class="toggle-text">{{ $t('form.house.toggle') }}</span>
      </label>
    </div>

    <!-- Detail fields (visible when enabled) -->
    <div v-if="modelValue.enabled" class="fields">
      <FormInputWithButtons
        field-id="purchaseAge"
        :label="$t('form.house.purchase_age')"
        :value="modelValue.purchaseAge"
        @update:value="update('purchaseAge', $event)"
      />
      <FormInputWithButtons
        field-id="purchasePrice"
        :label="$t('form.house.purchase_price')"
        :value="modelValue.purchasePrice"
        :format-value="value => formatCurrency(value, localeStore.locale, 12)"
        :parse-value="value => parsePlannerNumber(value, 'currency')"
        :increment-step="1000"
        @update:value="update('purchasePrice', $event)"
      />
      <FormInputWithButtons
        field-id="downPaymentPercent"
        :label="$t('form.house.down_payment')"
        :value="modelValue.downPaymentPercent"
        :format-value="value => `${value}%`"
        :parse-value="value => parsePlannerNumber(value.replace(/%$/, '').trim())"
        @update:value="update('downPaymentPercent', $event)"
      />

      <!-- Computed summary -->
      <div class="summary">
        <div class="summary-row">
          <span class="summary-label">{{ $t('form.house.down_payment_amount') }}</span>
          <span class="summary-value">{{ fmt(downPaymentAmount) }}</span>
        </div>
        <div class="summary-row">
          <span class="summary-label">{{ $t('form.house.mortgage_amount') }}</span>
          <span class="summary-value">{{ fmt(mortgageAmount) }}</span>
        </div>
      </div>

      <!-- Warning if down payment > savings (informational only) -->
      <p v-if="downPaymentAmount > 0" class="info-note">
        {{ $t('form.house.purchase_info', { age: modelValue.purchaseAge, amount: fmt(downPaymentAmount) }) }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import FormInputWithButtons from './FormInputWithButtons.vue';
import { parsePlannerNumber } from '../../utils/plannerDraft';
import type { HousePurchasePlan } from '../../utils/models/FinancialTypes';
import { formatCurrency } from '../../utils/formatters';
import { useLocaleStore } from '../../store/locale';

const localeStore = useLocaleStore();
const fmt = (value: number) => formatCurrency(value, localeStore.locale);

const props = defineProps<{
  modelValue: HousePurchasePlan;
  currentAge: number;
  deathAge: number;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: HousePurchasePlan];
  'field-change': [field: string, value: any];
}>();

const downPaymentAmount = computed(() =>
  props.modelValue.purchasePrice * (props.modelValue.downPaymentPercent / 100)
);

const mortgageAmount = computed(() =>
  props.modelValue.purchasePrice - downPaymentAmount.value
);

function update(field: 'purchaseAge' | 'purchasePrice' | 'downPaymentPercent', value: number): void {
  emit('update:modelValue', { ...props.modelValue, [field]: value });
  emit('field-change', field, value);
}

function toggleEnabled(enabled: boolean): void {
  const plan = props.modelValue;
  const purchaseAge = enabled && (plan.purchaseAge <= props.currentAge || plan.purchaseAge >= props.deathAge)
    ? props.currentAge + 1 : plan.purchaseAge;
  emit('update:modelValue', { ...plan, enabled, purchaseAge });
}
</script>

<style scoped>
.house-purchase-form {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.toggle-row {
  display: flex;
  align-items: center;
}

.toggle-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
}

.toggle-checkbox {
  width: 1rem;
  height: 1rem;
  accent-color: var(--accent-text);
  cursor: pointer;
}

.toggle-text {
  font-size: 0.85rem;
  color: var(--text-primary);
}

.fields {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.summary {
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 0.375rem;
  padding: 0.5rem 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  margin-top: 0.25rem;
}

.summary-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.summary-label {
  font-size: 0.75rem;
  color: var(--text-muted);
}

.summary-value {
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--accent-text);
}

.info-note {
  font-size: 0.75rem;
  color: var(--text-muted);
  font-style: italic;
  margin: 0;
  line-height: 1.4;
}
</style>

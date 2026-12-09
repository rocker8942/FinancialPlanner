<template>
  <div class="income-expenses-form">
    <FormInputWithButtons
      field-id="salary"
      :show-value="!guided || starterEntries?.has('salary')"
      :label="$t('form.income.salary_label')"
      :help-text="$t(guided ? 'planner.starter.pay_help' : 'planner.salary_help')"
      :show-stepper="!guided"
      :value="salary"
      :placeholder="$t('form.income.salary_label')"
      :increment-step="1000"
      :is-valid="validation.isFieldValid('salary', salary)"
      :is-touched="validation.isFieldTouched('salary')"
      :error-message="validation.getFieldErrorMessage('salary')"
      :format-value="formatInput"
      :parse-value="formatting.parseField.bind(null, 'salary')"
      @update:value="updateField('salary', $event)"
      @focus="handleFieldFocus"
      @blur="handleFieldBlur"
      @enter="handleFieldEnter"
      @adjust="handleFieldAdjust"
    />

    <!-- Partner Salary - only visible for couples -->
    <div v-show="!guided && relationshipStatus === 'couple'">
      <FormInputWithButtons
        field-id="partnerSalary"
        :label="$t('form.income.partner_salary_label')"
        :value="partnerSalary"
        :placeholder="$t('form.income.partner_salary_label')"
        :increment-step="1000"
        :is-valid="validation.isFieldValid('partnerSalary', partnerSalary)"
        :is-touched="validation.isFieldTouched('partnerSalary')"
        :error-message="validation.getFieldErrorMessage('partnerSalary')"
        :format-value="formatInput"
        :parse-value="formatting.parseField.bind(null, 'partnerSalary')"
        @update:value="updateField('partnerSalary', $event)"
        @focus="handleFieldFocus"
        @blur="handleFieldBlur"
        @enter="handleFieldEnter"
        @adjust="handleFieldAdjust"
      />
    </div>

    <div>
      <FormInputWithButtons
        field-id="expenses"
        :show-value="!guided || starterEntries?.has('expenses')"
        :label="$t('form.income.expenses_label')"
        :value="expenses"
        :placeholder="$t('form.income.expenses_label')"
        :increment-step="1000"
        :is-valid="validation.isFieldValid('expenses', expenses)"
        :is-touched="validation.isFieldTouched('expenses')"
        :error-message="validation.getFieldErrorMessage('expenses')"
        :format-value="formatInput"
        :parse-value="formatting.parseField.bind(null, 'expenses')"
        :show-validation="false"
        :help-text="guided ? $t('planner.starter.expenses_help') : ''"
        :show-stepper="!guided"
        @update:value="updateField('expenses', $event)"
        @focus="handleFieldFocus"
        @blur="handleFieldBlur"
        @enter="handleFieldEnter"
        @adjust="handleFieldAdjust"
      />
      <p v-if="!guided && showIncomeGap && expenses > 0 && expenses > currentDisposableIncome" class="validation-warning" role="status">
        {{ $t('planner.income_gap', { amount: fmt(expenses - currentDisposableIncome) }) }}
        <button type="button" class="results-link" @click="emit('show-results')">{{ $t('planner.view_results') }}</button>
      </p>
      <button v-show="!guided" type="button" class="optimizer-toggle" :aria-pressed="zeroNetWorthAtDeath" @click="toggleAutoOptimize">
        {{ $t('planner.optimizer.toggle') }}
      </button>
      <slot v-if="!guided" />
    </div>

    <!-- Disposable Income Summary -->
    <div v-show="!guided" class="income-summary">
      <div class="summary-row">
        <span class="label">{{ $t('form.income.disposable_income') }}</span>
        <span class="value" :class="{ negative: currentDisposableIncome < 0 }">
          {{ fmt(currentDisposableIncome) }}
        </span>
      </div>
      <small class="help-text">{{ $t('form.income.disposable_formula') }}</small>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import FormInputWithButtons from './FormInputWithButtons.vue';
import { useFormValidation } from '../../composables/useFormValidation';
import { useFieldFormatting } from '../../composables/useFieldFormatting';
import { formatCurrency } from '../../utils/formatters';
import { useLocaleStore } from '../../store/locale';

const localeStore = useLocaleStore();
const fmt = (value: number) => formatCurrency(value, localeStore.locale);
const formatInput = (value: number) => formatCurrency(value, localeStore.locale, 12);

interface IncomeExpensesData {
  salary: number;
  partnerSalary: number;
  expenses: number;
  zeroNetWorthAtDeath: boolean;
}

interface Props {
  starterEntries?: ReadonlySet<string>;
  modelValue: IncomeExpensesData;
  relationshipStatus: 'single' | 'couple';
  currentDisposableIncome: number;
  showIncomeGap: boolean;
}

const props = defineProps<Props>();
const guided = computed(() => props.starterEntries !== undefined);
const emit = defineEmits<{
  'update:modelValue': [value: IncomeExpensesData];
  'field-change': [fieldName: string, value: any];
  'show-results': [];
}>();

// Extract individual field values for easier access
const salary = computed(() => props.modelValue.salary);
const partnerSalary = computed(() => props.modelValue.partnerSalary);
const expenses = computed(() => props.modelValue.expenses);
const zeroNetWorthAtDeath = computed(() => props.modelValue.zeroNetWorthAtDeath);
const relationshipStatus = computed(() => props.relationshipStatus);
const currentDisposableIncome = computed(() => props.currentDisposableIncome);

// Setup validation
const validation = useFormValidation();
validation.setupStandardFinancialValidation({
  currentAge: computed(() => 30), // Not needed for this section
  retireAge: computed(() => 65), // Not needed for this section
  deathAge: computed(() => 90) // Not needed for this section
});

// Setup field formatting
const formatting = useFieldFormatting();
formatting.setStandardFinancialRules();

// Field update handlers
const updateField = (fieldName: string, value: any): void => {
  const updated = {
    ...props.modelValue,
    [fieldName]: value
  };
  emit('update:modelValue', updated);
  emit('field-change', fieldName, value);
};

const toggleAutoOptimize = (): void => {
  updateField('zeroNetWorthAtDeath', !zeroNetWorthAtDeath.value);
};

// Event handlers
const handleFieldFocus = (fieldName: string, _event: FocusEvent): void => {
  validation.markFieldTouched(fieldName);
};

const handleFieldBlur = (fieldName: string): void => {
  validation.markFieldTouched(fieldName);
};

const handleFieldEnter = (event: KeyboardEvent): void => {
  const target = event.target as HTMLInputElement;
  target.blur();
};

const handleFieldAdjust = (_fieldName: string, _adjustment: number): void => {
  // Additional logic if needed for adjustments
};
</script>

<style scoped>
.income-expenses-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.optimizer-toggle {
  margin-top: 0.5rem;
}

.optimizer-toggle[aria-pressed="true"] {
  border-color: var(--accent-text);
  color: var(--accent-text);
}

.results-link {
  display: block;
  margin-top: 0.375rem;
  padding: 0;
  text-decoration: underline;
  color: inherit;
  background: transparent;
}

.income-summary {
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  padding: 1rem;
  margin-top: 0.5rem;
}

.summary-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.5rem;
}

.label {
  color: var(--text-secondary);
  font-size: 0.875rem;
}

.value {
  font-weight: 600;
  color: #10b981;
  font-size: 0.875rem;
}

.value.negative {
  color: #ef4444;
}

.validation-warning {
  padding: 0.5rem 0.625rem;
  border-left: 3px solid #b45309;
  background: var(--bg-card-alt);
  color: var(--text-primary);
  margin-top: 0.25rem;
  font-size: 0.875rem;
  line-height: 1.45;
}

.help-text {
  display: block;
  margin-top: 0.25rem;
  font-size: 0.75rem;
  color: var(--text-muted);
  line-height: 1.4;
}

@media (max-width: 640px) {
  .income-summary {
    padding: 0.75rem;
  }
  
  .summary-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.25rem;
  }
  
  .value {
    align-self: flex-end;
  }
}
</style>

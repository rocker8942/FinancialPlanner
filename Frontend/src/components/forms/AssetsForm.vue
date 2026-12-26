<template>
  <div class="assets-form">
    <FormInputWithButtons
      v-show="!guided"
      field-id="propertyAssets"
      :label="$t('form.assets.property_label')"
      :value="propertyAssets"
      :placeholder="$t('form.assets.property_label')"
      :help-text="$t('form.assets.property_help')"
      :increment-step="1000"
      :is-valid="validation.isFieldValid('propertyAssets', propertyAssets)"
      :is-touched="validation.isFieldTouched('propertyAssets')"
      :error-message="validation.getFieldErrorMessage('propertyAssets')"
      :format-value="formatInput"
      :parse-value="formatting.parseField.bind(null, 'propertyAssets')"
      @update:value="updateField('propertyAssets', $event)"
      @focus="handleFieldFocus"
      @blur="handleFieldBlur"
      @enter="handleFieldEnter"
      @adjust="handleFieldAdjust"
    />

    <FormInputWithButtons
      field-id="savings"
      :show-value="!guided || starterEntries?.has('savings')"
      :label="$t('form.assets.savings_label')"
      :value="savings"
      :placeholder="$t('form.assets.savings_label')"
      :help-text="$t(guided ? 'planner.starter.savings_help' : 'form.assets.savings_help')"
      :show-stepper="!guided"
      :increment-step="1000"
      :is-valid="validation.isFieldValid('savings', savings)"
      :is-touched="validation.isFieldTouched('savings')"
      :error-message="validation.getFieldErrorMessage('savings')"
      :format-value="formatInput"
      :parse-value="formatting.parseField.bind(null, 'savings')"
      @update:value="updateField('savings', $event)"
      @focus="handleFieldFocus"
      @blur="handleFieldBlur"
      @enter="handleFieldEnter"
      @adjust="handleFieldAdjust"
    />

    <FormInputWithButtons
      v-show="!guided"
      field-id="mortgageBalance"
      :label="$t('form.assets.mortgage_label')"
      :value="mortgageBalance"
      :placeholder="$t('form.assets.mortgage_label')"
      :help-text="$t('form.assets.mortgage_help')"
      :increment-step="1000"
      :is-valid="validation.isFieldValid('mortgageBalance', mortgageBalance)"
      :is-touched="validation.isFieldTouched('mortgageBalance')"
      :error-message="validation.getFieldErrorMessage('mortgageBalance')"
      :format-value="formatInput"
      :parse-value="formatting.parseField.bind(null, 'mortgageBalance')"
      @update:value="updateField('mortgageBalance', $event)"
      @focus="handleFieldFocus"
      @blur="handleFieldBlur"
      @enter="handleFieldEnter"
      @adjust="handleFieldAdjust"
    />

    <FormInputWithButtons
      v-show="!guided"
      field-id="primaryHomeValue"
      :label="$t('form.assets.primary_home_label')"
      :value="primaryHomeValue"
      :placeholder="$t('form.assets.primary_home_label')"
      :help-text="$t('form.assets.primary_home_help')"
      :increment-step="1000"
      :is-valid="validation.isFieldValid('primaryHomeValue', primaryHomeValue)"
      :is-touched="validation.isFieldTouched('primaryHomeValue')"
      :error-message="validation.getFieldErrorMessage('primaryHomeValue')"
      :format-value="formatInput"
      :parse-value="formatting.parseField.bind(null, 'primaryHomeValue')"
      @update:value="updateField('primaryHomeValue', $event)"
      @focus="handleFieldFocus"
      @blur="handleFieldBlur"
      @enter="handleFieldEnter"
      @adjust="handleFieldAdjust"
    />

    <details v-if="locale === 'au'" v-show="!guided" class="reverse-mortgage-section">
      <summary>{{ $t('form.assets.reverse_mortgage.title') }}</summary>
      <div class="reverse-mortgage-content">
        <label class="checkbox-row">
          <input
            type="checkbox"
            :checked="reverseMortgagePlan.enabled"
            @change="updateReverseMortgageEnabled"
          />
          <span>{{ $t('form.assets.reverse_mortgage.enabled') }}</span>
        </label>
        <small class="help-text reverse-mortgage-intro">{{ $t('form.assets.reverse_mortgage.help') }}</small>

        <label class="select-row">
          <span>{{ $t('form.assets.reverse_mortgage.product_type') }}</span>
          <select
            :value="reverseMortgagePlan.productType ?? 'private'"
            @change="updateReverseMortgageProductType"
          >
            <option value="private">{{ $t('form.assets.reverse_mortgage.private_product') }}</option>
            <option value="heas">{{ $t('form.assets.reverse_mortgage.government_product') }}</option>
          </select>
        </label>

        <FormInputWithButtons
          field-id="reverseMortgageStartAge"
          :label="$t('form.assets.reverse_mortgage.start_age')"
          :value="reverseMortgagePlan.startAge"
          :help-text="$t('form.assets.reverse_mortgage.start_age_help', { minimumAge: minimumReverseMortgageAge })"
          :is-valid="validation.isFieldValid('reverseMortgageStartAge', reverseMortgagePlan.startAge)"
          :is-touched="validation.isFieldTouched('reverseMortgageStartAge')"
          :error-message="$t(isHeas ? 'planner.validation.heas_age' : 'form.assets.reverse_mortgage.start_age_minimum_error')"
          :format-value="formatNumber"
          :parse-value="formatting.parseField.bind(null, 'reverseMortgageStartAge')"
          @update:value="updateReverseMortgageField('startAge', $event)"
          @focus="handleFieldFocus"
          @blur="handleFieldBlur"
          @enter="handleFieldEnter"
          @adjust="handleFieldAdjust"
        />

        <template v-if="isHeas">
          <small class="help-text reverse-mortgage-intro">{{ $t('form.assets.reverse_mortgage.heas_help') }}</small>
          <FormInputWithButtons
            field-id="reverseMortgageGovernmentFortnightlyPayment"
            :label="$t('form.assets.reverse_mortgage.government_fortnightly_payment')"
            :value="reverseMortgagePlan.governmentFortnightlyPayment ?? 0"
            :help-text="$t('form.assets.reverse_mortgage.government_fortnightly_payment_help')"
            :is-valid="true"
            :is-touched="false"
            :error-message="''"
            :format-value="formatInput"
            :parse-value="formatting.parseField.bind(null, 'reverseMortgageGovernmentFortnightlyPayment')"
            @update:value="updateReverseMortgageField('governmentFortnightlyPayment', $event)"
            @focus="handleFieldFocus"
            @blur="handleFieldBlur"
            @enter="handleFieldEnter"
            @adjust="handleFieldAdjust"
          />
          <FormInputWithButtons
            field-id="reverseMortgageGovernmentAdvancePayment"
            :label="$t('form.assets.reverse_mortgage.government_advance_payment')"
            :value="reverseMortgagePlan.governmentAdvancePayment ?? 0"
            :help-text="$t('form.assets.reverse_mortgage.government_advance_payment_help')"
            :is-valid="true"
            :is-touched="false"
            :error-message="''"
            :format-value="formatInput"
            :parse-value="formatting.parseField.bind(null, 'reverseMortgageGovernmentAdvancePayment')"
            @update:value="updateReverseMortgageField('governmentAdvancePayment', $event)"
            @focus="handleFieldFocus"
            @blur="handleFieldBlur"
            @enter="handleFieldEnter"
            @adjust="handleFieldAdjust"
          />
          <FormInputWithButtons
            field-id="reverseMortgageGovernmentMaximumLoan"
            :label="$t('form.assets.reverse_mortgage.government_maximum_loan')"
            :value="reverseMortgagePlan.governmentMaximumLoan ?? 0"
            :help-text="$t('form.assets.reverse_mortgage.government_maximum_loan_help')"
            :is-valid="true"
            :is-touched="false"
            :error-message="''"
            :format-value="formatInput"
            :parse-value="formatting.parseField.bind(null, 'reverseMortgageGovernmentMaximumLoan')"
            @update:value="updateReverseMortgageField('governmentMaximumLoan', $event)"
            @focus="handleFieldFocus"
            @blur="handleFieldBlur"
            @enter="handleFieldEnter"
            @adjust="handleFieldAdjust"
          />
        </template>

        <template v-else>
        <FormInputWithButtons
          field-id="reverseMortgageInitialDrawdown"
          :label="$t('form.assets.reverse_mortgage.initial_drawdown')"
          :value="reverseMortgagePlan.initialDrawdown"
          :help-text="$t('form.assets.reverse_mortgage.initial_drawdown_help')"
          :is-valid="validation.isFieldValid('reverseMortgageInitialDrawdown', reverseMortgagePlan.initialDrawdown)"
          :is-touched="validation.isFieldTouched('reverseMortgageInitialDrawdown')"
          :error-message="validation.getFieldErrorMessage('reverseMortgageInitialDrawdown')"
          :format-value="formatInput"
          :parse-value="formatting.parseField.bind(null, 'reverseMortgageInitialDrawdown')"
          @update:value="updateReverseMortgageField('initialDrawdown', $event)"
          @focus="handleFieldFocus"
          @blur="handleFieldBlur"
          @enter="handleFieldEnter"
          @adjust="handleFieldAdjust"
        />
        <FormInputWithButtons
          field-id="reverseMortgageScheduledAnnualDrawdown"
          :label="$t('form.assets.reverse_mortgage.scheduled_annual_drawdown')"
          :value="reverseMortgagePlan.scheduledAnnualDrawdown"
          :help-text="$t('form.assets.reverse_mortgage.scheduled_annual_drawdown_help')"
          :is-valid="validation.isFieldValid('reverseMortgageScheduledAnnualDrawdown', reverseMortgagePlan.scheduledAnnualDrawdown)"
          :is-touched="validation.isFieldTouched('reverseMortgageScheduledAnnualDrawdown')"
          :error-message="validation.getFieldErrorMessage('reverseMortgageScheduledAnnualDrawdown')"
          :format-value="formatInput"
          :parse-value="formatting.parseField.bind(null, 'reverseMortgageScheduledAnnualDrawdown')"
          @update:value="updateReverseMortgageField('scheduledAnnualDrawdown', $event)"
          @focus="handleFieldFocus"
          @blur="handleFieldBlur"
          @enter="handleFieldEnter"
          @adjust="handleFieldAdjust"
        />
        <FormInputWithButtons
          field-id="reverseMortgageDrawdownGrowthRate"
          :label="$t('form.assets.reverse_mortgage.drawdown_growth_rate')"
          :value="reverseMortgagePlan.drawdownGrowthRate"
          :help-text="$t('form.assets.reverse_mortgage.drawdown_growth_rate_help')"
          :is-valid="validation.isFieldValid('reverseMortgageDrawdownGrowthRate', reverseMortgagePlan.drawdownGrowthRate)"
          :is-touched="validation.isFieldTouched('reverseMortgageDrawdownGrowthRate')"
          :error-message="validation.getFieldErrorMessage('reverseMortgageDrawdownGrowthRate')"
          :format-value="formatPercentage"
          :parse-value="formatting.parseField.bind(null, 'reverseMortgageDrawdownGrowthRate')"
          @update:value="updateReverseMortgageField('drawdownGrowthRate', $event)"
          @focus="handleFieldFocus"
          @blur="handleFieldBlur"
          @enter="handleFieldEnter"
          @adjust="handleFieldAdjust"
        />
        <FormInputWithButtons
          field-id="reverseMortgageAnnualInterestRate"
          :label="$t('form.assets.reverse_mortgage.annual_interest_rate')"
          :value="reverseMortgagePlan.annualInterestRate"
          :help-text="$t('form.assets.reverse_mortgage.annual_interest_rate_help')"
          :is-valid="validation.isFieldValid('reverseMortgageAnnualInterestRate', reverseMortgagePlan.annualInterestRate)"
          :is-touched="validation.isFieldTouched('reverseMortgageAnnualInterestRate')"
          :error-message="validation.getFieldErrorMessage('reverseMortgageAnnualInterestRate')"
          :format-value="formatPercentage"
          :parse-value="formatting.parseField.bind(null, 'reverseMortgageAnnualInterestRate')"
          @update:value="updateReverseMortgageField('annualInterestRate', $event)"
          @focus="handleFieldFocus"
          @blur="handleFieldBlur"
          @enter="handleFieldEnter"
          @adjust="handleFieldAdjust"
        />
        <FormInputWithButtons
          field-id="reverseMortgageAnnualFee"
          :label="$t('form.assets.reverse_mortgage.annual_fee')"
          :value="reverseMortgagePlan.annualFee"
          :help-text="$t('form.assets.reverse_mortgage.annual_fee_help')"
          :is-valid="validation.isFieldValid('reverseMortgageAnnualFee', reverseMortgagePlan.annualFee)"
          :is-touched="validation.isFieldTouched('reverseMortgageAnnualFee')"
          :error-message="validation.getFieldErrorMessage('reverseMortgageAnnualFee')"
          :format-value="formatInput"
          :parse-value="formatting.parseField.bind(null, 'reverseMortgageAnnualFee')"
          @update:value="updateReverseMortgageField('annualFee', $event)"
          @focus="handleFieldFocus"
          @blur="handleFieldBlur"
          @enter="handleFieldEnter"
          @adjust="handleFieldAdjust"
        />
        <FormInputWithButtons
          field-id="reverseMortgageSetupFee"
          :label="$t('form.assets.reverse_mortgage.setup_fee')"
          :value="reverseMortgagePlan.setupFee"
          :help-text="$t('form.assets.reverse_mortgage.setup_fee_help')"
          :is-valid="validation.isFieldValid('reverseMortgageSetupFee', reverseMortgagePlan.setupFee)"
          :is-touched="validation.isFieldTouched('reverseMortgageSetupFee')"
          :error-message="validation.getFieldErrorMessage('reverseMortgageSetupFee')"
          :format-value="formatInput"
          :parse-value="formatting.parseField.bind(null, 'reverseMortgageSetupFee')"
          @update:value="updateReverseMortgageField('setupFee', $event)"
          @focus="handleFieldFocus"
          @blur="handleFieldBlur"
          @enter="handleFieldEnter"
          @adjust="handleFieldAdjust"
        />
        <FormInputWithButtons
          field-id="reverseMortgageAnnualRepayment"
          :label="$t('form.assets.reverse_mortgage.annual_repayment')"
          :value="reverseMortgagePlan.annualRepayment"
          :help-text="$t('form.assets.reverse_mortgage.annual_repayment_help')"
          :is-valid="validation.isFieldValid('reverseMortgageAnnualRepayment', reverseMortgagePlan.annualRepayment)"
          :is-touched="validation.isFieldTouched('reverseMortgageAnnualRepayment')"
          :error-message="validation.getFieldErrorMessage('reverseMortgageAnnualRepayment')"
          :format-value="formatInput"
          :parse-value="formatting.parseField.bind(null, 'reverseMortgageAnnualRepayment')"
          @update:value="updateReverseMortgageField('annualRepayment', $event)"
          @focus="handleFieldFocus"
          @blur="handleFieldBlur"
          @enter="handleFieldEnter"
          @adjust="handleFieldAdjust"
        />
        <FormInputWithButtons
          field-id="reverseMortgageRepaymentGrowthRate"
          :label="$t('form.assets.reverse_mortgage.repayment_growth_rate')"
          :value="reverseMortgagePlan.repaymentGrowthRate"
          :help-text="$t('form.assets.reverse_mortgage.repayment_growth_rate_help')"
          :is-valid="validation.isFieldValid('reverseMortgageRepaymentGrowthRate', reverseMortgagePlan.repaymentGrowthRate)"
          :is-touched="validation.isFieldTouched('reverseMortgageRepaymentGrowthRate')"
          :error-message="validation.getFieldErrorMessage('reverseMortgageRepaymentGrowthRate')"
          :format-value="formatPercentage"
          :parse-value="formatting.parseField.bind(null, 'reverseMortgageRepaymentGrowthRate')"
          @update:value="updateReverseMortgageField('repaymentGrowthRate', $event)"
          @focus="handleFieldFocus"
          @blur="handleFieldBlur"
          @enter="handleFieldEnter"
          @adjust="handleFieldAdjust"
        />
          <label class="checkbox-row">
          <input
            type="checkbox"
            :checked="reverseMortgagePlan.payOffExistingMortgage"
            @change="updateReverseMortgagePayoff"
          />
          <span>{{ $t('form.assets.reverse_mortgage.pay_off_existing_mortgage') }}</span>
          </label>
        </template>
      </div>
    </details>

    <!-- Korean pension balance field -->
    <FormInputWithButtons
      v-if="locale === 'kr'"
      field-id="krPensionBalance"
      :show-value="!guided || starterEntries?.has('krPensionBalance')"
      :label="$t('form.assets.kr_pension_label')"
      :value="krPensionBalance"
      :help-text="$t(guided ? 'planner.starter.pension_help' : 'form.assets.kr_pension_help')"
      :show-stepper="!guided"
      :increment-step="1000000"
      :is-valid="true"
      :is-touched="false"
      :error-message="''"
      :format-value="formatInput"
      :parse-value="formatting.parseField.bind(null, 'krPensionBalance')"
      @update:value="updateField('krPensionBalance', $event)"
      @focus="handleFieldFocus"
      @blur="handleFieldBlur"
      @enter="handleFieldEnter"
      @adjust="handleFieldAdjust"
    />

    <FormInputWithButtons
      v-if="locale !== 'kr'"
      field-id="superannuationBalance"
      :show-value="!guided || starterEntries?.has('superannuationBalance')"
      :label="$t('form.assets.super_label')"
      :value="superannuationBalance"
      :placeholder="$t('form.assets.super_label')"
      :help-text="$t(guided ? 'planner.starter.pension_help' : 'form.assets.super_help')"
      :show-stepper="!guided"
      :increment-step="1000"
      :is-valid="validation.isFieldValid('superannuationBalance', superannuationBalance)"
      :is-touched="validation.isFieldTouched('superannuationBalance')"
      :error-message="validation.getFieldErrorMessage('superannuationBalance')"
      :format-value="formatInput"
      :parse-value="formatting.parseField.bind(null, 'superannuationBalance')"
      @update:value="updateField('superannuationBalance', $event)"
      @focus="handleFieldFocus"
      @blur="handleFieldBlur"
      @enter="handleFieldEnter"
      @adjust="handleFieldAdjust"
    />

    <FormInputWithButtons
      v-if="relationshipStatus === 'couple' && locale !== 'kr'"
      v-show="!guided"
      field-id="partnerSuperBalance"
      :label="$t('form.assets.partner_super_label')"
      :value="partnerSuperBalance"
      :placeholder="$t('form.assets.partner_super_label')"
      :help-text="$t('form.assets.partner_super_help')"
      :increment-step="1000"
      :is-valid="validation.isFieldValid('partnerSuperBalance', partnerSuperBalance)"
      :is-touched="validation.isFieldTouched('partnerSuperBalance')"
      :error-message="validation.getFieldErrorMessage('partnerSuperBalance')"
      :format-value="formatInput"
      :parse-value="formatting.parseField.bind(null, 'partnerSuperBalance')"
      @update:value="updateField('partnerSuperBalance', $event)"
      @focus="handleFieldFocus"
      @blur="handleFieldBlur"
      @enter="handleFieldEnter"
      @adjust="handleFieldAdjust"
    />

    <!-- Net Wealth Summary -->
    <div v-show="!guided" class="wealth-summary">
      <div class="summary-row">
        <span class="label">{{ $t('form.assets.net_property') }}</span>
        <span class="value" :class="{ negative: netPropertyWealth < 0 }">
          {{ fmt(netPropertyWealth) }}
        </span>
      </div>
      <div class="summary-row">
        <span class="label">{{ $t('form.assets.total_net') }}</span>
        <span class="value total" :class="{ negative: totalNetWealth < 0 }">
          {{ fmt(totalNetWealth) }}
        </span>
      </div>
      <small class="help-text">{{ $t('form.assets.wealth_formula') }}</small>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import FormInputWithButtons from './FormInputWithButtons.vue';
import { useFormValidation } from '../../composables/useFormValidation';
import { useFieldFormatting } from '../../composables/useFieldFormatting';
import { formatCurrency, formatNumber, formatPercentage } from '../../utils/formatters';
import { useLocaleStore } from '../../store/locale';
import { getReverseMortgageMinimumAge } from '../../utils/plannerDraft';
import type { ReverseMortgagePlan } from '../../utils/models/FinancialTypes';

const localeStore = useLocaleStore();
const { t } = useI18n();
const locale = computed(() => localeStore.locale);
const fmt = (value: number) => formatCurrency(value, locale.value);
const formatInput = (value: number) => formatCurrency(value, locale.value, 12);

interface AssetsData {
  propertyAssets: number;
  primaryHomeValue: number;
  savings: number;
  mortgageBalance: number;
  superannuationBalance: number;
  partnerSuperBalance: number;
  krPensionBalance: number;
  reverseMortgagePlan: ReverseMortgagePlan;
}

interface Props {
  starterEntries?: ReadonlySet<string>;
  modelValue: AssetsData;
  relationshipStatus?: 'single' | 'couple';
  currentAge?: number;
  deathAge?: number;
}

const props = defineProps<Props>();
const guided = computed(() => props.starterEntries !== undefined);
const emit = defineEmits<{
  'update:modelValue': [value: AssetsData];
  'field-change': [fieldName: string, value: any];
}>();

// Extract individual field values for easier access
const propertyAssets = computed(() => props.modelValue.propertyAssets);
const primaryHomeValue = computed(() => props.modelValue.primaryHomeValue);
const savings = computed(() => props.modelValue.savings);
const mortgageBalance = computed(() => props.modelValue.mortgageBalance);
const superannuationBalance = computed(() => props.modelValue.superannuationBalance);
const partnerSuperBalance = computed(() => props.modelValue.partnerSuperBalance);
const krPensionBalance = computed(() => props.modelValue.krPensionBalance ?? 0);
const reverseMortgagePlan = computed(() => props.modelValue.reverseMortgagePlan);
const isHeas = computed(() => reverseMortgagePlan.value.productType === 'heas');
const relationshipStatus = computed(() => props.relationshipStatus ?? 'single');
const minimumReverseMortgageAge = computed(() => getReverseMortgageMinimumAge(reverseMortgagePlan.value.productType));

// Calculate wealth summaries
const netPropertyWealth = computed(() => propertyAssets.value + primaryHomeValue.value - mortgageBalance.value);
const totalNetWealth = computed(() =>
  propertyAssets.value + primaryHomeValue.value + savings.value + superannuationBalance.value +
  (relationshipStatus.value === 'couple' ? partnerSuperBalance.value : 0) + krPensionBalance.value - mortgageBalance.value
); // krPensionBalance shown separately in form; folded into superannuationBalance for calculations

// Setup validation
const validation = useFormValidation();
validation.setupStandardFinancialValidation({
  currentAge: computed(() => 30), // Not needed for this section
  retireAge: computed(() => 65), // Not needed for this section
  deathAge: computed(() => 90) // Not needed for this section
});

const reverseMortgageAmountFields = [
  ['reverseMortgageInitialDrawdown', 'Initial drawdown'],
  ['reverseMortgageScheduledAnnualDrawdown', 'Scheduled annual drawdown'],
  ['reverseMortgageAnnualFee', 'Annual fee'],
  ['reverseMortgageSetupFee', 'Setup fee'],
  ['reverseMortgageAnnualRepayment', 'Annual repayment'],
  ['reverseMortgageGovernmentFortnightlyPayment', 'Government fortnightly payment'],
  ['reverseMortgageGovernmentAdvancePayment', 'Government advance payment'],
  ['reverseMortgageGovernmentMaximumLoan', 'Government maximum loan']
] as const;
const reverseMortgageRateFields = [
  ['reverseMortgageDrawdownGrowthRate', 'Drawdown growth rate'],
  ['reverseMortgageAnnualInterestRate', 'Annual interest rate'],
  ['reverseMortgageRepaymentGrowthRate', 'Repayment growth rate']
] as const;
reverseMortgageAmountFields.forEach(([fieldName, displayName]) => {
  validation.addValidationRule(validation.createPositiveNumberRule(fieldName, displayName));
});
reverseMortgageRateFields.forEach(([fieldName, displayName]) => {
  validation.addValidationRule(validation.createPercentageRule(fieldName, displayName));
});
validation.addValidationRule({
  fieldName: 'reverseMortgageStartAge',
  validator: (value: number) => Number.isInteger(value) &&
    value >= Math.max(minimumReverseMortgageAge.value, props.currentAge ?? 18) && value <= (props.deathAge ?? 120),
  errorMessage: t('form.assets.reverse_mortgage.start_age_minimum_error')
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

type ReverseMortgageNumberField = Exclude<keyof ReverseMortgagePlan, 'enabled' | 'payOffExistingMortgage'>;

const updateReverseMortgageField = (fieldName: ReverseMortgageNumberField, value: number): void => {
  updateField('reverseMortgagePlan', {
    ...reverseMortgagePlan.value,
    [fieldName]: value
  });
};

const updateReverseMortgageEnabled = (event: Event): void => {
  updateField('reverseMortgagePlan', {
    ...reverseMortgagePlan.value,
    enabled: (event.target as HTMLInputElement).checked
  });
};

const updateReverseMortgageProductType = (event: Event): void => {
  updateField('reverseMortgagePlan', {
    ...reverseMortgagePlan.value,
    productType: (event.target as HTMLSelectElement).value === 'heas' ? 'heas' : 'private'
  });
};

const updateReverseMortgagePayoff = (event: Event): void => {
  updateField('reverseMortgagePlan', {
    ...reverseMortgagePlan.value,
    payOffExistingMortgage: (event.target as HTMLInputElement).checked
  });
};
</script>

<style scoped>
.assets-form {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.wealth-summary {
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  padding: 1rem;
  margin-top: 0.5rem;
}

.reverse-mortgage-section {
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  background: var(--bg-card);
}

.reverse-mortgage-section summary {
  padding: 0.875rem 1rem;
  color: var(--accent-text);
  font-weight: 600;
  cursor: pointer;
}

.reverse-mortgage-content {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  padding: 0 1rem 1rem;
}

.checkbox-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin: 0.5rem 0;
  color: var(--text-secondary);
  font-size: 0.875rem;
}

.checkbox-row input {
  accent-color: var(--accent-text);
}

.select-row {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  margin: 0.5rem 0;
  color: var(--text-secondary);
  font-size: 0.875rem;
}

.select-row select {
  width: 100%;
  padding: 0.55rem;
  border: 1px solid var(--border-color);
  border-radius: 0.35rem;
  background: var(--bg-card);
  color: var(--text-primary);
}

.reverse-mortgage-intro {
  margin: 0 0 0.5rem;
  text-align: left;
}

.summary-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 0.5rem;
}

.summary-row:last-of-type {
  margin-bottom: 0;
  padding-top: 0.5rem;
  border-top: 1px solid var(--border-color);
}

.label {
  font-size: 0.875rem;
  color: var(--text-secondary);
}

.value {
  font-size: 0.875rem;
  font-weight: 600;
  color: #10b981;
}

.value.total {
  font-size: 1rem;
  font-weight: 700;
}

.value.negative {
  color: #ef4444;
}

.help-text {
  display: block;
  margin-top: 0.5rem;
  font-size: 0.75rem;
  color: var(--text-muted);
  line-height: 1.4;
  font-style: italic;
  text-align: center;
}

@media (max-width: 640px) {
  .wealth-summary {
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
  
  .help-text {
    font-size: 0.7rem;
  }
}
</style>

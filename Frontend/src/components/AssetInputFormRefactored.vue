<template>
  <form ref="formElement" class="asset-form" novalidate @submit.prevent>
    <div v-if="savedPlanNeedsReplacement" class="plan-notice">
      <p role="status">{{ $t('planner.invalid_saved') }}</p>
      <button type="button" :disabled="draftBlocked" @click="replaceSavedPlan">{{ $t('planner.replace_saved') }}</button>
    </div>

    <!-- Personal Profile Section -->
    <FormSection 
      v-show="!starterStep || starterStep === 'ages'"
      :title="$t('form.sections.personal')" 
      :is-open="starterStep ? starterStep === 'ages' : sectionOpen.profile"
      :guided="!!starterStep"
      section-key="profile"
      @toggle="toggleSection"
    >
      <PersonalProfileForm
        :key="draftVersion"
        v-model="personalProfile"
        :starter-entries="starterStep ? entered : undefined"
        @field-change="noteEntered"
      />
    </FormSection>

    <!-- Assets Section -->
    <FormSection 
      v-show="!starterStep || starterStep === 'balances'"
      :title="$t('form.sections.assets')" 
      :is-open="starterStep ? starterStep === 'balances' : sectionOpen.assets"
      :guided="!!starterStep"
      section-key="assets"
      @toggle="toggleSection"
    >
      <AssetsForm
        :key="draftVersion"
        v-model="assets"
        :starter-entries="starterStep ? entered : undefined"
        :relationship-status="personalProfile.relationshipStatus"
        :current-age="personalProfile.currentAge"
        :death-age="advancedOptions.deathAge"
        @field-change="noteEntered"
      />
    </FormSection>

    <!-- Income and Expenses Section -->
    <FormSection 
      v-show="!starterStep || starterStep === 'income'"
      :title="$t('form.sections.income')" 
      :is-open="starterStep ? starterStep === 'income' : sectionOpen.income"
      :guided="!!starterStep"
      section-key="income"
      @toggle="toggleSection"
    >
      <IncomeExpensesForm
        :key="draftVersion"
        v-model="incomeExpenses"
        :starter-entries="starterStep ? entered : undefined"
        :relationship-status="personalProfile.relationshipStatus"
        :current-disposable-income="currentDisposableIncome"
        :show-income-gap="!draftBlocked"
        @field-change="noteEntered"
        @show-results="emit('show-results')"
      >
        <div v-if="optimizer" class="auto-optimize-info" aria-live="polite">
          <template v-if="optimizer.feasible">
            <strong>{{ $t('planner.optimizer.suggestion', { amount: fmt(optimizer.optimalExpense) }) }}</strong>
            <p>{{ $t('planner.optimizer.residual', { amount: fmt(optimizer.realBalance), age: advancedOptions.deathAge }) }}</p>
            <p>{{ $t(`planner.optimizer.${optimizer.outcome}`) }}</p>
            <button type="button" :disabled="optimizer.optimalExpense === incomeExpenses.expenses" @click="applySuggestion">
              {{ $t(optimizer.optimalExpense === incomeExpenses.expenses ? 'planner.optimizer.in_plan' : 'planner.optimizer.apply') }}
            </button>
          </template>
          <p v-else>{{ $t('planner.optimizer.no_feasible') }}</p>
        </div>
      </IncomeExpensesForm>
    </FormSection>

    <slot v-if="starterStep" name="starter-actions" />

    <!-- House Purchase Plan Section -->
    <FormSection
      v-show="!starterStep"
      :title="$t('form.sections.house')"
      :is-open="sectionOpen.housePurchase"
      section-key="housePurchase"
      @toggle="toggleSection"
    >
      <HousePurchaseForm
        :key="draftVersion"
        v-model="housePurchasePlan"
        :current-age="personalProfile.currentAge"
        :death-age="advancedOptions.deathAge"
      />
    </FormSection>

    <!-- Life Events Section -->
    <FormSection
      v-show="!starterStep"
      :title="$t('form.sections.life_events')"
      :is-open="sectionOpen.lifeEvents"
      section-key="lifeEvents"
      @toggle="toggleSection"
    >
      <LifeEventsForm
        :key="draftVersion"
        v-model="lifeEvents"
        :current-age="personalProfile.currentAge"
        :death-age="advancedOptions.deathAge"
      />
    </FormSection>

    <!-- Advanced Options Section -->
    <FormSection
      v-show="!starterStep"
      :title="$t('form.sections.advanced')"
      :is-open="sectionOpen.advanced"
      section-key="advanced"
      @toggle="toggleSection"
    >
      <AdvancedOptionsForm
        :key="`${draftVersion}-${advancedVersion}`"
        v-model="advancedOptions"
        :relationship-status="personalProfile.relationshipStatus"
        @reset-defaults="handleResetDefaults"
      />
    </FormSection>

    <!-- Privacy Notice -->
    <div
      class="privacy-notice"
      :class="{ 'privacy-notice--unsaved': storageSaveStatus === 'failed' }"
      :role="storageSaveStatus === 'failed' ? 'alert' : undefined"
    >
      <svg class="privacy-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-9a2 2 0 00-2-2H6a2 2 0 00-2 2v9a2 2 0 002 2z"></path>
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 11V7a2 2 0 114 0v4"></path>
      </svg>
      <span>{{ $t(storageNoticeKey) }}</span>
    </div>

  </form>
</template>

<script setup lang="ts">
import { ref, shallowRef, computed, watch, provide, nextTick } from 'vue';
import FormSection from './forms/FormSection.vue';
import PersonalProfileForm from './forms/PersonalProfileForm.vue';
import AssetsForm from './forms/AssetsForm.vue';
import IncomeExpensesForm from './forms/IncomeExpensesForm.vue';
import AdvancedOptionsForm from './forms/AdvancedOptionsForm.vue';
import LifeEventsForm from './forms/LifeEventsForm.vue';
import HousePurchaseForm from './forms/HousePurchaseForm.vue';
import { formStorageService, getDefaultReverseMortgagePlan, type StoredFinancialData } from '../services/formStorageService';
import { calculateExpenseToZeroNetWorth } from '../utils/financialPlan';
import { auCountryConfig, krCountryConfig } from '../utils/calculations/financialPlanOrchestrator';
import { formatCurrency } from '../utils/formatters';
import { useLocaleStore } from '../store/locale';
import type { FinancialProfile } from '../utils/financialPlan';
import type { LifeEvent } from '../utils/models/FinancialTypes';
import { getDefaultHousePurchasePlan, isPlannerFieldActive, plannerDraftKey, preparePlannerDraft, restorePlannerDraft } from '../utils/plannerDraft';
import { starterStepFields, starterStepProgress, type StarterProgress, type StarterStep } from '../utils/starterGuide';
import { focusIntoView } from '../utils/viewport';

interface Props {
  spendableIncome: number;
  starterStep?: StarterStep | null;
  guidedSetup?: boolean;
}

const props = defineProps<Props>();
const emit = defineEmits<{
  'update': [profile: FinancialProfile];
  'status': [status: { source: 'defaults' | 'saved' | 'edited'; blocked: boolean }];
  'show-results': [];
  'starter-progress': [progress: { steps: StarterProgress; complete: boolean }];
}>();
const localeStore = useLocaleStore();
const storageSaveStatus = computed(() => formStorageService.getSaveStatus(localeStore.locale));
const storageNoticeKey = computed(() => {
  if (storageSaveStatus.value === 'failed') return 'form.storage_save_failed_notice';
  if (storageSaveStatus.value === 'saving') return 'form.storage_saving_notice';
  return 'form.privacy_notice';
});
const countryConfig = computed(() => localeStore.locale === 'kr' ? krCountryConfig : auCountryConfig);
const fmt = (value: number) => formatCurrency(value, localeStore.locale);

const defaults = formStorageService.getDefaultValues();
const acceptedPlan = shallowRef(defaults);
const source = ref<'defaults' | 'saved' | 'edited'>('defaults');
const startedFromDefaults = ref(true);
const savedPlanNeedsReplacement = ref(false);
const draftVersion = ref(0);
const advancedVersion = ref(0);
const pending = ref(new Set<string>());
const formElement = ref<HTMLFormElement | null>(null);

// Starter path: inputs the visitor entered during this visit. Loaded defaults and restored plans never count.
const entered = ref(new Set<string>());
const noteEntered = (field: string) => { entered.value.add(field); };

// Section visibility state
const sectionOpen = ref({
  profile: true,
  assets: false,
  income: false,
  housePurchase: false,
  lifeEvents: false,
  advanced: false
});

// Form data sections
const personalProfile = ref({
  currentAge: 30,
  retireAge: 65,
  partnerAge: 30,
  partnerRetireAge: 65,
  relationshipStatus: 'single' as 'single' | 'couple',
  isHomeowner: false
});

const assets = ref({
  propertyAssets: 0,
  primaryHomeValue: 0,
  savings: 0,
  mortgageBalance: 0,
  superannuationBalance: 0,
  partnerSuperBalance: 0,
  krPensionBalance: 0,
  reverseMortgagePlan: getDefaultReverseMortgagePlan()
});

const incomeExpenses = ref({
  salary: 0,
  partnerSalary: 0,
  expenses: 0,
  zeroNetWorthAtDeath: false,
});

const advancedOptions = ref({
  deathAge: 90,
  propertyGrowthRate: 0.03, // 3%
  propertyRentalYield: 0.033, // 3.3%
  savingsGrowthRate: 0.025, // 2.5%
  mortgageRate: 0.06, // 6%
  superannuationRate: 0.07, // 7%
  cpiGrowthRate: 0.03, // 3%
  retireAge: 65, // Needed for death age validation
  userNpsContributionYears: undefined as number | undefined,
  partnerNpsContributionYears: undefined as number | undefined
});

const lifeEvents = ref<LifeEvent[]>([]);

const housePurchasePlan = ref(getDefaultHousePurchasePlan());

const currentDisposableIncome = computed(() => {
  const { mortgageBalance, savings, mortgageRate } = acceptedPlan.value;
  return props.spendableIncome - Math.max(0, mortgageBalance - savings) * mortgageRate;
});

// Section management
const toggleSection = (sectionKey: string) => {
  // Close all sections first
  Object.keys(sectionOpen.value).forEach(key => {
    sectionOpen.value[key as keyof typeof sectionOpen.value] = false;
  });
  
  // Open the clicked section
  if (sectionKey in sectionOpen.value) {
    sectionOpen.value[sectionKey as keyof typeof sectionOpen.value] = true;
  }
};

// Collect all form data into storage format
const collectAllFormData = (): StoredFinancialData => {
  return {
    propertyAssets: assets.value.propertyAssets,
    primaryHomeValue: assets.value.primaryHomeValue,
    savings: assets.value.savings,
    mortgageBalance: assets.value.mortgageBalance,
    mortgageRate: advancedOptions.value.mortgageRate,
    superannuationBalance: assets.value.superannuationBalance,
    partnerSuperBalance: assets.value.partnerSuperBalance,
    superannuationRate: advancedOptions.value.superannuationRate,
    salary: incomeExpenses.value.salary,
    partnerSalary: incomeExpenses.value.partnerSalary,
    expenses: incomeExpenses.value.expenses,
    currentAge: personalProfile.value.currentAge,
    retireAge: personalProfile.value.retireAge,
    deathAge: advancedOptions.value.deathAge,
    savingsGrowthRate: advancedOptions.value.savingsGrowthRate,
    propertyGrowthRate: advancedOptions.value.propertyGrowthRate,
    propertyRentalYield: advancedOptions.value.propertyRentalYield,
    cpiGrowthRate: advancedOptions.value.cpiGrowthRate,
    pensionAmount: 0,
    pensionStartAge: 67,
    partnerPensionAmount: 0,
    partnerPensionStartAge: 67,
    partnerAge: personalProfile.value.partnerAge,
    partnerRetireAge: personalProfile.value.partnerRetireAge,
    relationshipStatus: personalProfile.value.relationshipStatus,
    isHomeowner: personalProfile.value.isHomeowner,
    zeroNetWorthAtDeath: incomeExpenses.value.zeroNetWorthAtDeath,
    userNpsContributionYears: advancedOptions.value.userNpsContributionYears,
    partnerNpsContributionYears: advancedOptions.value.partnerNpsContributionYears,
    lifeEvents: lifeEvents.value,
    housePurchasePlan: housePurchasePlan.value,
    krPensionBalance: assets.value.krPensionBalance,
    ...(localeStore.locale === 'kr' ? {} : { reverseMortgagePlan: assets.value.reverseMortgagePlan })
  };
};

const draftData = computed(collectAllFormData);
const preparedDraft = computed(() => {
  const accepted = acceptedPlan.value;
  // A freshly entered pair is not retirement history, even when it matches a default
  // or the last accepted estimate while this visitor is still working through setup.
  const newGuidedAges = props.guidedSetup && startedFromDefaults.value &&
    entered.value.has('currentAge') && entered.value.has('retireAge');
  return preparePlannerDraft(draftData.value, accepted, newGuidedAges ? { ...accepted, retireAge: undefined } : accepted);
});
const isActive = (field: string) => isPlannerFieldActive(draftData.value, field);
const errors = computed(() => preparedDraft.value.errors);
const draftBlocked = computed(() => [...pending.value].some(isActive) || Object.keys(errors.value).length > 0);
provide(plannerDraftKey, {
  errors,
  isActive,
  setPending: (field, active) => active ? pending.value.add(field) : pending.value.delete(field)
});

const starterProgress = computed(() => {
  const invalid = new Set([...pending.value, ...Object.keys(errors.value)]);
  const steps = starterStepProgress(entered.value, invalid, localeStore.locale);
  return { steps, complete: Object.values(steps).every(Boolean) && !draftBlocked.value && source.value === 'edited' };
});
// Publish only when the outcome changes; typing that leaves the outcome alone emits nothing.
watch(() => JSON.stringify(starterProgress.value), () => emit('starter-progress', starterProgress.value), { immediate: true });

function focusStarterInput(step: StarterStep) {
  const fields = starterStepFields(step, localeStore.locale);
  const field = fields.find(id => errors.value[id]) ?? fields.find(id => !entered.value.has(id));
  const input = field && formElement.value?.querySelector<HTMLElement>(`#${field}`);
  if (input) focusIntoView(input, 'nearest');
}

async function focusFirstPlannerError() {
  const input = formElement.value?.querySelector<HTMLElement>('[aria-invalid="true"]');
  const section = input?.closest<HTMLElement>('[data-section]')?.dataset.section;
  if (!input || !section) return false;
  toggleSection(section);
  const details = input.closest('details');
  if (details) details.open = true;
  await nextTick();
  focusIntoView(input, 'center');
  return true;
}

defineExpose({ focusStarterInput, focusFirstPlannerError });

function toFinancialProfile(data: StoredFinancialData): FinancialProfile {
  const isKr = localeStore.locale === 'kr';
  return {
    ...data,
    superannuationBalance: data.superannuationBalance + (isKr ? (data.krPensionBalance ?? 0) : 0),
    superannuationRate: isKr ? data.savingsGrowthRate : data.superannuationRate,
    partnerSuperBalance: data.relationshipStatus === 'couple' ? data.partnerSuperBalance : 0
  };
}

const optimizer = computed(() => {
  if (draftBlocked.value || !incomeExpenses.value.zeroNetWorthAtDeath) return null;
  const profile = toFinancialProfile(preparedDraft.value.data);
  const result = calculateExpenseToZeroNetWorth(profile, undefined, undefined, countryConfig.value);
  if (result.feasible === false) return { ...result, feasible: false as const };
  const realBalance = result.finalWealth / (1 + profile.cpiGrowthRate) ** (profile.deathAge - profile.currentAge);
  const outcome = Math.abs(realBalance) < 1 ? 'reached' :
    result.limitingFactor === 'working-cash-flow' ? 'cash_flow' :
    result.limitingFactor === 'search-bounds' ? 'bounds' : 'missed';
  return { ...result, feasible: true as const, realBalance, outcome };
});

const applySuggestion = () => {
  if (optimizer.value?.feasible) incomeExpenses.value.expenses = optimizer.value.optimalExpense;
};

const replaceSavedPlan = () => {
  if (draftBlocked.value || !savedPlanNeedsReplacement.value) return;
  if (!formStorageService.saveToStorage(preparedDraft.value.data, localeStore.locale)) return;
  savedPlanNeedsReplacement.value = false;
  source.value = 'saved';
};

const populateFormsFromData = (data: StoredFinancialData) => {
  personalProfile.value = {
    currentAge: data.currentAge,
    retireAge: data.retireAge,
    partnerAge: data.partnerAge,
    partnerRetireAge: data.partnerRetireAge,
    relationshipStatus: data.relationshipStatus,
    isHomeowner: data.isHomeowner
  };

  assets.value = {
    propertyAssets: data.propertyAssets,
    primaryHomeValue: data.primaryHomeValue ?? 0,
    savings: data.savings,
    mortgageBalance: data.mortgageBalance,
    superannuationBalance: data.superannuationBalance,
    partnerSuperBalance: data.partnerSuperBalance ?? 0,
    krPensionBalance: data.krPensionBalance ?? 0,
    reverseMortgagePlan: { ...(data.reverseMortgagePlan ?? getDefaultReverseMortgagePlan()) }
  };

  incomeExpenses.value = {
    salary: data.salary,
    partnerSalary: data.partnerSalary,
    expenses: data.expenses,
    zeroNetWorthAtDeath: data.zeroNetWorthAtDeath ?? false,
  };

  advancedOptions.value = {
    deathAge: data.deathAge,
    propertyGrowthRate: data.propertyGrowthRate,
    propertyRentalYield: data.propertyRentalYield,
    savingsGrowthRate: data.savingsGrowthRate,
    mortgageRate: data.mortgageRate,
    superannuationRate: data.superannuationRate,
    cpiGrowthRate: data.cpiGrowthRate,
    retireAge: data.retireAge,
    userNpsContributionYears: data.userNpsContributionYears,
    partnerNpsContributionYears: data.partnerNpsContributionYears
  };

  lifeEvents.value = data.lifeEvents ?? [];

  housePurchasePlan.value = data.housePurchasePlan ? { ...data.housePurchasePlan } : getDefaultHousePurchasePlan();
};

// Reset defaults handler
const handleResetDefaults = () => {
  advancedVersion.value++;
  advancedOptions.value = {
    deathAge: defaults.deathAge,
    propertyGrowthRate: defaults.propertyGrowthRate,
    propertyRentalYield: defaults.propertyRentalYield,
    savingsGrowthRate: defaults.savingsGrowthRate,
    mortgageRate: defaults.mortgageRate,
    superannuationRate: defaults.superannuationRate,
    cpiGrowthRate: defaults.cpiGrowthRate,
    retireAge: personalProfile.value.retireAge,
    userNpsContributionYears: undefined,
    partnerNpsContributionYears: undefined
  };
};

let lastPublished: StoredFinancialData;
let loadedLocale: typeof localeStore.locale;
watch(() => localeStore.locale, locale => {
  loadedLocale = locale;
  const saved = formStorageService.readSavedDraft(locale);
  const restored = restorePlannerDraft(saved.data);
  startedFromDefaults.value = !restored;
  source.value = restored ? 'saved' : 'defaults';
  savedPlanNeedsReplacement.value = saved.exists && !restored;
  pending.value.clear();
  // Loaded defaults and saved inputs do not count toward this visit's steps.
  entered.value = new Set();
  draftVersion.value++;
  populateFormsFromData(restored ?? defaults);
  lastPublished = draftData.value;
  acceptedPlan.value = lastPublished;
  emit('update', toFinancialProfile(acceptedPlan.value));
}, { immediate: true });

watch([draftData, draftBlocked], ([data, blocked]) => {
  // The locale can change before its saved inputs replace the previous region's form.
  if (localeStore.locale !== loadedLocale || blocked || lastPublished === data) return;
  lastPublished = data;
  acceptedPlan.value = preparedDraft.value.data;
  emit('update', toFinancialProfile(acceptedPlan.value));
  source.value = 'edited';
  if (!savedPlanNeedsReplacement.value) {
    formStorageService.autoSave(acceptedPlan.value, loadedLocale);
  }
});

watch([source, draftBlocked], ([planSource, blocked]) => {
  emit('status', { source: planSource, blocked });
}, { immediate: true });
</script>

<style scoped>
.asset-form {
  width: 100%;
  max-width: 600px;
  margin: 0 auto;
  padding: 1rem;
  background: var(--bg-secondary);
  border-radius: 0.5rem;
  color: var(--text-label);
  font-family: Inter, system-ui, Avenir, Helvetica, Arial, sans-serif;
}

.privacy-notice {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  padding: 1rem;
  margin-top: 1rem;
  font-size: 0.875rem;
  color: var(--text-secondary);
  line-height: 1.5;
}

.privacy-icon {
  width: 1rem;
  height: 1rem;
  color: #14b8a6;
  flex-shrink: 0;
}

.privacy-notice--unsaved {
  border-color: #f59e0b;
  color: var(--text-label);
}

.privacy-notice--unsaved .privacy-icon {
  color: #f59e0b;
}

.auto-optimize-info {
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  padding: 1rem;
  margin: 1rem 0;
  text-align: left;
}

.auto-optimize-info p,
.plan-notice p {
  margin: 0.5rem 0;
}

.plan-notice {
  padding: 0.75rem;
  margin-bottom: 1rem;
  border-left: 3px solid var(--accent-text);
  background: var(--bg-card);
}

.plan-notice button {
  margin: 0.25rem 0.25rem 0 0;
}

@media (max-width: 640px) {
  .asset-form {
    width: calc(100% - 1rem);
    padding: 0.75rem;
    margin: 0.5rem auto;
    max-width: none;
  }
  
  .privacy-notice {
    padding: 0.5rem;
    font-size: 0.8rem;
  }
}
</style>

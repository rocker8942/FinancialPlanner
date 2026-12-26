<template>
  <div class="dashboard">
    <div class="dashboard-header">
      <h1 class="page-title">
        {{ t('home.title') }}
      </h1>
    </div>
    <div class="dashboard-main">
      <div class="dashboard-right" :class="{ 'with-starter-step': activeStarterStep }">
        <section v-if="showStarterGuide" class="starter-guide" aria-labelledby="starter-heading">
          <template v-if="activeStarterStep">
            <h2 id="starter-heading" ref="starterHeading" tabindex="-1">
              <span class="starter-count">{{ t('planner.starter.step_count', { step: starterIndex + 1, total: starterSteps.length }) }}</span>
              {{ t(`planner.starter.${activeStarterStep}`) }}
            </h2>
            <p>{{ t('planner.starter.step_help') }}</p>
          </template>
          <template v-else>
            <h2 id="starter-heading">{{ t('planner.starter.title') }}</h2>
            <p>{{ t('planner.starter.intro') }}</p>
            <button ref="starterStart" type="button" class="starter-primary" @click="openStarterStep(starterIndex)">
              {{ t(hasStarted ? 'planner.starter.resume' : 'planner.starter.start') }}
            </button>
            <button type="button" class="mobile-results" @click="showResults">{{ t('planner.view_results') }}</button>
          </template>
        </section>
        <div v-else class="form-intro">
          <button type="button" class="mobile-results" @click="showResults">{{ t('planner.view_results') }}</button>
        </div>
        <AssetInputFormRefactored
          ref="plannerForm"
          :shared-draft="sharedDraft"
          :spendable-income="projection[0]?.spendableIncome ?? 0"
          :starter-step="activeStarterStep"
          :guided-setup="showStarterGuide && hasStarted"
          @update="onProfileUpdate"
          @status="status = $event"
          @close-preview="closePreview"
          @show-results="showResults"
          @starter-progress="starterProgress = $event"
        >
          <template #starter-actions>
            <div class="starter-actions" @mousedown="preserveStarterActionTarget">
              <p v-if="starterFeedback" id="starter-feedback" role="status">{{ t(starterFeedback) }}</p>
              <div class="starter-navigation">
                <button v-if="starterIndex > 0" type="button" class="starter-secondary" @click="openStarterStep(starterIndex - 1)">
                  {{ t('planner.starter.back') }}
                </button>
                <button
                  type="button"
                  class="starter-primary"
                  :aria-describedby="starterFeedback ? 'starter-feedback' : undefined"
                  @click="continueStarterPath"
                >
                  {{ t(starterIndex === starterSteps.length - 1 ? 'planner.starter.finish' : 'planner.starter.next') }}
                </button>
              </div>
              <button type="button" class="starter-exit" @click="showFullPlanner">
                {{ t(starterFeedback === 'planner.starter.other_fields_blocked' ? 'planner.starter.review' : 'planner.starter.full_planner') }}
              </button>
            </div>
          </template>
        </AssetInputFormRefactored>
      </div>
      <div class="dashboard-center">
        <h2 ref="resultsHeading" class="results-heading" tabindex="-1">{{ t('planner.results') }}</h2>
        <p v-if="status.blocked" class="results-notice" role="status">{{ t('planner.stale') }}</p>
        <p v-else-if="status.source === 'defaults'" class="results-notice" role="status">{{ t('planner.default_estimate') }}</p>
        <p v-else-if="status.source === 'shared'" class="results-notice">{{ t('planner.shared_results') }}</p>
        <SummaryCards
          v-if="projection.length > 0"
          :projection="projection"
          :current-age="currentProfile?.currentAge || 30"
          :retirement-age="currentProfile?.retireAge || 65"
          :show-inflation-adjusted="showInflationAdjusted"
          :optimal-expense="optimalExpense"
          :cpi-growth-rate="currentProfile?.cpiGrowthRate ?? 0.025"
          :reverse-mortgage-enabled="currentProfile?.reverseMortgagePlan?.enabled === true"
        />
        <PlanComparison
          v-if="currentProfile"
          :key="localeStore.locale"
          :profile="currentProfile"
          :projection="projection"
          :blocked="status.blocked"
        />
        <NetWealthChart
          :projection="projection"
          :current-age="currentProfile?.currentAge"
          :retirement-age="currentProfile?.retireAge"
          :cpi-growth-rate="currentProfile?.cpiGrowthRate"
          :life-events="currentProfile?.lifeEvents || []"
          :house-purchase-plan="currentProfile?.housePurchasePlan"
          :reverse-mortgage-enabled="currentProfile?.reverseMortgagePlan?.enabled === true"
          v-model:showInflationAdjusted="showInflationAdjusted"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import NetWealthChart from '../components/NetWealthChart.vue';
import AssetInputFormRefactored from '../components/AssetInputFormRefactored.vue';
import SummaryCards from '../components/SummaryCards.vue';
import PlanComparison from '../components/PlanComparison.vue';
import { calculateFinancialPlanModular, auCountryConfig, krCountryConfig } from '../utils/calculations/financialPlanOrchestrator';
import { optimizeExpenseToZeroNetWorth } from '../utils/calculations/expenseOptimizer';
import { useLocaleStore } from '../store/locale';
import type { FinancialProfile } from '../utils/financialPlan';
import type { YearlyWealth } from '../utils/models/FinancialTypes';
import { parseSecureUrlFragment } from '../utils/encryption';
import { parsePlannerNumber } from '../utils/plannerDraft';
import { claimStarterGuideVisit, starterSteps, type StarterProgress } from '../utils/starterGuide';
import { focusIntoView } from '../utils/viewport';

const projection = ref<YearlyWealth[]>([]);
const currentProfile = ref<FinancialProfile | null>(null);
// Annual spending that reaches zero at the end of the plan, or null when the optimizer found no feasible amount.
// It comes from the same optimizer as the form's spending suggestion, so the two cannot disagree.
const optimalExpense = ref<number | null>(null);
const showInflationAdjusted = ref(true);
const route = useRoute();
const router = useRouter();
const localeStore = useLocaleStore();
const countryConfig = computed(() => localeStore.locale === 'kr' ? krCountryConfig : auCountryConfig);
const status = ref<{ source: 'defaults' | 'saved' | 'shared' | 'edited'; blocked: boolean }>({ source: 'defaults', blocked: false });
const resultsHeading = ref<HTMLElement | null>(null);

function onProfileUpdate(profile: FinancialProfile) {
  const plan = calculateFinancialPlanModular(profile, countryConfig.value);
  currentProfile.value = profile;
  projection.value = plan.projection;
  const suggestion = optimizeExpenseToZeroNetWorth(profile, undefined, undefined, countryConfig.value);
  optimalExpense.value = suggestion.feasible ? suggestion.optimalExpense : null;
}

// One action brings the projection heading and the summary below it into view, with focus following the heading.
function showResults() {
  if (resultsHeading.value) focusIntoView(resultsHeading.value);
}

const fragment = ref(window.location.hash);
const syncFragment = () => { fragment.value = window.location.hash; };
onMounted(() => window.addEventListener('hashchange', syncFragment));
onUnmounted(() => window.removeEventListener('hashchange', syncFragment));
watch(() => route.fullPath, syncFragment);

const legacyFields = {
  currentAge: 'currentAge', retirementAge: 'retireAge', retireAge: 'retireAge',
  super: 'superannuationBalance', income: 'salary', expense: 'expenses', investmentProperty: 'propertyAssets',
  partnerAge: 'partnerAge', partnerRetirementAge: 'partnerRetireAge', partnerRetireAge: 'partnerRetireAge',
  savings: 'savings', mortgage: 'mortgageBalance', partnerSalary: 'partnerSalary', deathAge: 'deathAge',
  propertyGrowthRate: 'propertyGrowthRate', savingsGrowthRate: 'savingsGrowthRate',
  mortgageRate: 'mortgageRate', superannuationRate: 'superannuationRate',
  cpiGrowthRate: 'cpiGrowthRate', propertyRentalYield: 'propertyRentalYield'
} as const;
const sharedDraft = computed(() => {
  if (fragment.value.startsWith('#enc:')) return { data: parseSecureUrlFragment<unknown>(fragment.value.slice(1)) };
  const data: Record<string, number | string> = {};
  for (const [queryKey, field] of Object.entries(legacyFields)) {
    if (!(queryKey in route.query)) continue;
    const input = route.query[queryKey];
    const kind = /Rate$|Yield$/.test(field) ? 'percentage' : 'number';
    data[field] = typeof input === 'string' ? parsePlannerNumber(input, kind) : NaN;
  }
  if (['partnerAge', 'partnerRetireAge', 'partnerSalary'].some(key => key in data)) data.relationshipStatus = 'couple';
  return Object.keys(data).length ? { data } : null;
});

// The starter guide belongs to a newcomer's first ordinary planner visit in this browser.
// A shared-plan preview neither shows it nor spends that visit.
const firstPlannerVisit = ref(false);
let firstVisitResolved = false;
watch(sharedDraft, shared => {
  if (shared || firstVisitResolved) return;
  firstVisitResolved = true;
  firstPlannerVisit.value = claimStarterGuideVisit();
}, { immediate: true });
const showStarterGuide = computed(() => firstPlannerVisit.value && !sharedDraft.value);

const plannerForm = ref<InstanceType<typeof AssetInputFormRefactored> | null>(null);
const starterProgress = ref<{ steps: StarterProgress; complete: boolean }>({
  steps: { ages: false, balances: false, income: false },
  complete: false
});
const hasStarted = ref(false);
const inStarterPath = ref(false);
const starterIndex = ref(0);
const starterStart = ref<HTMLButtonElement | null>(null);
const starterHeading = ref<HTMLElement | null>(null);
const starterFeedback = ref('');
const activeStarterStep = computed(() =>
  showStarterGuide.value && inStarterPath.value ? starterSteps[starterIndex.value] : null);

function commitActiveInput() {
  // Some browsers leave the field focused when a button is tapped.
  const input = document.activeElement;
  if (input instanceof HTMLInputElement) input.blur();
}

function preserveStarterActionTarget(event: MouseEvent) {
  // Mouse presses and the compatibility mouse press from a tap can move focus before click.
  // Keep focus in the field until click commits it and potentially changes the form height.
  if (event.button === 0 &&
      event.target instanceof Element && event.target.closest('button') &&
      document.activeElement instanceof HTMLInputElement) {
    event.preventDefault();
  }
}

async function openStarterStep(index: number) {
  commitActiveInput();
  hasStarted.value = true;
  inStarterPath.value = true;
  starterIndex.value = index;
  starterFeedback.value = '';
  await nextTick();
  if (starterHeading.value) focusIntoView(starterHeading.value);
}

async function showFullPlanner() {
  commitActiveInput();
  const reviewError = starterFeedback.value === 'planner.starter.other_fields_blocked';
  inStarterPath.value = false;
  starterFeedback.value = '';
  await nextTick();
  if (reviewError && await plannerForm.value?.focusFirstPlannerError()) return;
  if (starterStart.value) focusIntoView(starterStart.value, 'nearest');
}

async function continueStarterPath(event: MouseEvent) {
  const step = activeStarterStep.value;
  if (!step) return;
  const action = event.currentTarget as HTMLButtonElement;
  commitActiveInput();
  await nextTick();
  if (!starterProgress.value.steps[step]) {
    starterFeedback.value = 'planner.starter.check_step';
    plannerForm.value?.focusStarterInput(step);
    return;
  }
  if (starterIndex.value < starterSteps.length - 1) {
    await openStarterStep(starterIndex.value + 1);
    return;
  }
  const unfinishedIndex = starterSteps.findIndex(item => !starterProgress.value.steps[item]);
  if (unfinishedIndex !== -1) {
    await openStarterStep(unfinishedIndex);
    starterFeedback.value = 'planner.starter.check_step';
    return;
  }
  if (!starterProgress.value.complete) {
    starterFeedback.value = 'planner.starter.other_fields_blocked';
    action.focus({ preventScroll: true });
    return;
  }
  firstPlannerVisit.value = false;
  await nextTick();
  showResults();
}

function dismissRestoredGuide(event: PageTransitionEvent) {
  if (event.persisted) firstPlannerVisit.value = false;
}

onMounted(() => window.addEventListener('pageshow', dismissRestoredGuide));
onUnmounted(() => window.removeEventListener('pageshow', dismissRestoredGuide));

async function closePreview() {
  const query = { ...route.query };
  for (const key of Object.keys(legacyFields)) delete query[key];
  await router.replace({ path: route.path, query, hash: '', force: true });
  syncFragment();
}
</script>

<style scoped>
.dashboard {
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
  width: 100%;
  min-height: 100vh;
  padding: 1rem;
  overflow: auto;
}
.dashboard-header {
  margin-bottom: 0.75rem;
  text-align: left;
}

.results-heading {
  margin: 0;
  color: var(--accent-text);
  font-size: 1.25rem;
  scroll-margin-top: 1rem;
}

.results-notice {
  margin: 0;
  padding: 0.75rem 1rem;
  border-left: 3px solid var(--accent-text);
  background: var(--bg-card);
}

.starter-guide {
  width: 100%;
  box-sizing: border-box;
  padding: 0.75rem 1rem;
  border-top: 3px solid var(--accent-text);
  background: var(--bg-card);
  font-size: 0.875rem;
}

.starter-guide h2 {
  margin: 0;
  color: var(--accent-text);
  font-size: 1.125rem;
  font-weight: 650;
}

.starter-guide p {
  margin: 0.5rem 0 0;
  color: var(--text-secondary);
}

.starter-guide h2 {
  scroll-margin-top: 1rem;
}

.starter-count {
  display: block;
  margin-bottom: 0.25rem;
  color: var(--text-secondary);
  font-size: 0.875rem;
}

.starter-primary,
.starter-secondary,
.starter-exit {
  min-height: 44px;
  padding: 0.625rem 0.875rem;
  border: 1px solid transparent;
  border-radius: 0.375rem;
  font-size: 0.9375rem;
  font-weight: 600;
  cursor: pointer;
}

.starter-primary {
  flex: 1;
  background: #0f766e;
  color: #fff;
}

.starter-guide .starter-primary {
  display: block;
  width: 100%;
  margin-top: 0.75rem;
}

.starter-primary:hover {
  background: #115e59;
}

.starter-secondary {
  border-color: var(--border-input);
  background: var(--bg-card);
  color: var(--text-primary);
}

.starter-secondary:hover,
.starter-exit:hover {
  background: var(--hover-bg);
}

.starter-exit {
  align-self: center;
  background: transparent;
  color: var(--accent-text);
  text-decoration: underline;
  text-underline-offset: 0.15em;
}

.starter-guide button:focus-visible,
.starter-actions button:focus-visible {
  outline: 2px solid var(--accent-text);
  outline-offset: 2px;
}

.starter-actions {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.starter-navigation {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.starter-actions p {
  margin: 0 0 0.25rem;
  color: var(--text-primary);
  font-size: 0.875rem;
}

.dashboard-right.with-starter-step {
  gap: 0.5rem;
}

.with-starter-step :deep(.input-with-buttons input) {
  min-height: 44px;
}

.form-intro {
  display: none;
  width: 100%;
  padding: 0 1rem;
  font-size: 0.875rem;
}

.mobile-results {
  display: none;
}

.page-title {
  font-size: 2.5rem;
  font-weight: 700;
  color: var(--accent-text);
  margin: 0;
  line-height: 1.2;
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 1rem;
  flex-wrap: wrap;
}
.dashboard-main {
  display: flex;
  gap: 1.5rem;
  width: 100%;
  flex: 1;
  min-height: 0;
  overflow: auto;
}
.dashboard-center {
  order: -1;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: auto;
  gap: 1rem;
}
.dashboard-right {
  flex: 0 0 320px;
  min-width: 320px;
  max-width: 320px;
  display: flex;
  flex-direction: column;
  gap: 1.5rem;
}

@media (max-width: 1024px) {
  .form-intro {
    display: block;
  }

  .mobile-results {
    display: inline-block;
    min-height: 44px;
    margin-top: 0.75rem;
  }

  .dashboard-main {
    flex-direction: column;
    gap: 1rem;
  }
  
  .dashboard-right {
    flex: none;
    width: 100%;
    min-width: auto;
    max-width: none;
    order: -1;
  }
  
  .dashboard-center {
    order: 1;
  }
}

@media (max-width: 768px) {
  .dashboard {
    padding: 0.5rem;
    min-height: 100svh; /* Use small viewport height for mobile */
  }
  
  .page-title {
    font-size: 2rem;
    gap: 0.5rem;
  }

  .dashboard-main {
    gap: 0.75rem;
    flex: 1;
    min-height: 0;
  }
  
  .dashboard-center {
    flex: 1;
    min-height: 0;
  }
}

@media (max-width: 480px) {
  .dashboard {
    padding: 0;
  }
  
  .page-title {
    font-size: 1.75rem;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.5rem;
  }
  
}

/* iPhone and narrow mobile screens */
@media (max-width: 414px) {
  .dashboard {
    padding: 0;
    /* Center the entire dashboard content */
    align-items: center;
    /* Ensure container never exceeds viewport */
    max-width: 100%;
    width: 100%;
    box-sizing: border-box;
    overflow-x: hidden;
  }

  .dashboard-header {
    /* Center the header content */
    text-align: center;
    width: 100%;
  }

  .page-title {
    font-size: 1.5rem;
    gap: 0.375rem;
    /* Center the title and badge */
    justify-content: center;
    text-align: center;
  }

  .dashboard-main {
    gap: 0.5rem;
    /* Center the main content sections */
    align-items: center;
    width: 100%;
  }

  .dashboard-center {
    /* Full width for mobile - remove centering */
    align-items: stretch;
    width: 100%;
  }

  .dashboard-right {
    /* Remove fixed width constraints for iPhone */
    min-width: unset;
    max-width: unset;
    width: 100%;
    /* Center the form */
    align-items: center;
    margin: 0;
    padding: 0;
  }

  /* Ensure the form doesn't exceed viewport but stays centered */
  .dashboard-right > * {
    max-width: 100%;
    overflow-x: hidden;
  }
}
</style>

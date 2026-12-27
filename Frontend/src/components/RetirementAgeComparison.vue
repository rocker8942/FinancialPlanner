<template>
  <section v-if="offerable" class="retirement-comparison" aria-labelledby="retirement-comparison-heading">
    <!-- Same disclosure as Compare plans: collapsed on every fresh load, and nothing is projected until opened. -->
    <h3 id="retirement-comparison-heading">
      <button
        type="button"
        class="comparison-toggle"
        :aria-expanded="expanded"
        aria-controls="retirement-comparison-details"
        @click="expanded = !expanded"
      >
        <span>{{ t('planner.retirement_comparison.title') }}</span>
        <svg class="chevron-icon" :class="{ open: expanded }" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path fill-rule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clip-rule="evenodd" />
        </svg>
      </button>
    </h3>

    <div id="retirement-comparison-details" v-show="expanded" class="comparison-details">
      <p>{{ t('planner.retirement_comparison.help') }}</p>
      <p v-if="blocked" class="comparison-notice" role="status">{{ t('planner.retirement_comparison.stale') }}</p>
      <template v-if="comparison">
        <p v-for="notice in notices" :key="notice" class="comparison-notice" role="status">{{ notice }}</p>

        <template v-if="base && projected.length > 0">
          <p v-if="!comparison.hasMortgage" class="comparison-notice">{{ t('planner.retirement_comparison.no_mortgage') }}</p>
          <p v-if="takeaway" class="comparison-takeaway">{{ takeaway }}</p>

          <table>
            <caption>{{ t('planner.retirement_comparison.dollar_basis') }}</caption>
            <thead>
              <tr>
                <th scope="col">{{ t('planner.retirement_comparison.metric') }}</th>
                <th v-for="outcome in base.outcomes" :key="outcome.retirementAge" scope="col">
                  {{ t('planner.retirement_comparison.retire_at', { age: outcome.retirementAge }) }}
                  <span v-if="outcome.retirementAge === profile.retireAge" class="plan-badge">
                    {{ t('planner.retirement_comparison.in_plan') }}
                  </span>
                </th>
              </tr>
            </thead>
            <!-- One row group per set of assumptions under the same two age columns: the plan as entered,
                 then each stress test. Every group opens with a full-width heading that names the rows
                 below it, and a stress test also states the rates it moved. -->
            <tbody v-for="test in comparison.stressTests" :key="test.id">
              <tr class="group-heading">
                <th scope="rowgroup" :colspan="columns">
                  <span class="group-title">{{ groupTitle(test) }}</span>
                  <span v-for="line in assumptionLines(test)" :key="line.key" class="group-assumption">
                    {{ line.name }} <span class="rate-change">{{ pct(line.from) }} → {{ pct(line.to) }}</span>
                  </span>
                </th>
              </tr>
              <tr v-if="!test.applicable">
                <td :colspan="columns" class="stress-note">{{ t('planner.retirement_comparison.stress_not_applicable') }}</td>
              </tr>
              <template v-else>
                <tr>
                  <th scope="row">{{ t('planner.retirement_comparison.mortgage_at_retirement') }}</th>
                  <td v-for="outcome in test.outcomes" :key="outcome.retirementAge">{{ mortgageText(outcome) }}</td>
                </tr>
                <tr>
                  <th scope="row">{{ t('planner.retirement_comparison.first_shortfall') }}</th>
                  <td v-for="outcome in test.outcomes" :key="outcome.retirementAge">{{ shortfallText(outcome) }}</td>
                </tr>
                <tr>
                  <th scope="row">{{ t('planner.retirement_comparison.shortfall_amount') }}</th>
                  <td v-for="outcome in test.outcomes" :key="outcome.retirementAge">{{ shortfallAmountText(outcome) }}</td>
                </tr>
                <tr v-if="test.id === 'base'">
                  <th scope="row">{{ t('planner.retirement_comparison.first_pension') }}</th>
                  <td v-for="outcome in test.outcomes" :key="outcome.retirementAge">{{ pensionText(outcome) }}</td>
                </tr>
              </template>
            </tbody>
          </table>

          <p>{{ t('planner.retirement_comparison.shortfall_help') }}</p>
          <p>{{ t('planner.retirement_comparison.stress_help') }}</p>
        </template>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLocaleStore } from '../store/locale';
import { formatCurrency, formatPercentage } from '../utils/formatters';
import { compareRetirementAges, DEFAULT_RETIREMENT_COMPARISON_AGES } from '../utils/calculations/financialPlanOrchestrator';
import type {
  FinancialProfile,
  ICountryConfig,
  RetirementAgeOutcome,
  RetirementStressTest
} from '../utils/models/FinancialTypes';

// The projection comes from the shared calculation on a copy of the entered plan. Nothing here
// writes back to the form, so saved and current inputs stay as the visitor left them.
const props = defineProps<{ profile: FinancialProfile; countryConfig: ICountryConfig; blocked: boolean }>();
const { t } = useI18n();
const localeStore = useLocaleStore();
const fmt = (value: number) => formatCurrency(value, localeStore.locale);
const pct = (value: number) => `${formatPercentage(value)}%`;

// Collapsed on every fresh load; the page session alone holds the open state.
const expanded = ref(false);
// An age the household has already passed is not a choice. Without one age still ahead there is
// nothing to decide, so the entry point itself is withheld.
const offerable = computed(() => DEFAULT_RETIREMENT_COMPARISON_AGES.some(age => age >= props.profile.currentAge));
// Only the open panel projects, so typing in the form never pays for six extra projections.
const comparison = computed(() =>
  expanded.value && offerable.value ? compareRetirementAges(props.profile, props.countryConfig) : null);
const base = computed(() => comparison.value?.stressTests[0]);
const projected = computed(() => base.value?.outcomes.filter(outcome => outcome.status === 'projected') ?? []);
const columns = computed(() => (base.value?.outcomes.length ?? 0) + 1);
const currentYear = new Date().getFullYear();

// Why an age has no figures, or why its figures stop at retirement.
const notices = computed(() => {
  const messages = new Set<string>();
  for (const outcome of base.value?.outcomes ?? []) {
    if (outcome.status === 'age-past') {
      messages.add(t('planner.retirement_comparison.age_passed', { age: outcome.retirementAge, current: props.profile.currentAge }));
    } else if (outcome.status === 'horizon-too-short') {
      messages.add(t('planner.retirement_comparison.horizon_too_short', { age: outcome.retirementAge, end: outcome.planEndAge }));
    } else if (outcome.status === 'invalid-input') {
      messages.add(t('planner.retirement_comparison.invalid'));
    } else if (outcome.retirementYearsInPlan === 0) {
      messages.add(t('planner.retirement_comparison.ends_at_retirement', { age: outcome.retirementAge }));
    }
  }
  return [...messages];
});

// One sentence on the outcome that matters most. A plan that ends in the retirement year
// cannot support it, so that case stays with the notice above.
const takeaway = computed(() => {
  const [early, late] = base.value?.outcomes ?? [];
  if (!early || !late || early.status !== 'projected' || late.status !== 'projected') return '';
  if (early.retirementYearsInPlan === 0 || late.retirementYearsInPlan === 0) return '';
  const first = early.firstShortfall;
  const second = late.firstShortfall;
  const key = 'planner.retirement_comparison';
  if (!first || !second) {
    if (first) return t(`${key}.takeaway_only`, { age: early.retirementAge });
    if (second) return t(`${key}.takeaway_only`, { age: late.retirementAge });
    return t(`${key}.takeaway_neither`, { end: early.planEndAge });
  }
  if (first.age === second.age) return t(`${key}.takeaway_same`, { age: first.age });
  return first.age < second.age
    ? t(`${key}.takeaway_earlier`, { early: early.retirementAge, years: second.age - first.age, late: late.retirementAge })
    : t(`${key}.takeaway_later`, { early: early.retirementAge, years: first.age - second.age, late: late.retirementAge });
});

const isProjected = (outcome: RetirementAgeOutcome) => outcome.status === 'projected';
// A plan that ends in the retirement year shows no retirement years, so "none" would overstate it.
const assessable = (outcome: RetirementAgeOutcome) => isProjected(outcome) && (outcome.retirementYearsInPlan ?? 0) > 0;

function mortgageText(outcome: RetirementAgeOutcome) {
  const debt = outcome.mortgageDebtAtRetirementToday;
  if (debt === null) return '—';
  // A reverse mortgage that took over the home loan leaves no ordinary mortgage but real debt.
  const reverse = outcome.reverseMortgageDebtAtRetirementToday ?? 0;
  if (reverse >= 0.5) {
    return `${fmt(debt)} (${t('planner.retirement_comparison.reverse_mortgage_note', { amount: fmt(reverse) })})`;
  }
  if (debt < 0.5) return comparison.value?.hasMortgage ? t('planner.retirement_comparison.paid_off') : t('planner.retirement_comparison.no_mortgage');
  return fmt(debt);
}

function shortfallText(outcome: RetirementAgeOutcome) {
  if (!assessable(outcome)) return isProjected(outcome) ? t('planner.retirement_comparison.not_assessable') : '—';
  const shortfall = outcome.firstShortfall;
  return shortfall
    ? t('planner.retirement_comparison.shortfall_at', { age: shortfall.age, year: currentYear + shortfall.yearsFromNow })
    : t('planner.retirement_comparison.no_shortfall', { end: outcome.planEndAge });
}

function shortfallAmountText(outcome: RetirementAgeOutcome) {
  const shortfall = outcome.firstShortfall;
  return assessable(outcome) && shortfall ? fmt(shortfall.amountToday) : '—';
}

function pensionText(outcome: RetirementAgeOutcome) {
  return outcome.firstPensionAge === null
    ? t('planner.retirement_comparison.no_pension')
    : t('planner.retirement_comparison.pension_from', { age: outcome.firstPensionAge });
}

const superRateLabel = computed(() => t(localeStore.locale === 'kr' ? 'planner.comparison.pension_growth' : 'form.advanced.super_rate_label'));

function groupTitle(test: RetirementStressTest) {
  const key = 'planner.retirement_comparison';
  return test.id === 'base'
    ? t(`${key}.base_case`)
    : t(test.id === 'higher-mortgage-rate' ? `${key}.stress_higher_rate` : `${key}.stress_lower_returns`);
}

// The lines under a stress heading state the exact rates the test moved, so the visitor can see what was stressed.
function assumptionLines(test: RetirementStressTest) {
  const rates = test.id === 'higher-mortgage-rate'
    ? [{ key: 'mortgageRate', change: test.mortgageRate, name: t('form.advanced.mortgage_rate_label') }]
    : [
        { key: 'savingsGrowthRate', change: test.savingsGrowthRate, name: t('form.advanced.savings_growth_label') },
        { key: 'superannuationRate', change: test.superannuationRate, name: superRateLabel.value }
      ];
  return rates.flatMap(({ key, change, name }) =>
    change ? [{ key, name, from: change.from, to: change.to }] : []);
}
</script>

<style scoped>
.retirement-comparison {
  padding: 0.5rem;
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  background: var(--bg-card);
}

/* Same disclosure treatment as Compare plans: a quiet full-width bar that highlights on hover. */
.comparison-toggle {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  padding: 0.5rem 0.75rem;
  border: 1px solid transparent;
  border-radius: 0.375rem;
  background: transparent;
  color: var(--accent-text);
  font: inherit;
  font-weight: 650;
  text-align: left;
  user-select: none;
  cursor: pointer;
}

.comparison-toggle:hover {
  border-color: var(--accent);
  background-color: var(--hover-bg);
}

.comparison-toggle:focus-visible {
  outline: 2px solid var(--accent-text);
  outline-offset: 2px;
}

.chevron-icon {
  width: 1rem;
  height: 1rem;
  flex-shrink: 0;
  margin-left: auto;
  opacity: 0.6;
  transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.15s ease;
}

.comparison-toggle:hover .chevron-icon,
.chevron-icon.open {
  opacity: 1;
}

.chevron-icon.open {
  transform: rotate(180deg);
}

.comparison-details {
  padding: 0.5rem;
}

h3 {
  margin: 0;
  color: var(--accent-text);
  font-weight: 650;
}

p,
caption {
  margin: 0.25rem 0;
  color: var(--text-secondary);
  font-size: 0.875rem;
}

.comparison-notice {
  padding: 0.5rem 0.75rem;
  border-left: 3px solid var(--accent-text);
  background: var(--bg-secondary);
  color: var(--text-primary);
}

.comparison-takeaway {
  color: var(--text-primary);
  font-weight: 600;
}

table {
  width: 100%;
  margin-top: 0.625rem;
  border-collapse: collapse;
  font-size: 0.875rem;
}

caption {
  text-align: left;
}

th,
td {
  padding: 0.5rem 0.375rem;
  text-align: right;
  vertical-align: top;
  /* break-word rather than anywhere: a column is never sized below its longest word, so on a phone
     the label wraps between words while each amount stays whole. */
  overflow-wrap: break-word;
  border-bottom: 1px solid var(--border-color);
}

th:first-child {
  text-align: left;
}

thead th {
  color: var(--accent-text);
}

td {
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

tbody tr:last-child > * {
  border-bottom: 0;
}

/* Every group opens with a full-width heading band, so its rows read as one block. --hover-bg is the
   one neutral surface token that stays distinct from the card in both the light and the dark theme. */
.group-heading th {
  padding: 0.625rem 0.375rem;
  background: var(--hover-bg);
  color: var(--text-primary);
  font-weight: 650;
}

/* Open space after a group's last figure, then an accent rule, before the next stress test begins. */
tbody:not(:last-of-type) tr:last-child > * {
  padding-bottom: 1.25rem;
}

tbody + tbody .group-heading th {
  border-top: 2px solid var(--accent-text);
}

.group-title,
.group-assumption {
  display: block;
}

.group-assumption {
  margin-top: 0.125rem;
  color: var(--text-secondary);
  font-weight: 400;
}

/* A rate change stays on one line, so the arrow never opens a line without the rate it moves from. */
.rate-change {
  white-space: nowrap;
}

.stress-note {
  text-align: left;
  color: var(--text-secondary);
}

.plan-badge {
  display: inline-block;
  margin-left: 0.375rem;
  padding: 0.0625rem 0.375rem;
  border: 1px solid var(--border-input);
  border-radius: 0.75rem;
  color: var(--text-secondary);
  font-size: 0.6875rem;
  font-weight: 500;
  white-space: nowrap;
}

/* Korean sentences and labels should wrap between words rather than inside one. */
:lang(ko) .comparison-notice,
:lang(ko) .comparison-takeaway,
:lang(ko) th,
:lang(ko) td {
  word-break: keep-all;
}
</style>

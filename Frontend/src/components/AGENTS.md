# COMPONENT GUIDE

## OVERVIEW

Planner UI composition boundary: grouped financial inputs, summary cards, navigation, and the ECharts wealth projection.

## WHERE TO LOOK

| Task | Location | Notes |
|---|---|---|
| Active form shell | `AssetInputFormRefactored.vue` | Prefer over legacy `AssetInputForm.vue` |
| Shared field controls | `forms/FormSection.vue`, `forms/FormInputWithButtons.vue` | Reuse before adding form markup |
| Personal inputs | `forms/PersonalProfileForm.vue` | Age, relationship, retirement data |
| Asset inputs | `forms/AssetsForm.vue` | Property, savings, mortgage, super |
| Income/expense inputs | `forms/IncomeExpensesForm.vue` | Gross package and living expense |
| Projection options | `forms/AdvancedOptionsForm.vue` | Rates and plan end age |
| Life-event inputs | `forms/LifeEventsForm.vue`, `forms/HousePurchaseForm.vue` | One-off plan changes |
| Wealth chart | `NetWealthChart.vue` | Keep data transformation separate from ECharts options |

## CONVENTIONS

- Keep child forms focused on one input group; assemble the complete profile only at the form-shell boundary.
- Preserve typed props/emits and the existing update flow into `HomeView`.
- Reuse validation and formatting composables instead of duplicating field rules.
- Update both en-AU and ko-KR locale keys for user-visible copy.
- Check narrow mobile layouts for label/input overlap after form changes.

## ANTI-PATTERNS

- Do not extend the 2,000+ line legacy `AssetInputForm.vue` for new active behavior.
- Do not calculate canonical financial projections inside Vue components.
- Do not hardcode a second set of shared controls or validation rules in individual form groups.

## LOCAL CHECKS

- Exercise the changed input group through `AssetInputFormRefactored` and confirm its emitted profile values.
- For layout changes, check the narrowest supported viewport and both locale text lengths.
- For chart changes, verify tooltip, legend, and series behavior—not only initial rendering.

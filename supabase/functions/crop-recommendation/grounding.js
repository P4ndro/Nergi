// Shared by the edge function and scripts/rerun-evals.mjs, so the evaluation tests the deployed rules.

export function groundingRules({ hasCropRow, weatherIsEstimate, hasSoilReport }) {
  const rules = [
    "Never state an amount or application rate for any fertilizer, soil amendment or other product.",
  ];
  if (!hasCropRow) {
    rules.push(
      "The retrieved references contain no entry for this crop. This overrides your own knowledge: state no pH value or range, soil preference, planting window, rotation or crop-specific treatment, and name no pest or disease unless it appears in retrievedReferences.pestsAndDiseases. Say in the summary that reference facts for this crop are unavailable. Keep advice to soil testing, observation and general care.",
    );
  }
  if (weatherIsEstimate) {
    rules.push(
      "The weather is a built-in generic estimate. Never call it current conditions or a forecast; every time you use its values, call them a generic estimate.",
    );
  }
  if (!hasSoilReport) {
    rules.push('No soil report is provided: soilReportSummary must be present and set to null.');
  }
  return rules;
}

export function modelSettings(model) {
  return {
    model,
    temperature: 0.2,
    // Groq counts this against the tokens-per-minute limit (8000), so prompt + this must stay below it.
    max_completion_tokens: 6000,
    // Less hidden reasoning leaves room for the answer, especially in Georgian.
    ...(model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
    response_format: { type: "json_object" },
  };
}

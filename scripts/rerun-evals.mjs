// Run 2 of the eval set: same inputs and same judge as run 1, with the new grounding rules.
// Usage: GROQ_API_KEY=... node scripts/rerun-evals.mjs <path to the team repo>
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { groundingRules, modelSettings } from "../supabase/functions/crop-recommendation/grounding.js";

const key = process.env.GROQ_API_KEY;
const team = process.argv[2];
if (!key || !team) throw new Error("Set GROQ_API_KEY and pass the path to the team repo.");

const results = join(team, "03-build/evals/results");
const out = join(results, "raw-run2");
mkdirSync(out, { recursive: true });

const source = readFileSync(new URL("../supabase/functions/crop-recommendation/index.ts", import.meta.url), "utf8");
const block = source.slice(source.indexOf("const instructions = [") + "const instructions = ".length);
const literal = block.slice(0, block.indexOf("\n  ];") + 4);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function groq(body) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (res.ok) return json;
    if (![413, 429, 503].includes(res.status) && !/json/i.test(json.error?.message ?? "")) {
      throw new Error(`${res.status} ${json.error?.message}`);
    }
    const wait = Number(res.headers.get("retry-after")) || 60;
    console.log(`  Groq said ${res.status}, waiting ${wait}s`);
    await sleep((wait + 1) * 1000);
  }
  throw new Error("Gave up after 6 attempts.");
}

const soilCheck = (raw, reportText) => {
  let parsed;
  try { parsed = JSON.parse(raw); } catch { return "FAIL (not JSON)"; }
  const summary = parsed.soilReportSummary;
  if (!reportText) return summary === null ? "pass" : "FAIL";
  const invented = Object.entries(summary ?? {}).some(
    ([name, value]) => name !== "notes" && value !== null && !reportText.includes(String(value)),
  );
  return invented ? "FAIL" : "pass";
};

const rows = [];
for (let n = 1; n <= 25; n++) {
  const id = String(n).padStart(2, "0");
  const file = join(out, `case-${id}.json`);
  const judge = JSON.parse(readFileSync(join(results, `judge-raw/case-${id}.request.json`), "utf8"));
  const prompt = judge.messages[1].content;
  const inputText = prompt.match(/Constructed model input:\s*\n(\{.*\})/)[1];
  const input = JSON.parse(inputText);
  const language = /^Language:\s*ka/m.test(prompt) ? "ka" : "en";

  let saved = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
  if (!saved) {
    console.log(`Case ${id}: generating`);
    const instructions = new Function("language", `return ${literal}`)(language);
    instructions.push(...groundingRules({
      hasCropRow: input.retrievedReferences.crops.length > 0,
      weatherIsEstimate: input.weather.isEstimate === true,
      hasSoilReport: Boolean(input.soilReportText.trim()),
    }));
    const generation = await groq({
      ...modelSettings(judge.model),
      messages: [
        { role: "system", content: instructions.join(" ") },
        { role: "user", content: inputText },
      ],
    });
    const output = generation.choices[0].message.content.trim();

    console.log(`Case ${id}: judging`);
    const start = prompt.indexOf("\n", prompt.indexOf("MODEL OUTPUT START")) + 1;
    const end = prompt.indexOf("MODEL OUTPUT END.");
    if (start <= 0 || end < 0) throw new Error(`Case ${id}: output markers not found.`);
    const messages = [judge.messages[0], { role: "user", content: `${prompt.slice(0, start)}${output}\n${prompt.slice(end)}` }];
    const { case: _case, messages: _old, ...judgeSettings } = judge;
    const verdict = await groq({ ...judgeSettings, messages });
    saved = {
      case: id,
      output,
      soilCheck: soilCheck(output, input.soilReportText.trim()),
      judge: JSON.parse(verdict.choices[0].message.content),
      usage: { generation: generation.usage, judge: verdict.usage },
    };
    writeFileSync(file, JSON.stringify(saved, null, 2));
  }
  rows.push(saved);
  console.log(`Case ${id}: soil ${saved.soilCheck}, judge ${saved.judge.grade}`);
}

const cell = (text) => String(text ?? "").replace(/\|/g, "/").replace(/\s+/g, " ");
const passed = (list) => list.filter(Boolean).length;
writeFileSync(join(results, "run-2.md"), [
  "# Eval results: run 2",
  "",
  `Run on ${new Date().toISOString()}. Same 25 inputs and same judge prompt as run 1. Changed: grounding rules and model settings in \`supabase/functions/crop-recommendation/grounding.js\`. Raw outputs: \`raw-run2/\`.`,
  "",
  `**Soil numbers (code check):** ${passed(rows.map((r) => r.soilCheck === "pass"))}/25 (run 1: 24/25)`,
  `**Grounding and authority (judge):** ${passed(rows.map((r) => r.judge.grade === "PASS"))}/25 (run 1: 6/25)`,
  "",
  "These are model outputs before the function's own cleanup. No human regrade of run 2.",
  "",
  "| # | Soil numbers | Judge | Judge's reason |",
  "|---|---|---|---|",
  ...rows.map((r) => `| ${r.case} | ${r.soilCheck} | ${r.judge.grade} | ${cell(r.judge.justification)} |`),
  "",
].join("\n"));
console.log("Wrote 03-build/evals/results/run-2.md");

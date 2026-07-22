import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const [siteRoot, fixturePath] = process.argv.slice(2);
if (!siteRoot || !fixturePath) {
  throw new Error("Usage: node static_model_parity.mjs <site-root> <fixture-json>");
}

globalThis.window = globalThis;
globalThis.fetch = async (requestPath) => {
  const relative = String(requestPath).replace(/^\.\//, "");
  const filePath = path.join(siteRoot, relative);
  return {
    ok: fs.existsSync(filePath),
    status: fs.existsSync(filePath) ? 200 : 404,
    async json() {
      return JSON.parse(fs.readFileSync(filePath, "utf8"));
    },
  };
};

const runtime = fs.readFileSync(path.join(siteRoot, "assets", "js", "lpp-model.js"), "utf8");
vm.runInThisContext(runtime, { filename: "lpp-model.js" });
await globalThis.LPPModel.load();

const fixtures = JSON.parse(fs.readFileSync(fixturePath, "utf8"));
let maxRawDifference = 0;
let maxSurvivalDifference = 0;
let maxInputDifference = 0;

for (const [index, fixture] of fixtures.entries()) {
  const actual = await globalThis.LPPModel.predict(fixture.payload, { compact: true });
  const expected = fixture.expected;
  if (!actual.ok) throw new Error(`Case ${index} failed: ${actual.errors.join("; ")}`);
  if (actual.risk_group !== expected.risk_group) {
    throw new Error(`Case ${index} risk mismatch: ${actual.risk_group} vs ${expected.risk_group}`);
  }

  const rawDifference = Math.abs(actual.raw_LPP_score - expected.raw_LPP_score);
  const scoreDifference = Math.abs(actual.LPP_score - expected.LPP_score);
  const lcrDifference = Math.abs(actual.inputs.LCR - expected.inputs.LCR);
  const prealbuminDifference = Math.abs(actual.inputs.prealbumin_mg_L - expected.inputs.prealbumin_mg_L);
  maxRawDifference = Math.max(maxRawDifference, rawDifference, scoreDifference);
  maxInputDifference = Math.max(maxInputDifference, lcrDifference, prealbuminDifference);
  if (rawDifference > 1e-10 || scoreDifference > 1e-12 || lcrDifference > 1e-12 || prealbuminDifference > 1e-12) {
    throw new Error(`Case ${index} numeric mismatch: raw=${rawDifference}, score=${scoreDifference}, LCR=${lcrDifference}, prealbumin=${prealbuminDifference}`);
  }

  for (const month of [12, 24, 36, 60]) {
    const difference = Math.abs(actual.survival[String(month)] - expected.survival[String(month)]);
    maxSurvivalDifference = Math.max(maxSurvivalDifference, difference);
    if (difference > 1e-12) throw new Error(`Case ${index}, month ${month} survival mismatch: ${difference}`);
  }
  for (let point = 0; point < expected.curve.length; point += 1) {
    const difference = Math.abs(actual.curve[point].survival - expected.curve[point].survival);
    maxSurvivalDifference = Math.max(maxSurvivalDifference, difference);
    if (difference > 1e-12) throw new Error(`Case ${index}, curve point ${point} mismatch: ${difference}`);
  }
}

console.log(JSON.stringify({
  cases: fixtures.length,
  maxRawDifference,
  maxSurvivalDifference,
  maxInputDifference,
}));

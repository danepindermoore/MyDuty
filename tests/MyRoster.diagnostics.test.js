const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const rosterScriptPath = path.join(__dirname, "..", "assets", "js", "MyRoster", "MyRoster.js");
const rosterScript = fs.readFileSync(rosterScriptPath, "utf8")
  .replace(/^init\(\);\s*$/m, "");

function loadSummarizer() {
  const context = {
    document: { getElementById: () => ({}) },
    FBP: { createPage: () => {} },
    console
  };
  vm.runInNewContext(
    `${rosterScript}\nglobalThis.__testApi = { summarizeDayBlocks };`,
    context,
    { filename: rosterScriptPath }
  );
  return context.__testApi.summarizeDayBlocks;
}

test("diagnostic day-block samples report parsing signals without roster details", () => {
  const summarizeDayBlocks = loadSummarizer();
  const samples = summarizeDayBlocks([
    "MON 04 JAN Report at 0600 Local Time LHR 0800 BA123 LHR JFK 1200 ALEX SMITH IFM"
  ]);
  const report = JSON.stringify(samples);

  assert.equal(samples.recognizedCount, 1);
  assert.equal(samples.samples[0].label, "MON 04 JAN");
  assert.equal(samples.samples[0].hasFlightPattern, true);
  assert.equal(samples.samples[0].hasTimedDutyPattern, false);
  assert.equal(samples.samples[0].hasReportTime, true);
  assert.equal(samples.samples[0].hasClearTime, false);
  assert.equal(samples.samples[0].hasAllDayText, false);
  assert.doesNotMatch(report, /BA123|LHR|JFK|ALEX|SMITH/);
});

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const rosterScriptPath = path.join(__dirname, "..", "assets", "js", "MyRoster", "MyRoster.js");
const rosterScript = fs.readFileSync(rosterScriptPath, "utf8")
  .replace(/^init\(\);\s*$/m, "");

function loadParser() {
  const context = {
    document: { getElementById: () => ({}) },
    FBP: { createPage: () => {} },
    BA_ROSTER_DATA: {
      OFF: { eventType: "allday", calendarTitle: "OFF DUTY" },
      SDO: { eventType: "allday", calendarTitle: "STANDBY DAY OFF" }
    },
    console
  };
  vm.runInNewContext(
    `${rosterScript}\nglobalThis.__testApi = { parseRosterBlocks, reconcileRosterAndGeneratedEvents, buildICS };`,
    context,
    { filename: rosterScriptPath }
  );
  return context.__testApi;
}

function predictedWrapDay() {
  return {
    type: "all_day_duty",
    title: "OFF",
    date: "2027-01-04",
    allDay: true,
    wrapDay: true,
    dutyClassification: "OFF",
    notes: "Wrap day",
    metadata: { wrapDay: true, userLabel: "manual wrap" },
    uidBase: "future_off_duty|2027-01-04",
    fingerprint: "future_off_duty|2027-01-04",
    source: "generated"
  };
}

function parse(parser, body) {
  return parser.parseRosterBlocks([`MON 04 JAN ${body}`], 2027);
}

test("published OFF DUTY reconciles with the predicted wrap day and retains identity and metadata", () => {
  const parser = loadParser();
  const result = parser.reconcileRosterAndGeneratedEvents(
    parse(parser, "OFF"),
    [predictedWrapDay()]
  );

  assert.equal(result.rosterEvents.length, 1);
  assert.equal(result.generatedEvents.length, 0);
  assert.equal(result.conflictCount, 0);
  assert.equal(result.rosterEvents[0].dutyClassification, "OFF_DUTY");
  assert.equal(result.rosterEvents[0].title, "OFF DUTY");
  assert.equal(result.rosterEvents[0].wrapDay, true);
  assert.equal(result.rosterEvents[0].uidBase, "future_off_duty|2027-01-04");
  assert.match(result.rosterEvents[0].notes, /Wrap day/);
  assert.equal(result.rosterEvents[0].metadata.userLabel, "manual wrap");

  const ics = parser.buildICS(result.rosterEvents);
  assert.match(ics, /UID:future_off_duty\|2027-01-04@roster-calendar/);
  assert.match(ics, /X-MYROSTER-WRAP-DAY:TRUE/);
  assert.match(ics, /X-MYROSTER-METADATA:.*userLabel/);
});

test("repeated imports of the same OFF roster remain idempotent", () => {
  const parser = loadParser();
  const importRoster = () => parser.reconcileRosterAndGeneratedEvents(
    parse(parser, "OFF"),
    [predictedWrapDay()]
  );

  const firstImport = importRoster();
  const secondImport = importRoster();

  assert.equal(firstImport.rosterEvents.length, 1);
  assert.equal(secondImport.rosterEvents.length, 1);
  assert.equal(firstImport.generatedEvents.length, 0);
  assert.equal(secondImport.generatedEvents.length, 0);
  assert.equal(firstImport.rosterEvents[0].uidBase, secondImport.rosterEvents[0].uidBase);
  assert.equal(firstImport.rosterEvents[0].notes, secondImport.rosterEvents[0].notes);
});

test("a different published duty supersedes the wrap prediction and is flagged", () => {
  const parser = loadParser();
  const result = parser.reconcileRosterAndGeneratedEvents(
    parse(parser, "SDO"),
    [predictedWrapDay()]
  );
  const actualDuty = result.rosterEvents[0];

  assert.equal(result.rosterEvents.length, 1);
  assert.equal(result.generatedEvents.length, 0);
  assert.equal(result.conflictCount, 1);
  assert.equal(actualDuty.title, "STANDBY DAY OFF");
  assert.equal(actualDuty.dutyClassification, "STANDBY_DAY_OFF");
  assert.match(actualDuty.reconciliationWarning, /published roster is authoritative/i);
  assert.equal(actualDuty.uidBase, "future_off_duty|2027-01-04");
  assert.match(parser.buildICS(result.rosterEvents), /Predicted wrap day conflicts/);
});

test("multiple flight sectors on a predicted wrap date remain separate", () => {
  const parser = loadParser();
  const flights = parser.parseRosterBlocks(
    ["MON 04 JAN 0800 BA123 LHR JFK 1200 1400 BA456 JFK LHR 2200"],
    2027
  );
  const result = parser.reconcileRosterAndGeneratedEvents(flights, [predictedWrapDay()]);
  const flightEvents = result.rosterEvents.filter(event => event.type === "flight");

  assert.equal(flightEvents.length, 2);
  assert.deepEqual(Array.from(flightEvents, event => event.flightNo), ["BA123", "BA456"]);
  assert.equal(result.generatedEvents.length, 0);
  assert.equal(result.conflictCount, 1);
  assert.ok(flightEvents.some(event => event.reconciliationWarning));
});

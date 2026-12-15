const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const rosterScriptPath = path.join(__dirname, "..", "assets", "js", "MyRoster", "MyRoster.js");
const rosterScript = fs.readFileSync(rosterScriptPath, "utf8")
  .replace(/^init\(\);\s*$/m, "");

function loadParser(BA_ROSTER_DATA = {}) {
  const context = {
    document: { getElementById: () => ({}) },
    FBP: { createPage: () => {} },
    BA_ROSTER_DATA,
    console
  };
  vm.runInNewContext(
    `${rosterScript}\nglobalThis.__testApi = { extractRosterYear, splitIntoDayBlocks, parseRosterBlocks, buildICS };`,
    context,
    { filename: rosterScriptPath }
  );
  return context.__testApi;
}

test("future FL8 weeks do not roll December 2026 and January 2027 flights forward", () => {
  const parser = loadParser();
  const text = [
    "Roster for cabin crew 01 DEC 26 onwards",
    "MON 04 JAN PT TIME NON WORKING FL8",
    "MON 03 MAY PT TIME NON WORKING FL8",
    "MON 04 OCT PT TIME NON WORKING FL8",
    "FRI 31 DEC PT TIME NON WORKING FL8",
    "TUE 29 DEC Report at 0600 Local Time LHR 0800 BA123 LHR JFK 1200 JOHN SMITH IFM",
    "FRI 01 JAN Clear at 1600 (FRI 01 JAN) Local Time LHR 0800 BA124 JFK LHR 1500"
  ].join(" ");

  const referenceYear = parser.extractRosterYear(text);
  const events = parser.parseRosterBlocks(parser.splitIntoDayBlocks(text), referenceYear);
  const flights = events.filter(event => event.type === "flight");

  assert.equal(referenceYear, 2026);
  assert.deepEqual(Array.from(flights, event => event.date), ["2026-12-29", "2027-01-01"]);
  assert.equal(flights[0].startLocal.slice(0, 10), "2026-12-29");
  assert.equal(flights[0].endLocal.slice(0, 10), "2026-12-29");
  assert.match(flights[0].title, /RPT @ 0600 Local Time LHR/);
  assert.deepEqual(Array.from(flights[0].crew), ["John Smith"]);
  assert.match(flights[1].title, /Clear @ 1600 Local Time LHR/);

  const downroute = events.find(event => event.type === "downroute");
  assert.ok(downroute);
  assert.equal(downroute.date, "2026-12-29");

  const expectedStartUtc = Date.UTC(2026, 11, 29, 8);
  assert.ok(flights[0].uidBase.includes("2026-12-29"));
  assert.ok(flights[0].uidBase.includes(String(expectedStartUtc)));

  const ics = parser.buildICS(events);
  assert.match(ics, /DTSTART:20261229T080000Z/);
  assert.match(ics, /DTEND:20261229T120000Z/);
  assert.match(ics, /DTSTART:20270101T080000Z/);
  assert.ok(ics.includes(`UID:flight|2026-12-29|BA123|LHR|JFK|${expectedStartUtc}@roster-calendar`));
});

test("weekday labels reject dates inconsistent with the roster", () => {
  const parser = loadParser();
  assert.equal(parser.extractRosterYear("Roster for cabin crew 01 DEC 2026 onwards"), 2026);
  assert.throws(
    () => parser.parseRosterBlocks(["WED 29 DEC 0800 BA123 LHR JFK 1200"], 2026),
    /Roster weekday mismatch/
  );
  assert.throws(
    () => parser.parseRosterBlocks(["FRI 01 JAN Clear at 1600 (THU 01 JAN) Local Time LHR 0800 BA124 JFK LHR 1500"], 2027),
    /Roster weekday mismatch/
  );
});

test("weekday labels resolve a December date back to the roster reference year", () => {
  const parser = loadParser();
  const events = parser.parseRosterBlocks([
    "FRI 01 JAN 0800 BA124 JFK LHR 1500",
    "WED 16 DEC 0800 BA123 LHR JFK 1200"
  ], 2026);
  const flights = events.filter(event => event.type === "flight");

  assert.deepEqual(Array.from(flights, event => event.date), ["2026-12-16", "2027-01-01"]);
});

test("FL8 dates can begin before the reference year and roll forward independently", () => {
  const parser = loadParser({
    "PT TIME NON WORKING FL8": {
      eventType: "allday",
      calendarTitle: "PT TIME NON WORKING"
    }
  });
  const text = [
    "Roster for cabin crew 01 JAN 27 onwards",
    "MON 28 DEC PT TIME NON WORKING FL8",
    "MON 04 JAN PT TIME NON WORKING FL8",
    "MON 03 MAY PT TIME NON WORKING FL8",
    "WED 16 DEC 0800 BA123 LHR JFK 1200",
    "FRI 01 JAN 0800 BA124 JFK LHR 1500"
  ].join(" ");
  const referenceYear = parser.extractRosterYear(text);
  const events = parser.parseRosterBlocks(parser.splitIntoDayBlocks(text), referenceYear);
  const fl8Dates = events
    .filter(event => event.title === "PT TIME NON WORKING")
    .map(event => event.date);
  const flightDates = events
    .filter(event => event.type === "flight")
    .map(event => event.date);

  assert.equal(referenceYear, 2027);
  assert.deepEqual(Array.from(fl8Dates), ["2026-12-28", "2027-01-04", "2027-05-03"]);
  assert.deepEqual(Array.from(flightDates), ["2026-12-16", "2027-01-01"]);
});

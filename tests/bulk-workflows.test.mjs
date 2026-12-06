import test from "node:test";
import assert from "node:assert/strict";
import { escapeCsvCell } from "../src/lib/csv.ts";
import { parseParticipantCsv } from "../src/lib/participant-csv.ts";
import { parseSessionCsv, uniqueSessionRows } from "../src/lib/session-csv.ts";
import { campDays, clearSessionStaffing, defaultSessionDays, isAssignedToCampOnDate, registrationView, sessionDatesInRange, startingRegistration, withExpiry } from "../src/lib/camp-model.ts";
import { hasMeasurementInMonth, monthlyAttendanceStats, monthlyMeasurementComparison, summarizeSessionAttendance } from "../src/lib/report-analytics.ts";

const headers = "id,first_name,last_name,email,guardian_name,guardian_email,active,paid";
const camp = { id: "c", name: "Camp", location: "Malé", startDate: "2026-11-01", endDate: "2026-11-07", ageGroup: "All", capacity: 1, price: 100 };

test("CSV export quotes cells and neutralizes spreadsheet formulas", () => {
  assert.equal(escapeCsvCell('A, "B"'), '"A, ""B"""');
  assert.equal(escapeCsvCell("=2+2"), "\"'=2+2\"");
});

test("CSV parses quoted commas, escaped quotes, line breaks and BOM", () => {
  const rows = parseParticipantCsv(`\uFEFF${headers}\r\n,"A, B","O""Neil",,"Guardian\nName",,active,unpaid\r\n`);
  assert.equal(rows[0].first_name, "A, B");
  assert.equal(rows[0].last_name, 'O"Neil');
  assert.equal(rows[0].guardian_name, "Guardian\nName");
});

test("CSV rejects malformed files, duplicate IDs and invalid statuses", () => {
  assert.throws(() => parseParticipantCsv(`${headers}\n,"broken,name,,,,active,paid`), /Unclosed/);
  const id = "11d02710-454d-4c7a-90f4-4b6c4e6ded5a";
  assert.throws(() => parseParticipantCsv(`${headers}\n${id},A,B,,,,active,paid\n${id},C,D,,,,active,paid`), /duplicate/);
  assert.throws(() => parseParticipantCsv(`${headers}\n,A,B,,,,yes,paid`), /active must/);
  assert.throws(() => parseParticipantCsv(`${headers}\n,A,B,,,,active,paid,extra`), /expected 8/);
});

test("spreadsheet-safe escaped values round trip", () => {
  const [row] = parseParticipantCsv(`${headers}\n,"'=formula","''literal",,,,active,unpaid`);
  assert.equal(row.first_name, "=formula");
  assert.equal(row.last_name, "'literal");
});

test("a single period clears optional athlete fields without changing required fields", () => {
  const [row] = parseParticipantCsv(`${headers}\n.,A,B,.,.,.,active,unpaid`);
  assert.deepEqual(row, { id: "", first_name: "A", last_name: "B", email: "", guardian_name: "", guardian_email: "", active: "active", paid: "unpaid" });
  assert.throws(() => parseParticipantCsv(`${headers}\n,A,B,,,,.,unpaid`), /active must/);
  assert.throws(() => parseParticipantCsv(`${headers}\n,A,B,,,,active,.`), /paid must/);
  assert.throws(() => parseParticipantCsv(`${headers}\n,A,B,not.an.email,,,active,unpaid`), /invalid email/);
  assert.equal(parseParticipantCsv(`${headers}\n,.,B,,,,active,unpaid`)[0].first_name, ".");
});

test("athlete CSV accepts a blank or period surname while keeping the surname header", () => {
  const [blankSurname] = parseParticipantCsv(`${headers}\n,Aminath,,,,,active,unpaid`);
  const [periodSurname] = parseParticipantCsv(`${headers}\n,Hamdhoon,.,,,,active,unpaid`);
  assert.equal(blankSurname.last_name, "");
  assert.equal(periodSurname.last_name, "");
  assert.throws(() => parseParticipantCsv("id,first_name,email,guardian_name,guardian_email,active,paid\n,Aminath,,,,active,unpaid"), /CSV headers must include/);
});

test("phone column is optional for old templates and preserves formatted numbers", () => {
  const [oldRow] = parseParticipantCsv(`${headers}\n,A,B,,,,active,unpaid`);
  assert.equal(Object.hasOwn(oldRow, "phone"), false);
  const [newRow] = parseParticipantCsv(`${headers},phone\n,A,B,,,,active,unpaid,"'+960 1234567"`);
  assert.equal(newRow.phone, "+960 1234567");
  assert.equal(parseParticipantCsv(`${headers},phone\n,A,B,,,,active,unpaid,.`)[0].phone, "");
});

test("athlete CSV normalizes boolean membership and payment values safely", () => {
  const [blank, unpaid, paid, inactive] = parseParticipantCsv(`${headers}\n,A,,,,,TRUE,\n,B,,,,,TRUE,FALSE\n,C,,,,,TRUE,TRUE\n,D,,,,,FALSE,FALSE`);
  assert.equal(blank.active, "active");
  assert.equal(blank.paid, "unpaid");
  assert.equal(unpaid.paid, "unpaid");
  assert.equal(paid.paid, "paid");
  assert.equal(inactive.active, "inactive");
  assert.equal(inactive.paid, "unpaid");
  assert.throws(() => parseParticipantCsv(`${headers}\n,D,,,,,active,unknown`), /paid must be/);
});

test("session CSV validates rows and supports reordered headers and quoted titles", () => {
  const rows = parseSessionCsv('date,title,end_time,start_time\n2026-11-02,"Drills, passing",21:00,20:00', camp);
  assert.deepEqual(rows, [{ title: "Drills, passing", date: "2026-11-02", startTime: "20:00", endTime: "21:00" }]);
  assert.throws(() => parseSessionCsv("title,date,start_time,end_time\nTraining,2026-02-30,20:00,21:00", camp), /valid YYYY-MM-DD/);
  assert.throws(() => parseSessionCsv("title,date,start_time,end_time\nTraining,2026-11-08,20:00,21:00", camp), /within the selected camp/);
  assert.throws(() => parseSessionCsv("title,date,start_time,end_time\nTraining,2026-11-02,25:00,26:00", camp), /24-hour/);
  assert.throws(() => parseSessionCsv("title,date,start_time,end_time\nTraining,2026-11-02,21:00,20:00", camp), /end time/);
  assert.throws(() => parseSessionCsv("title,date,start_time,end_time\n,2026-11-02,20:00,21:00", camp), /title is required/);
});

test("session import skips matching existing and earlier rows", () => {
  const rows = parseSessionCsv("title,date,start_time,end_time\nOne,2026-11-02,20:00,21:00\nTwo,2026-11-03,20:00,21:00\nThree,2026-11-03,20:00,22:00", camp);
  const result = uniqueSessionRows(rows, [{ date: "2026-11-02", startTime: "20:00" }]);
  assert.equal(result.skipped, 2);
  assert.deepEqual(result.rows.map((row) => row.title), ["Two"]);
});

test("unpaid athletes can be active and expired payments do not remove them", () => {
  const draft = startingRegistration(camp, 0);
  assert.equal(draft.status, "registered");
  assert.equal(draft.paymentStatus, "unpaid");
  assert.equal(startingRegistration(camp, 1).status, "waitlisted");
  const registration = { id: "r", campId: "c", participantId: "p", ...draft, paymentStatus: "paid", paidOn: "2026-11-01", expiresOn: "2026-11-07" };
  const expired = withExpiry(registration, "2026-11-08");
  assert.equal(expired.status, "registered");
  assert.equal(expired.paymentStatus, "expired");
  assert.equal(registrationView(expired, camp, "2026-11-08").label, "Expired");
});

test("camp assignment changes on the inclusive transfer date", () => {
  const registrations = [
    { id: "from", campId: "old", participantId: "p", registeredAt: "2026-11-01", membershipStatus: "inactive", isPrimary: false, status: "withdrawn", paymentStatus: "unpaid", amount: 0, paidOn: "", expiresOn: "", paymentMethod: "", paymentReference: "" },
    { id: "to", campId: "new", participantId: "p", registeredAt: "2026-12-10", membershipStatus: "active", isPrimary: true, status: "registered", paymentStatus: "unpaid", amount: 0, paidOn: "", expiresOn: "", paymentMethod: "", paymentReference: "" },
  ];
  const transfers = [{ id: "t", participantId: "p", fromCampId: "old", toCampId: "new", effectiveOn: "2026-12-10", status: "applied", reason: "", resultMessage: "", createdAt: "2026-12-01T10:00:00Z" }];

  assert.equal(isAssignedToCampOnDate("p", "new", "2026-12-09", registrations, transfers), false);
  assert.equal(isAssignedToCampOnDate("p", "new", "2026-12-10", registrations, transfers), true);
  assert.equal(isAssignedToCampOnDate("p", "old", "2026-12-09", registrations, transfers), true);
  assert.equal(isAssignedToCampOnDate("p", "old", "2026-12-10", registrations, transfers), false);
});

test("scheduled transfers apply prospectively but blocked and cancelled transfers do not", () => {
  const registration = { id: "from", campId: "old", participantId: "p", registeredAt: "2026-11-01", membershipStatus: "active", isPrimary: true, status: "registered", paymentStatus: "unpaid", amount: 0, paidOn: "", expiresOn: "", paymentMethod: "", paymentReference: "" };
  const transfer = { id: "t", participantId: "p", fromCampId: "old", toCampId: "new", effectiveOn: "2026-12-10", status: "scheduled", reason: "", resultMessage: "", createdAt: "2026-12-01T10:00:00Z" };

  assert.equal(isAssignedToCampOnDate("p", "new", "2026-12-09", [registration], [transfer]), false);
  assert.equal(isAssignedToCampOnDate("p", "new", "2026-12-10", [registration], [transfer]), true);
  assert.equal(isAssignedToCampOnDate("p", "old", "2026-12-09", [registration], [transfer]), true);
  assert.equal(isAssignedToCampOnDate("p", "old", "2026-12-10", [registration], [{ ...transfer, status: "blocked" }]), true);
  assert.equal(isAssignedToCampOnDate("p", "new", "2026-12-10", [registration], [{ ...transfer, status: "cancelled" }]), false);
});

test("monthly attendance ranking uses recorded marks and excludes cancelled sessions", () => {
  const sessions = [
    { id: "s1", campId: "c", title: "One", date: "2026-11-02", startTime: "10:00", endTime: "11:00", status: "completed", cancelReason: "" },
    { id: "s2", campId: "c", title: "Two", date: "2026-11-03", startTime: "10:00", endTime: "11:00", status: "scheduled", cancelReason: "" },
    { id: "s3", campId: "c", title: "Cancelled", date: "2026-11-04", startTime: "10:00", endTime: "11:00", status: "cancelled", cancelReason: "" },
    { id: "s4", campId: "c", title: "Other month", date: "2026-10-30", startTime: "10:00", endTime: "11:00", status: "completed", cancelReason: "" },
  ];
  const attendance = [
    { sessionId: "s1", participantId: "p1", status: "present" },
    { sessionId: "s2", participantId: "p1", status: "absent" },
    { sessionId: "s1", participantId: "p2", status: "excused" },
    { sessionId: "s3", participantId: "p2", status: "present" },
    { sessionId: "s4", participantId: "p2", status: "present" },
  ];

  assert.deepEqual(monthlyAttendanceStats("2026-11", sessions, attendance), [
    { participantId: "p1", present: 1, marked: 2, rate: 50 },
    { participantId: "p2", present: 0, marked: 1, rate: 0 },
  ]);
});

test("session attendance separates unmarked clients from absences", () => {
  const attendance = [
    { sessionId: "session-1", participantId: "present", status: "present" },
    { sessionId: "session-1", participantId: "absent", status: "absent" },
    { sessionId: "session-1", participantId: "visitor", status: "excused" },
    { sessionId: "session-2", participantId: "other-session", status: "present" },
  ];

  assert.deepEqual(summarizeSessionAttendance("session-1", attendance, ["present", "absent", "unmarked"]), {
    present: 1,
    absent: 1,
    excused: 1,
    marked: 3,
    expected: 4,
    unmarkedParticipantIds: ["unmarked"],
    rate: 33,
    statusByParticipant: new Map([
      ["present", "present"],
      ["absent", "absent"],
      ["visitor", "excused"],
    ]),
  });
  assert.equal(summarizeSessionAttendance("empty", attendance, []).rate, null);
});

test("monthly measurement comparison uses the latest reading and prior baseline", () => {
  const vital = (id, participantId, recordedOn, weightKg, notes = "") => ({
    id, participantId, recordedOn, weightKg, heightCm: null, bmi: null, bodyFatPct: null,
    waistCm: null, hipCm: null, chestCm: null, armCm: null, thighCm: null,
    restingHeartRate: null, systolic: null, diastolic: null, notes,
  });
  const vitals = [
    vital("old", "p1", "2026-10-20", 80),
    vital("first", "p1", "2026-11-02", 79),
    vital("latest", "p1", "2026-11-20", 78),
    vital("note-only", "p2", "2026-11-10", null, "Progress check"),
  ];
  const comparison = monthlyMeasurementComparison(vitals, "p1", "2026-11", (record) => record.weightKg);

  assert.equal(comparison.baselineValue, 80);
  assert.equal(comparison.currentValue, 78);
  assert.equal(comparison.change, -2);
  assert.equal(comparison.currentRecord?.id, "latest");
  assert.equal(monthlyMeasurementComparison(vitals, "p2", "2026-11", (record) => record.weightKg).change, null);
  assert.equal(hasMeasurementInMonth(vitals, "p1", "2026-11"), true);
  assert.equal(hasMeasurementInMonth(vitals, "p2", "2026-11"), false);
});

test("location weekday defaults cover the complete camp", () => {
  assert.deepEqual(defaultSessionDays(camp), ["2026-11-02", "2026-11-04", "2026-11-07"]);
  assert.deepEqual(defaultSessionDays({ ...camp, location: "Hulhumalé" }), ["2026-11-01", "2026-11-03", "2026-11-05"]);
  assert.equal(campDays({ ...camp, endDate: "2027-03-15" }).length, 135);
});

test("bulk session dates include every selected weekday inside the inclusive range", () => {
  assert.deepEqual(
    sessionDatesInRange("2026-11-02", "2026-11-15", [1, 3, 6]),
    ["2026-11-02", "2026-11-04", "2026-11-07", "2026-11-09", "2026-11-11", "2026-11-14"],
  );
  assert.deepEqual(sessionDatesInRange("2026-11-15", "2026-11-02", [1, 3, 6]), []);
  assert.deepEqual(sessionDatesInRange("2026-11-02", "2026-11-15", []), []);
});

test("clearing trainer staffing is scoped to the requested sessions and reports database errors", async () => {
  let deletion;
  const client = {
    from(table) {
      assert.equal(table, "session_trainers");
      return {
        delete: () => ({
          in: async (column, sessionIds) => {
            deletion = { column, sessionIds };
            return { error: { message: "Delete denied" } };
          },
        }),
      };
    },
  };

  assert.equal(await clearSessionStaffing(client, ["session-one"]), "Delete denied");
  assert.deepEqual(deletion, { column: "session_id", sessionIds: ["session-one"] });
  assert.equal(await clearSessionStaffing(null, ["session-one"]), "");
});

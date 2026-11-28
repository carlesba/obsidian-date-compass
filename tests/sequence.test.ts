import { activeMentionAt, isDeadEnd } from "../src/mentions/trigger.ts";
import { buildRows, mayStillMatch, singleNoteRows } from "../src/mentions/rows.ts";
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { moment } from "./moment.ts";
import { dateNotesWithoutQuarter } from "./fixtures.ts";
import type { Analysis, Interpretation, ParseOptions, Refusal } from "../src/parse/index.ts";
import type { DateParser } from "../src/mentions/rows.ts";
import type { EditorPosition } from "obsidian";
import { insertAtCursor, insertLinks, previewSequence } from "../src/sequence/preview.ts";
import type { InsertionEditor, InsertionRange, SequenceContext } from "../src/sequence/preview.ts";

const now = moment("2026-11-17 12:00", "YYYY-MM-DD HH:mm");

const options: ParseOptions = { languages: ["en"], weekStart: "monday", nextWeekday: "nextWeek", dayMonthOrder: "dayMonth" };

function context(overrides: Partial<SequenceContext> = {}): SequenceContext {
	return { now, moment, options, periods: dateNotesWithoutQuarter().periods, ...overrides };
}

const NO_PARSE: DateParser = { parse: () => [], complete: () => [] };

const NO_ANALYSIS = (): Analysis => ({ interpretations: [], refusals: [] });

function previewText(query: string, overrides: Partial<SequenceContext> = {}): string | undefined {
	const preview = previewSequence(query, context(overrides));
	return preview.kind === "empty" ? undefined : preview.text;
}

test("the preview of a single date shows the date and the link it inserts", () => {
	assert.equal(previewText("tomorrow"), "Wed 18 Nov → [[2026-11-18]]");
});

test("the preview of a range counts its dates and shows both ends", () => {
	assert.equal(previewText("mon to fri"), "5 dates · Mon 23 – Fri 27 Nov");
	assert.equal(previewText("today to fri"), "4 dates · Tue 17 – Fri 20 Nov");
});

test("the preview of a sequence counts its dates and shows the first and the last", () => {
	const preview = previewSequence("every mon for 4 weeks", context());
	assert.equal(preview.kind, "dates");
	if (preview.kind !== "dates") return;
	assert.deepEqual(
		preview.notes.map((note) => note.name),
		["2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"],
	);
	assert.equal(preview.text, "4 dates · Mon 23 Nov – Mon 14 Dec");
	assert.equal(previewText("W48 to W50"), "3 notes · Week of Mon 23 Nov – Week of Mon 7 Dec");
});

test("an empty input shows no preview", () => {
	assert.deepEqual(previewSequence("   ", context()), { kind: "empty" });
});

test("text that does not parse shows why", () => {
	assert.deepEqual(previewSequence("hello world", context()), { kind: "invalid", text: "This text is not a date, a range or a sequence." });
	assert.deepEqual(previewSequence("next week", context({ parser: NO_PARSE, analyze: NO_ANALYSIS })), { kind: "invalid", text: "This text is not a date, a range or a sequence." });
	const periods = dateNotesWithoutQuarter().periods;
	periods.week.enabled = false;
	assert.deepEqual(previewSequence("next week", context({ periods })), {
		kind: "invalid",
		text: "This phrase points to notes of a period that is turned off in Date notes.",
	});
});

test("an unfinished phrase suggests how to finish it", () => {
	assert.deepEqual(previewSequence("next we", context()), { kind: "invalid", text: "Keep typing, as in next wed." });
});

test("a sequence the parser refuses as too long shows the over-limit message", () => {
	assert.deepEqual(previewSequence("every day for 400 days", context()), {
		kind: "invalid",
		text: "This makes more than 366 dates. Shorten the range or sequence.",
	});
	const refusal: Refusal = { language: "es", node: { kind: "day", amount: 0, unit: "day" }, reason: "tooManyItems", limit: 366 };
	const analyze = (text: string): Analysis => ({ interpretations: [], refusals: text === "cada dia durante 400 dias" ? [refusal] : [] });
	assert.deepEqual(previewSequence("cada dia durante 400 dias", context({ parser: NO_PARSE, analyze })), {
		kind: "invalid",
		text: "This makes more than 366 dates. Shorten the range or sequence.",
	});
});

test("the over-limit message wins over a turned-off period", () => {
	const periods = dateNotesWithoutQuarter().periods;
	periods.day.enabled = false;
	assert.equal(previewText("every day for 400 days", { periods }), "This makes more than 366 dates. Shorten the range or sequence.");
});

test("a parseable interpretation wins over a refusal", () => {
	const interpretation: Interpretation = { language: "en", node: { kind: "day", amount: 0, unit: "day" }, result: { kind: "single", span: { unit: "day", start: "2026-11-17", end: "2026-11-17" } } };
	const parser: DateParser = { parse: () => [interpretation], complete: () => [] };
	const analyze = (): Analysis => ({ interpretations: [interpretation], refusals: [{ language: "en", node: interpretation.node, reason: "tooManyItems", limit: 366 }] });
	assert.equal(previewText("today", { parser, analyze }), "Tue 17 Nov → [[2026-11-17]]");
	assert.equal(previewText("gibberish", { parser: NO_PARSE, analyze: NO_ANALYSIS }), "This text is not a date, a range or a sequence.");
});

function fakeEditor(line: string, ch = line.length): InsertionEditor & { inserted: string[]; replaced: { text: string; range: InsertionRange }[] } {
	const inserted: string[] = [];
	const replaced: { text: string; range: InsertionRange }[] = [];
	return {
		inserted,
		replaced,
		getCursor: () => ({ line: 0, ch }),
		getLine: () => line,
		replaceSelection: (text: string) => void inserted.push(text),
		replaceRange: (text: string, start: EditorPosition, end?: EditorPosition) => void replaced.push({ text, range: { start, end: end ?? start } }),
	};
}

test("the previewed links are inserted at the cursor with the chosen separator", () => {
	const links = ["[[2026-11-23]]", "[[2026-11-24]]"];
	const bullets = fakeEditor("- ");
	insertAtCursor(bullets, links, "bulletLines");
	assert.deepEqual(bullets.inserted, ["[[2026-11-23]]\n- [[2026-11-24]]"]);
	const inline = fakeEditor("Due on ");
	insertAtCursor(inline, links, "space");
	assert.deepEqual(inline.inserted, ["[[2026-11-23]] [[2026-11-24]]"]);
});

test("links can replace the typed mention instead of the selection", () => {
	const editor = fakeEditor("Due @mon to tue");
	const range = { start: { line: 0, ch: 4 }, end: { line: 0, ch: 15 } };
	insertLinks(editor, ["[[a]]", "[[b]]"], "commaSpace", range);
	assert.deepEqual(editor.replaced, [{ text: "[[a]], [[b]]", range }]);
	insertLinks(editor, ["[[a]]"], "commaSpace");
	assert.deepEqual(editor.inserted, ["[[a]]"]);
});

test("Dates previews inherit month and year", () => {
	const cases: [string, string[]][] = [
		["jan 2", ["2027-01-02"]],
		["jan 2 3 and 10", ["2027-01-02", "2027-01-03", "2027-01-10"]],
		["Dec 28 and Jan 3", ["2026-12-28", "2027-01-03"]],
		["in 2028 Feb 10 and 14 to 18, March 18 and Jun 8", ["2028-02-10", "2028-02-14", "2028-02-15", "2028-02-16", "2028-02-17", "2028-02-18", "2028-03-18", "2028-06-08"]],
		["in 2028 Dec 28 and Jan 3", ["2028-12-28", "2028-01-03"]],
		["Nov 17 and 2", ["2026-11-17", "2026-11-02"]],
		["Jan 2 2020", ["2020-01-02"]],
		["tomorrow", ["2026-11-18"]],
	];
	for (const [query, expected] of cases) {
		const preview = previewSequence(query, context());
		assert.deepEqual(preview.kind === "dates" && preview.notes.map((note) => note.name), expected, query);
	}
	for (const query of ["Feb 30 and 3", "jan 2 and", "jan 2 and junk", "jan 2 and 32"]) assert.equal(previewSequence(query, context()).kind, "invalid", query);
	const es = previewSequence("en 2028 10 de febrero y 14 a 16", context({ options: { ...options, languages: ["es"] } }));
	assert.deepEqual(es.kind === "dates" && es.notes.map((note) => note.name), ["2028-02-10", "2028-02-14", "2028-02-15", "2028-02-16"]);
	assert.deepEqual(previewSequence("Jan 1 to Dec 31 and Jan 2 to Dec 31", context()), {
		kind: "invalid", text: "This makes more than 366 dates. Shorten the range or sequence.",
	});
});

test("inline mentions and the one-date picker use the same next named date", () => {
	const ctx = context({ now: moment("2026-11-28", "YYYY-MM-DD") });
	for (const [text, expected] of [["@feb 17", ["2027-02-17"]], ["@feb 17 2026", ["2026-02-17"]], ["@in 2028 feb 17 and mar 3", ["2028-02-17", "2028-03-03"]], ["@feb 17 and 19 to 20", ["2027-02-17", "2027-02-19", "2027-02-20"]]] as const) {
		const active = activeMentionAt(text, [{ trigger: "@" }]);
		assert.ok(active);
		const query = active.match.query;
		for (let end = 1; end <= query.length; end++) {
			const prefix = query.slice(0, end);
			assert.equal(isDeadEnd(prefix, (candidate) => mayStillMatch(candidate, ctx)), false, prefix);
		}
		const rows = buildRows(query, ctx);
		assert.deepEqual(rows[0]?.notes.map((note) => note.name), expected);
		assert.equal(singleNoteRows(rows).length, expected.length === 1 ? 1 : 0);
	}
});

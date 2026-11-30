import { test } from "node:test";
import { strict as assert } from "node:assert";
import { moment } from "./moment.ts";
import { dateNotesWithoutQuarter, propertyCommand, settingsWithPropertyCommands } from "./fixtures.ts";
import type { ParseOptions } from "../src/parse/index.ts";
import type { RowContext } from "../src/mentions/rows.ts";
import { PERIODS } from "../src/dateNotes/periods.ts";
import { PRESET_DATES, addPresetDate, presetNotes, removePresetDate, validPresetDates } from "../src/commands/presets.ts";
import { effectiveCommand, mergeCommands, presetsToWrite, propertyTypeOfWidget } from "../src/commands/settings.ts";
import type { DateCommand } from "../src/commands/settings.ts";
import { kindOfPropertyType, writeToFrontmatter } from "../src/commands/value.ts";
import { commandSummary, commandsPage } from "../src/settings/commandsPage.ts";
import type { CommandsPageContext } from "../src/settings/commandsPage.ts";
import { commandKey, readControl, writeControl } from "../src/settings/controlKeys.ts";
import type { DateCompassSettings } from "../src/settings.ts";

const now = moment("2026-11-20 12:00", "YYYY-MM-DD HH:mm");

const options: ParseOptions = { languages: ["es"], weekStart: "monday", nextWeekday: "nextWeek", dayMonthOrder: "dayMonth" };

function context(targets?: DateCommand["targets"]): RowContext {
	return { now, moment, options, periods: dateNotesWithoutQuarter().periods, targets };
}

const names = (presets: Parameters<typeof presetNotes>[0], targets?: DateCommand["targets"]) => presetNotes(presets, context(targets)).map((note) => note.name);

test("every preset date resolves to its note, whatever parser languages are on", () => {
	assert.deepEqual(names(["yesterday", "today", "tomorrow"]), ["2026-11-19", "2026-11-20", "2026-11-21"]);
	assert.deepEqual(names(["lastWeek", "thisWeek", "nextWeek"]), ["2026-W46", "2026-W47", "2026-W48"]);
	assert.deepEqual(names(["lastMonth", "thisMonth", "nextMonth"]), ["2026-10", "2026-11", "2026-12"]);
	assert.deepEqual(names(["lastYear", "thisYear", "nextYear"]), ["2025", "2026", "2027"]);
	for (const preset of PRESET_DATES) assert.equal(names([preset], ["day"]).length, 1, preset);
});

test("a preset date writes the note of its own period, moving off a period turned off in Date notes", () => {
	assert.deepEqual(names(["today", "thisWeek", "thisMonth", "thisYear"], [...PERIODS]), ["2026-11-20", "2026-W47", "2026-11", "2026"]);
	assert.deepEqual(names(["thisQuarter"], [...PERIODS]), ["2026"]);
	assert.deepEqual(names(["today", "thisWeek", "thisMonth"], ["day"]), ["2026-11-20"]);
});

test("stored presets keep the known dates in preset order and fall back to Today", () => {
	assert.deepEqual(validPresetDates(["nextWeek", "junk", "today", "today"]), ["today", "nextWeek"]);
	assert.deepEqual(validPresetDates([]), ["today"]);
	assert.deepEqual(validPresetDates("today"), ["today"]);
	assert.deepEqual(addPresetDate(["nextWeek"], "yesterday"), ["yesterday", "nextWeek"]);
	assert.deepEqual(removePresetDate(["today", "nextWeek"], "today"), ["nextWeek"]);
	const [command] = mergeCommands([{ id: "x", property: "p", propertyType: "date", source: "preset", presets: ["tomorrow"] }]);
	assert.deepEqual([command.propertyType, command.source, command.presets], ["date", "preset", ["tomorrow"]]);
	const [unknown] = mergeCommands([{ id: "y", property: "p", propertyType: "number", source: "clipboard" }]);
	assert.deepEqual([unknown.propertyType, unknown.source, unknown.presets], ["links", "ask", ["today"]]);
});

test("the property type decides how many dates a property command takes and whether they are links", () => {
	const links = { ...propertyCommand("p", "P", "dates"), presets: ["today" as const, "nextWeek" as const] };
	const shape = (command: DateCommand) => {
		const effective = effectiveCommand(command);
		return [effective.asks, effective.link, effective.mode, presetsToWrite(command)];
	};
	assert.deepEqual(shape(links), ["dates", true, "add", ["today", "nextWeek"]]);
	assert.deepEqual(shape({ ...links, propertyType: "link" }), ["date", true, "replace", ["today"]]);
	assert.deepEqual(shape({ ...links, propertyType: "date" }), ["date", false, "replace", ["today"]]);
	const cursor = { ...links, destination: "cursor" as const, propertyType: "date" as const, asks: "date" as const, link: false };
	assert.deepEqual(shape(cursor), ["date", false, "add", ["today", "nextWeek"]]);
	assert.deepEqual([kindOfPropertyType("date", "datetime"), kindOfPropertyType("date", undefined), kindOfPropertyType("link", "multitext"), kindOfPropertyType("links", "text")], ["datetime", "date", "other", "list"]);
});

test("a preset written to each property type gives a date, a link or a list of links", () => {
	const [today, nextWeek] = presetNotes(["today", "nextWeek"], context(["day"]));
	const written = (type: DateCommand["propertyType"], existing: unknown) => {
		const command = effectiveCommand({ ...propertyCommand("p", "P", "dates"), propertyType: type });
		const notes = presetsToWrite({ ...command, presets: ["today", "nextWeek"] }).length === 1 ? [today] : [today, nextWeek];
		const frontmatter: Record<string, unknown> = { dates: existing };
		writeToFrontmatter(frontmatter, "dates", { notes, link: command.link, kind: kindOfPropertyType(type, undefined), mode: command.mode, linkTo: (note) => `[[${note.name}]]` });
		return frontmatter.dates;
	};
	assert.equal(written("date", "2026-01-01"), "2026-11-20");
	assert.equal(written("link", "[[2026-01-01]]"), "[[2026-11-20]]");
	assert.deepEqual(written("links", ["[[2026-01-01]]"]), ["[[2026-01-01]]", "[[2026-11-20]]", "[[2026-11-27]]"]);
	assert.deepEqual(written("links", undefined), ["[[2026-11-20]]", "[[2026-11-27]]"]);
});

test("Obsidian's property type fills in the command's property type only when it is known", () => {
	assert.deepEqual(["date", "datetime", "multitext", "tags", "aliases", "text", "number", undefined].map(propertyTypeOfWidget), ["date", "date", "links", "links", "links", "link", undefined, undefined]);
});

test("the property type, the date source and the presets are controls that refuse bad values", () => {
	const settings = settingsWithPropertyCommands();
	const key = (field: Parameters<typeof commandKey>[1]) => commandKey("set-dates", field);
	assert.equal(writeControl(settings, key("propertyType"), "date"), true);
	assert.equal(writeControl(settings, key("propertyType"), "number"), false);
	assert.equal(writeControl(settings, key("source"), "preset"), true);
	assert.equal(writeControl(settings, key("source"), "clipboard"), false);
	assert.equal(writeControl(settings, key("presets"), "tomorrow"), true);
	assert.equal(readControl(settings, key("presets")), "tomorrow");
	assert.equal(writeControl(settings, key("presets"), ["today", "nextWeek"]), true);
	assert.equal(writeControl(settings, key("presets"), []), false);
	assert.equal(writeControl(settings, key("presets"), ["today", "someday"]), false);
	const command = settings.commands[1];
	assert.deepEqual([command.propertyType, command.source, command.presets], ["date", "preset", ["today", "nextWeek"]]);
});

function pageContext(settings: DateCompassSettings, written: [string, unknown][] = []): CommandsPageContext {
	return {
		commands: () => settings.commands,
		openPage: () => undefined,
		change: () => Promise.resolve(),
		today: () => now,
		write: (key, value) => void written.push([key, value]),
		isEnabledInDateNotes: () => true,
		chooseTarget: () => undefined,
		notify: () => undefined,
		choose: (_anchor, choices, pick) => pick(choices[0].value),
		ribbon: { listed: () => [], source: () => settings, appliesLive: () => true, change: () => undefined, choose: () => undefined, notify: () => undefined },
	};
}

interface ItemLike {
	type?: string;
	name?: string;
	heading?: string;
	control?: { key: string };
	items?: ItemLike[];
	addItem?: { action: (anchor: HTMLElement) => void };
	onDelete?: (position: number) => void;
}

function pageOf(settings: DateCompassSettings, index: number, written?: [string, unknown][]): ItemLike[] {
	const page = commandsPage(pageContext(settings, written));
	const [, hidden] = (page.items ?? []) as unknown as [unknown, ItemLike];
	return (hidden.items ?? [])[index].items ?? [];
}

const namesOf = (items: readonly ItemLike[]): string[] => items.flatMap((item) => (item.type === "group" ? namesOf(item.items ?? []) : [item.heading ?? item.name ?? ""]));

test("a preset command hides what it asks for and shows one preset select for a single-value property", () => {
	const settings = settingsWithPropertyCommands();
	Object.assign(settings.commands[1], { source: "preset", propertyType: "date" });
	assert.deepEqual(namesOf(pageOf(settings, 1)), ["Name", "Where it writes", "Property to set", "Property type", "Dates", "Preset date"]);
	Object.assign(settings.commands[1], { propertyType: "link" });
	assert.deepEqual(namesOf(pageOf(settings, 1)), ["Name", "Where it writes", "Property to set", "Property type", "Path in each link", "Dates", "Preset date"]);
});

test("a preset command for a list of links or the cursor lists its preset dates with + and X", () => {
	const settings = settingsWithPropertyCommands();
	Object.assign(settings.commands[1], { source: "preset", presets: ["today", "nextWeek"] });
	Object.assign(settings.commands[0], { source: "preset" });
	assert.deepEqual(namesOf(pageOf(settings, 1)), ["Name", "Where it writes", "Property to set", "Property type", "When the property already has a value", "Path in each link", "Dates", "Preset dates"]);
	assert.deepEqual(namesOf(pageOf(settings, 0)), ["Name", "Where it writes", "Write each date as", "Path in each link", "Dates", "Preset dates", "Text around each link", "Between several links"]);
	const written: [string, unknown][] = [];
	const list = pageOf(settings, 1, written).find((item) => item.heading === "Preset dates");
	assert.deepEqual(list?.items?.map((item) => item.name), ["Today", "Next week"]);
	list?.addItem?.action({} as HTMLElement);
	list?.onDelete?.(0);
	assert.deepEqual(written, [
		["commands/set-dates/presets", ["yesterday", "today", "nextWeek"]],
		["commands/set-dates/presets", ["nextWeek"]],
	]);
});

test("the command row names the preset dates it writes", () => {
	const command = { ...propertyCommand("p", "P", "dates"), source: "preset" as const, presets: ["today" as const, "nextWeek" as const] };
	assert.equal(commandSummary(command), "Adds to dates. Writes Today, Next week.");
	assert.equal(commandSummary({ ...command, propertyType: "date" }), "Sets dates. Writes Today.");
	assert.equal(commandSummary({ ...command, source: "ask", propertyType: "link" }), "Sets dates. Asks for One date.");
});

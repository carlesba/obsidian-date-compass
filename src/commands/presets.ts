import type { TranslationKey } from "../i18n/index.ts";
import { buildRows } from "../mentions/rows.ts";
import type { NoteRef, RowContext } from "../mentions/rows.ts";

export const PRESET_DATES = [
	"yesterday",
	"today",
	"tomorrow",
	"lastWeek",
	"thisWeek",
	"nextWeek",
	"lastMonth",
	"thisMonth",
	"nextMonth",
	"lastQuarter",
	"thisQuarter",
	"nextQuarter",
	"lastYear",
	"thisYear",
	"nextYear",
] as const;
export type PresetDate = (typeof PRESET_DATES)[number];

const ENGLISH_PHRASES: Record<PresetDate, string> = {
	yesterday: "yesterday",
	today: "today",
	tomorrow: "tomorrow",
	lastWeek: "last week",
	thisWeek: "this week",
	nextWeek: "next week",
	lastMonth: "last month",
	thisMonth: "this month",
	nextMonth: "next month",
	lastQuarter: "last quarter",
	thisQuarter: "this quarter",
	nextQuarter: "next quarter",
	lastYear: "last year",
	thisYear: "this year",
	nextYear: "next year",
};

export const PRESET_DATE_LABELS: Record<PresetDate, TranslationKey> = {
	yesterday: "presetYesterday",
	today: "presetToday",
	tomorrow: "presetTomorrow",
	lastWeek: "presetLastWeek",
	thisWeek: "presetThisWeek",
	nextWeek: "presetNextWeek",
	lastMonth: "presetLastMonth",
	thisMonth: "presetThisMonth",
	nextMonth: "presetNextMonth",
	lastQuarter: "presetLastQuarter",
	thisQuarter: "presetThisQuarter",
	nextQuarter: "presetNextQuarter",
	lastYear: "presetLastYear",
	thisYear: "presetThisYear",
	nextYear: "presetNextYear",
};

export const DEFAULT_PRESET_DATES: readonly PresetDate[] = ["today"];

export function isPresetDate(value: unknown): value is PresetDate {
	return PRESET_DATES.some((preset) => preset === value);
}

export function validPresetDates(stored: unknown): PresetDate[] {
	if (!Array.isArray(stored)) return [...DEFAULT_PRESET_DATES];
	const presets = inPresetOrder(stored.filter(isPresetDate));
	return presets.length > 0 ? presets : [...DEFAULT_PRESET_DATES];
}

function inPresetOrder(presets: readonly PresetDate[]): PresetDate[] {
	return PRESET_DATES.filter((preset) => presets.includes(preset));
}

export function presetDatesToAdd(presets: readonly PresetDate[]): PresetDate[] {
	return PRESET_DATES.filter((preset) => !presets.includes(preset));
}

export function addPresetDate(presets: readonly PresetDate[], preset: PresetDate): PresetDate[] {
	return inPresetOrder([...presets, preset]);
}

export function removePresetDate(presets: readonly PresetDate[], preset: PresetDate): PresetDate[] {
	return presets.filter((kept) => kept !== preset);
}

export function canRemovePresetDate(presets: readonly PresetDate[]): boolean {
	return presets.length > 1;
}

export function presetNotes(presets: readonly PresetDate[], context: RowContext): NoteRef[] {
	const english: RowContext = { ...context, options: { ...context.options, languages: ["en"] } };
	const notes: NoteRef[] = [];
	const seen = new Set<string>();
	for (const preset of presets) {
		const [row] = buildRows(ENGLISH_PHRASES[preset], english);
		for (const note of row?.notes ?? []) {
			if (seen.has(note.path)) continue;
			seen.add(note.path);
			notes.push(note);
		}
	}
	return notes;
}

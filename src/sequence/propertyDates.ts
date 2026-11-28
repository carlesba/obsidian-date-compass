import { addDays, civilOf, daysBetween, isValidDate, isoDate, type CivilDate } from "../parse/calendar.ts";
import { matchCategory } from "../parse/grammar.ts";
import { LANGUAGES, shared } from "../parse/languages/index.ts";
import { SEQUENCE_LIMIT } from "../parse/resolve.ts";
import { indexLexicons, tokenize } from "../parse/tokenize.ts";
import type { Language, MeaningType, ParseOptions, Span, Token } from "../parse/types.ts";

export function propertyDates(text: string, now: Date, options: ParseOptions): Span[] | "tooMany" | undefined {
	for (const id of options.languages) {
		const language = LANGUAGES[id];
		if (!language) continue;
		for (const tokens of tokenize(text, indexLexicons([shared, language]))) {
			const dates = readList(tokens, language, civilOf(now));
			if (dates) return dates;
		}
	}
}

function readList(tokens: Token[], language: Language, today: CivilDate): Span[] | "tooMany" | undefined {
	let position = 0;
	const at = (type: MeaningType) => tokens[position]?.alternatives.some(({ meaning }) => meaning.type === type);
	let fixedYear: number | undefined;
	if (at("in")) {
		position++;
		if (!/^\d{4}$/.test(tokens[position]?.text ?? "")) return;
		fixedYear = Number(tokens[position++].text);
	}
	const spans: Span[] = [];
	let previous: CivilDate | undefined;
	let range = false;
	while (position < tokens.length) {
		const match = matchCategory(tokens, position, "date", language, { shared, languages: [language] })
			.filter(({ node }) => node.kind === "calendar")
			.sort((a, b) => b.end - a.end)[0];
		let month: number, day: number;
		if (match?.node.kind === "calendar") {
			({ month, day } = match.node);
			if (match.node.year !== undefined) {
				if (fixedYear !== undefined && fixedYear !== match.node.year) return;
				fixedYear = match.node.year;
			}
			position = match.end;
		} else {
			if (!previous || !/^\d{1,2}$/.test(tokens[position].text)) return;
			month = previous.month;
			day = Number(tokens[position++].text);
		}
		const anchor = previous ?? today;
		let year: number = fixedYear ?? anchor.year;
		if (fixedYear === undefined) {
			if (month < anchor.month || (!previous && month === anchor.month && day < anchor.day)) year++;
			if (month === 2 && day === 29) while (!isValidDate(year, month, day)) year++;
		}
		if (!isValidDate(year, month, day)) return;
		const date: CivilDate = { year, month, day };
		let first = date, count = 1;
		if (range && previous) {
			spans.pop();
			const distance = daysBetween(previous, date);
			first = distance < 0 ? date : previous;
			count = Math.abs(distance) + 1;
		}
		if (spans.length + count > SEQUENCE_LIMIT) return "tooMany";
		for (let offset = 0; offset < count; offset++) {
			const iso = isoDate(offset === 0 ? first : addDays(first, offset));
			spans.push({ unit: "day", start: iso, end: iso });
		}
		previous = date;
		if (position === tokens.length) return spans;
		if (range && at("rangeJoin")) return;
		range = at("rangeJoin");
		if (range) position++;
		else {
			if (tokens[position].text === ",") position++;
			if (at("and")) position++;
		}
	}
}

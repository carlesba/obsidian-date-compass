import type { CalendarList, Category, Element, Language, MeaningType, Part, ParsedNode, Shape, Token } from "./types.ts";

export interface Match {
	language: string;
	node: ParsedNode;
	end: number;
}

export interface Grammar {
	shared: Language;
	languages: Language[];
}

function phraseShapes(language: Language): Shape[] {
	return language.shapes.filter((shape) => shape.produces !== "weekdays");
}

export function parseTokens(tokens: Token[], grammar: Grammar): Match[] {
	const matches = [grammar.shared, ...grammar.languages].flatMap((language) =>
		phraseShapes(language)
			.flatMap((shape) => matchShape(tokens, 0, shape, language, grammar))
			.filter((match) => match.end === tokens.length),
	);
	if (matches.length > 0 || !mayContainCalendarDate(tokens)) return matches;
	for (const language of grammar.languages) {
		const node = calendarList(tokens, language, grammar);
		if (node) return [{ language: language.id, end: tokens.length, node }];
	}
	return matches;
}

export function needsMoreTokens(tokens: Token[], grammar: Grammar): boolean {
	const nextDay: Token = { text: "1", alternatives: [{ language: grammar.shared.id, meaning: { type: "number", digits: 1, value: 1 } }] };
	if (mayContainCalendarDate(tokens) && grammar.languages.some((language) => calendarList([...tokens, nextDay], language, grammar))) return true;
	return [grammar.shared, ...grammar.languages].some((language) =>
		phraseShapes(language).some((shape) => walkElements(tokens, 0, shape.elements, language, grammar).exhausted),
	);
}

interface Walk {
	ends: number[];
	exhausted: boolean;
}

function walkElements(tokens: Token[], position: number, elements: Element[], language: Language, grammar: Grammar): Walk {
	let positions = [position];
	let exhausted = false;
	for (const element of elements) {
		const reached = new Set<number>();
		for (const current of positions) {
			if (current === tokens.length) {
				exhausted = true;
				continue;
			}
			const step = walkElement(tokens, current, element, language, grammar);
			exhausted = exhausted || step.exhausted;
			step.ends.forEach((end) => reached.add(end));
		}
		positions = [...reached];
		if (positions.length === 0) break;
	}
	return { ends: positions, exhausted };
}

function walkElement(tokens: Token[], position: number, element: Element, language: Language, grammar: Grammar): Walk {
	if (!("node" in element)) return { ends: matchElement(tokens, position, element, language, grammar).map((match) => match.end), exhausted: false };
	const walks = shapesFor(language, grammar).flatMap((owner) =>
		owner.shapes.filter((shape) => shape.produces === element.node).map((shape) => walkElements(tokens, position, shape.elements, language, grammar)),
	);
	return { ends: [...new Set(walks.flatMap((walk) => walk.ends))], exhausted: walks.some((walk) => walk.exhausted) };
}

function shapesFor(language: Language, grammar: Grammar): Language[] {
	return language.id === grammar.shared.id ? [language] : [language, grammar.shared];
}

export function matchCategory(tokens: Token[], position: number, category: Category, language: Language, grammar: Grammar): Match[] {
	return shapesFor(language, grammar).flatMap((owner) =>
		owner.shapes
			.filter((shape) => shape.produces === category)
			.flatMap((shape) => matchShape(tokens, position, shape, language, grammar)),
	);
}

function matchShape(tokens: Token[], position: number, shape: Shape, language: Language, grammar: Grammar): Match[] {
	return matchElements(tokens, position, shape.elements, language, grammar).flatMap(({ parts, end }) => {
		const node = shape.build(parts);
		return node ? [{ language: language.id, node, end }] : [];
	});
}

function matchElements(tokens: Token[], position: number, elements: Element[], language: Language, grammar: Grammar): Array<{ parts: Part[]; end: number }> {
	if (elements.length === 0) return [{ parts: [], end: position }];
	const [element, ...rest] = elements;
	return matchElement(tokens, position, element, language, grammar).flatMap((head) =>
		matchElements(tokens, head.end, rest, language, grammar).map((tail) => ({ parts: [head.part, ...tail.parts], end: tail.end })),
	);
}

function matchElement(tokens: Token[], position: number, element: Element, language: Language, grammar: Grammar): Array<{ part: Part; end: number }> {
	if ("node" in element) {
		return matchCategory(tokens, position, element.node, language, grammar).map((match) => ({ part: { type: "node", value: match.node }, end: match.end }));
	}
	const token = tokens[position];
	if (!token) return [];
	const readable = language.id === grammar.shared.id ? [language.id] : [language.id, grammar.shared.id];
	return token.alternatives
		.filter((alternative) => readable.includes(alternative.language))
		.map((alternative) => alternative.meaning)
		.filter((meaning) => meaning.type === element.type && (element.test?.(meaning) ?? true))
		.map((meaning) => ({ part: meaning, end: position + 1 }));
}

function mayContainCalendarDate(tokens: Token[]): boolean {
	return tokens.some((token) => /^\d{4}$/.test(token.text) || token.alternatives.some(({ meaning }) => meaning.type === "month"));
}

function calendarList(tokens: Token[], language: Language, grammar: Grammar): CalendarList | undefined {
	let position = 0;
	const at = (type: MeaningType) => tokens[position]?.alternatives.some((alt) => (alt.language === language.id || alt.language === grammar.shared.id) && alt.meaning.type === type);
	let fixedYear: number | undefined;
	if (at("in")) {
		position++;
		if (!/^\d{4}$/.test(tokens[position]?.text ?? "")) return;
		fixedYear = Number(tokens[position++].text);
	}
	const entries: CalendarList["entries"] = [];
	let range = false;
	while (position < tokens.length) {
		const match = matchCategory(tokens, position, "date", language, grammar)
			.filter(({ node }) => node.kind === "calendar")
			.sort((a, b) => b.end - a.end)[0];
		let month: number, day: number, year: number | undefined;
		if (match?.node.kind === "calendar") {
			({ month, day, year } = match.node);
			position = match.end;
		} else {
			const previous = entries.at(-1);
			if (!previous || !/^\d{1,2}$/.test(tokens[position].text)) return;
			month = previous.month;
			day = Number(tokens[position++].text);
		}
		entries.push({ month, day, year, range });
		if (position === tokens.length) return entries.length > 1 || fixedYear !== undefined ? { kind: "calendarList", entries, year: fixedYear } : undefined;
		if (range && at("rangeJoin")) return;
		range = at("rangeJoin");
		if (range) position++;
		else {
			if (tokens[position].text === ",") position++;
			if (at("and")) position++;
		}
	}
}

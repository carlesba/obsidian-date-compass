import type { SettingDefinitionList, SettingDefinitionRender, SettingGroupItem } from "obsidian";
import { t, translatedLabels } from "../i18n/index.ts";
import type { TranslationKey } from "../i18n/index.ts";
import { commandName, commandWarning, duplicateCommand, effectiveCommand, newCommand, presetsToWrite, takesManyDates } from "../commands/settings.ts";
import type { AskKind, CommandDestination, DateCommand, DateSource, PropertyType, WriteMode } from "../commands/settings.ts";
import { PRESET_DATE_LABELS, addPresetDate, canRemovePresetDate, presetDatesToAdd, removePresetDate } from "../commands/presets.ts";
import type { PresetDate } from "../commands/presets.ts";
import type { Choice } from "./calendarPage.ts";
import type { LinkStyleField } from "../insertion/linkStyle.ts";
import { commandKey, commandKeyPrefix } from "./controlKeys.ts";
import type { WriteAs } from "./controlKeys.ts";
import { moveEntry } from "./entryList.ts";
import { linkStyleItem, linkStyleItems } from "./linkStylePage.ts";
import type { LinkStyleHost } from "./linkStylePage.ts";
import type { IdentifiedPage } from "./pages.ts";
import { LIST_ROW_EDIT_CLASS, leadWithListControls } from "./listRow.ts";
import { ribbonButtonItems } from "./ribbonList.ts";
import type { RibbonListContext } from "./ribbonList.ts";

export interface CommandsPageContext extends LinkStyleHost {
	commands: () => DateCommand[];
	openPage: (pageId: string) => void;
	change: (mutate: () => unknown) => Promise<void>;
	ribbon: RibbonListContext;
	choose: <Value extends string>(anchor: HTMLElement, choices: Choice<Value>[], pick: (value: Value) => void) => void;
}

export const COMMANDS_PAGE_ID = "commands";

export const ASK_LABELS: Record<AskKind, TranslationKey> = {
	date: "askOneDate",
	dates: "askDates",
};

export const MODE_LABELS: Record<WriteMode, TranslationKey> = {
	add: "modeAdd",
	replace: "modeReplace",
};

export const DESTINATION_LABELS: Record<CommandDestination, TranslationKey> = {
	property: "destinationProperty",
	cursor: "destinationCursor",
};

export const PROPERTY_TYPE_LABELS: Record<PropertyType, TranslationKey> = {
	date: "propertyTypeDate",
	link: "propertyTypeLink",
	links: "propertyTypeLinks",
};

export const DATE_SOURCE_LABELS: Record<DateSource, TranslationKey> = {
	ask: "dateSourceAsk",
	preset: "dateSourcePreset",
};

const WRITE_AS_LABELS: Record<WriteAs, TranslationKey> = {
	link: "writeAsLink",
	text: "writeAsText",
};

const LINK_STYLE_FIELDS_BY_DESTINATION: Record<CommandDestination, Record<WriteAs, readonly LinkStyleField[]>> = {
	property: { link: ["targets", "aliasShape", "aliasFormat"], text: ["targets"] },
	cursor: { link: ["targets", "template", "separator", "aliasShape", "aliasFormat"], text: ["targets", "template", "separator", "aliasShape", "aliasFormat"] },
};

const FIELDS_A_PRESET_IGNORES: readonly LinkStyleField[] = ["targets", "aliasShape", "aliasFormat"];

function linkStyleFieldsOf(command: DateCommand): readonly LinkStyleField[] {
	const fields = LINK_STYLE_FIELDS_BY_DESTINATION[command.destination][command.link ? "link" : "text"];
	return command.source === "preset" ? fields.filter((field) => !FIELDS_A_PRESET_IGNORES.includes(field)) : fields;
}

const SUMMARIES: Record<WriteMode, TranslationKey> = {
	add: "commandSummaryAdd",
	replace: "commandSummary",
};

export function commandPageId(command: DateCommand): string {
	return `command-${command.id}`;
}

export function commandsPage(context: CommandsPageContext): IdentifiedPage {
	const commands = context.commands();
	return {
		type: "page",
		id: COMMANDS_PAGE_ID,
		name: t("commandsSection"),
		desc: t("commandsSectionDesc"),
		items: [commandsList(commands, context), { type: "group", visible: false, items: commands.map((command) => commandPage(command, context)) }, ...ribbonButtonItems(context.ribbon)],
	};
}

function commandsList(commands: DateCommand[], context: CommandsPageContext): SettingDefinitionList {
	return {
		type: "list",
		heading: t("commandsList"),
		emptyState: t("noCommandsYet"),
		items: commands.map((_, index) => commandRow(commands, index, context)),
		onReorder: (from, to) => void context.change(() => moveEntry(commands, from, to)),
		onDelete: (index) => void context.change(() => commands.splice(index, 1)),
		addItem: {
			name: t("addCommand"),
			action: () => {
				const command = newCommand(commands);
				void context.change(() => commands.push(command)).then(() => context.openPage(commandPageId(command)));
			},
		},
	};
}

export function presetNames(presets: readonly PresetDate[]): string {
	return presets.map((preset) => t(PRESET_DATE_LABELS[preset])).join(", ");
}

export function commandSummary(stored: DateCommand): string {
	const command = effectiveCommand(stored);
	const asks = command.source === "preset" ? t("commandSummaryPresets", { presets: presetNames(presetsToWrite(command)) }) : t("commandSummaryAsks", { asks: t(ASK_LABELS[command.asks]) });
	if (command.destination === "cursor") return t("commandSummaryCursor", { asks });
	return t(SUMMARIES[command.mode], { property: command.property.trim(), asks });
}

function commandRow(commands: DateCommand[], index: number, context: CommandsPageContext): SettingDefinitionRender {
	const command = commands[index];
	return {
		name: commandName(command),
		desc: commandWarning(command) ?? commandSummary(command),
		render: (setting) => {
			setting.setName(commandName(command));
			setting.setDesc(commandWarning(command) ?? commandSummary(command));
			setting.addExtraButton((button) =>
				button
					.setIcon("pencil")
					.setTooltip(t("editCommand"))
					.onClick(() => context.openPage(commandPageId(command)))
					.extraSettingsEl.addClass(LIST_ROW_EDIT_CLASS),
			);
			setting.addExtraButton((button) =>
				button
					.setIcon("copy")
					.setTooltip(t("duplicateCommand"))
					.onClick(() => {
						const copy = duplicateCommand(commands, command);
						void context.change(() => commands.splice(index + 1, 0, copy)).then(() => context.openPage(commandPageId(copy)));
					}),
			);
			return leadWithListControls(setting);
		},
	};
}

function presetSelect(command: DateCommand): SettingGroupItem {
	return { name: t("commandPreset"), desc: t("commandPresetDesc"), control: { type: "dropdown", key: commandKey(command.id, "presets"), options: translatedLabels(PRESET_DATE_LABELS) } };
}

function presetList(command: DateCommand, context: CommandsPageContext): SettingDefinitionList {
	const presets = command.presets;
	const remaining = presetDatesToAdd(presets);
	const write = (next: PresetDate[]) => context.write(commandKey(command.id, "presets"), next);
	return {
		type: "list",
		heading: t("commandPresets"),
		items: presets.map((preset) => ({ name: t(PRESET_DATE_LABELS[preset]) })),
		onDelete: (position: number) => {
			if (!canRemovePresetDate(presets)) context.notify(t("keepOnePreset"));
			else write(removePresetDate(presets, presets[position]));
		},
		addItem: {
			name: t("addPreset"),
			action: (anchor: HTMLElement) => {
				if (remaining.length === 0) context.notify(t("everyPresetListed"));
				else context.choose(anchor, remaining.map((preset) => ({ value: preset, name: t(PRESET_DATE_LABELS[preset]) })), (preset) => write(addPresetDate(presets, preset)));
			},
		},
	};
}

function commandPage(stored: DateCommand, context: CommandsPageContext): IdentifiedPage {
	const command = effectiveCommand(stored);
	const writesToProperty = command.destination === "property";
	const asks = command.source === "ask";
	const style = { keyPrefix: commandKeyPrefix(command.id), style: () => stored, host: context };
	const linkPath = linkStyleItem(style, "linkPath");
	const many = takesManyDates(command);
	return {
		type: "page",
		id: commandPageId(command),
		get name() {
			return commandName(stored);
		},
		status: () => (commandWarning(stored) ? "warning" : null),
		items: [
			{
				type: "group",
				items: [
					{ name: t("commandName"), desc: t("commandNameDesc"), control: { type: "text", key: commandKey(command.id, "name"), placeholder: t("untitledCommand") } },
					{ name: t("commandDestination"), desc: t("commandDestinationDesc"), control: { type: "dropdown", key: commandKey(command.id, "destination"), options: translatedLabels(DESTINATION_LABELS) } },
					...(writesToProperty
						? [
								{ name: t("commandProperty"), desc: t("commandPropertyDesc"), control: { type: "text" as const, key: commandKey(command.id, "property"), placeholder: "dates" } },
								{ name: t("commandPropertyType"), desc: t("commandPropertyTypeDesc"), control: { type: "dropdown" as const, key: commandKey(command.id, "propertyType"), options: translatedLabels(PROPERTY_TYPE_LABELS) } },
								...(command.propertyType === "links" ? [{ name: t("commandMode"), desc: t("commandModeDesc"), control: { type: "dropdown" as const, key: commandKey(command.id, "mode"), options: translatedLabels(MODE_LABELS) } }] : []),
							]
						: []),
					...(writesToProperty ? [] : [{ name: t("commandLink"), desc: t("commandLinkDesc"), control: { type: "dropdown" as const, key: commandKey(command.id, "link"), options: translatedLabels(WRITE_AS_LABELS) } }]),
					...(command.link && linkPath ? [linkPath] : []),
					{ name: t("commandSource"), desc: t("commandSourceDesc"), control: { type: "dropdown", key: commandKey(command.id, "source"), options: translatedLabels(DATE_SOURCE_LABELS) } },
					...(asks && !writesToProperty ? [{ name: t("commandAsks"), desc: t("commandAsksDesc"), control: { type: "dropdown" as const, key: commandKey(command.id, "asks"), options: translatedLabels(ASK_LABELS) } }] : []),
					...(!asks && !many ? [presetSelect(command)] : []),
				],
			},
			...(!asks && many ? [presetList(command, context)] : []),
			...linkStyleItems({ ...style, fields: linkStyleFieldsOf(command) }),
		],
	};
}

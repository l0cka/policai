import yaml from "js-yaml";

export interface FrontmatterFile {
	data: Record<string, unknown>;
	content: string;
}

export function parseYaml(source: string): unknown {
	return yaml.load(source, { schema: yaml.CORE_SCHEMA });
}

const OPEN_FENCE = /^---([A-Za-z0-9_-]*)[ \t]*(?:\r?\n|$)/;
const EMPTY_CLOSE_FENCE = /^---[ \t]*(?:\r?\n|$)/;
const CLOSE_FENCE = /\r?\n---[ \t]*(?:\r?\n|$)/;

export function parseFrontmatter(source: string): FrontmatterFile {
	const normalized = source.startsWith("\uFEFF") ? source.slice(1) : source;
	const openMatch = OPEN_FENCE.exec(normalized);
	if (!openMatch) {
		return { data: {}, content: normalized };
	}

	const language = openMatch[1].trim().toLowerCase();
	if (language && language !== "yaml" && language !== "yml") {
		throw new Error(`frontmatter must be YAML, not ${language}`);
	}

	const afterOpen = normalized.slice(openMatch[0].length);
	const emptyClose = EMPTY_CLOSE_FENCE.exec(afterOpen);
	if (emptyClose) {
		return { data: {}, content: afterOpen.slice(emptyClose[0].length) };
	}

	const closeMatch = CLOSE_FENCE.exec(afterOpen);
	if (!closeMatch) {
		return { data: {}, content: normalized };
	}

	const rawYaml = afterOpen.slice(0, closeMatch.index);
	const content = afterOpen.slice(closeMatch.index + closeMatch[0].length);
	const parsed = parseYaml(rawYaml);

	if (parsed === null || parsed === undefined) {
		return { data: {}, content };
	}
	if (typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new Error("frontmatter must be a YAML mapping");
	}
	return { data: parsed as Record<string, unknown>, content };
}

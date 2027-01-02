import * as path from "path";

export const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".svg"];

export function isSupportedImageExtension(ext: string): boolean {
	return IMAGE_EXTENSIONS.includes(ext.toLowerCase());
}

/** Letters that don't split into a base letter and a mark. */
const LETTERS: Record<string, string> = { "ß": "ss", "æ": "ae", "œ": "oe", "ø": "o", "ł": "l", "đ": "d", "ð": "d", "þ": "th", "ı": "i" };

export function sanitizeFilename(name: string): string {
	const ext = path.extname(name);
	const base = path.basename(name, ext);
	const sanitized = base
		// Split accented letters into letter + mark so "é" becomes "e" rather than vanishing
		.normalize("NFKD")
		.toLowerCase()
		.replace(/[ßæœøłđðþı]/g, (letter) => LETTERS[letter])
		.replace(/\s+/g, "-")
		.replace(/[^a-z0-9._-]/g, "")
		.replace(/-+/g, "-")
		// Hugo leaves files that start with a dot out of page bundles
		.replace(/^[.-]+|-$/g, "");

	return `${sanitized || "image"}${ext.toLowerCase()}`;
}

export function urlFromImagesDir(imagesDir: string, filename: string, subpath?: string): string {
	const segments = path.posix.normalize(imagesDir.trim().replace(/\\/g, "/")).split("/").filter((segment) => segment && segment !== ".");

	if (segments[0] === "assets" || segments[0] === "static") segments.shift();

	if (subpath) segments.push(subpath);

	return `/${[...segments, filename].join("/")}`;
}

export function urlFromPageBundle(filename: string): string {
	return filename;
}

interface Frontmatter {
	format: "yaml" | "toml" | "json";
	/** Index of the line holding the opening delimiter. */
	startLine: number;
	/** Index of the line holding the closing delimiter. */
	endLine: number;
}

function detectEol(content: string): string {
	return content.includes("\r\n") ? "\r\n" : "\n";
}

/** Hugo skips plain spaces, tabs and blank lines before the frontmatter, and closes it at any line that starts with the delimiter. */
function findFrontmatter(lines: string[]): Frontmatter | undefined {
	const text = (i: number): string => (i === 0 ? lines[0].replace(/^\ufeff/, "") : lines[i]).replace(/^[ \t\f\v\r]+/, "");
	const startLine = lines.findIndex((_, i) => text(i));

	if (startLine === -1) return undefined;

	const first = text(startLine).trimEnd();

	// "{{" would be a shortcode, not JSON
	if (/^\{(?!\{)/.test(first)) {
		const json = [first, ...lines.slice(startLine + 1)].join("\n");
		const end = endOfValue(json, "json");

		return end === undefined ? undefined : { format: "json", startLine, endLine: startLine + countLineBreaks(json.slice(0, end)) };
	}

	if (first !== "---" && first !== "+++") return undefined;

	const endLine = lines.findIndex((line, i) => i > startLine && line.startsWith(first));

	return endLine === -1 ? undefined : { format: first === "---" ? "yaml" : "toml", startLine, endLine };
}

function countLineBreaks(text: string): number {
	return text.split("\n").length - 1;
}

const STRINGS: Record<Frontmatter["format"], RegExp> = {
	yaml: /"(?:\\[\s\S]|[^"\\])*"|'(?:''|[^'])*'/y,
	toml: /"""(?:\\[\s\S]|[^\\])*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'[^'\n]*'/y,
	json: /"(?:\\.|[^"\\])*"/y,
};

/** Where the string, array or map at the start of the text ends, or undefined when it isn't closed. */
function endOfValue(text: string, format: Frontmatter["format"]): number | undefined {
	const strings = STRINGS[format];
	let depth = 0;
	let previous = "";

	for (let i = 0; i < text.length; i++) {
		const char = text[i];

		if (/["']/.test(char) && /^[[{,:=]?$/.test(previous)) {
			// Elsewhere a quote is part of a word, as in [it's.png]
			strings.lastIndex = i;
			const string = strings.exec(text)?.[0];

			if (string === undefined) return undefined;

			i += string.length - 1;
		} else if (/[&!]/.test(char) && /^[[{,:]?$/.test(previous)) {
			// A YAML anchor or tag, which can have a quote after it
			while (/[^\s,[\]{}]/.test(text[i + 1] ?? " ")) i++;

			continue;
		} else if (char === "#" && (format === "toml" || /[\s[\]{},"']/.test(text[i - 1]))) {
			i = text.indexOf("\n", i);

			if (i === -1) return undefined;

			continue;
		} else if (/[[{]/.test(char)) {
			depth++;
		} else if (/[\]}]/.test(char)) {
			depth--;
		}

		if (depth === 0) return i + 1;

		if (/\S/.test(char)) previous = char;
	}

	return undefined;
}

export function isInFrontmatter(content: string, line: number): boolean {
	const frontmatter = findFrontmatter(content.split(/\r?\n/));

	return frontmatter !== undefined && line <= frontmatter.endLine;
}

function markdownImage(urlPath: string, alt: string): string {
	// Anything before a colon would be read as a protocol
	const safe = /^[^/]*:/.test(urlPath) ? `./${urlPath}` : urlPath;
	const encoded = encodeURI(safe).replace(/[()?#]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);

	return `![${alt}](${encoded})`;
}

export function appendMarkdown(content: string, urlPath: string, alt = ""): string {
	const eol = detectEol(content);

	return `${content.trimEnd()}${eol}${eol}${markdownImage(urlPath, alt)}${eol}`;
}

/** The code blocks between fences, as the index of their first and last line. */
function findCodeBlocks(lines: string[], start: number): Array<[number, number]> {
	const blocks: Array<[number, number]> = [];

	for (let i = start; i < lines.length; i++) {
		const fence = lines[i].match(/^(?:\s|>|[-*+]\s|\d+[.)]\s)*(`{3,}(?=[^`]*$)|~{3,})/)?.[1];

		if (!fence) continue;

		const end = lines.findIndex((line, j) => j > i && new RegExp(`^[\\s>]*${fence[0]}{${fence.length},}\\s*$`).test(line));

		if (end === -1) continue;

		blocks.push([i, end]);
		i = end;
	}

	return blocks;
}

/** The column after the white space and list marker a line starts with. */
function contentColumn(line: string): number {
	const start = line.match(/^\s*(?:(?:[-*+]|\d+[.)])\s+)?/)?.[0] ?? "";

	return [...start].reduce((column, char) => char === "\t" ? column + 4 - column % 4 : column + 1, 0);
}

/** What keeps a paragraph before the line in the list item above it, when that list goes on below. */
function listIndent(lines: string[], start: number, at: number): string {
	const isItem = (line: string): boolean => /^\s*(?:[-*+]|\d+[.)])\s/.test(line);
	const next = lines.slice(at).find((line) => line.trim());

	if (next === undefined || (!isItem(next) && !/^\s/.test(next))) return "";

	for (let i = at - 1; i >= start; i--) {
		if (isItem(lines[i])) {
			if (isItem(next) || contentColumn(next) >= contentColumn(lines[i])) return " ".repeat(contentColumn(lines[i]));
		} else if (/^\S/.test(lines[i]) && (/^[#>`~]/.test(lines[i]) || !lines[i - 1]?.trim())) {
			// Other text right below an item is more of that item
			break;
		}
	}

	return "";
}

/** Puts each tag in a paragraph of its own, below the paragraph, list or code block at the line. */
function insertIntoBody(content: string, tags: string[], dropLine: number): string {
	const lines = content.split(/\r?\n/);
	const start = (findFrontmatter(lines)?.endLine ?? -1) + 1;
	const codeBlocks = findCodeBlocks(lines, start);
	let at = Math.max(start, Math.min(dropLine, lines.length));

	for (;;) {
		const codeEnd = codeBlocks.find(([first, last]) => first <= at && at <= last)?.[1];

		if (codeEnd === undefined && !lines[at]?.trim()) break;

		at = (codeEnd ?? at) + 1;
	}

	const added: string[] = [];

	if (at > 0 && lines[at - 1].trim()) {
		// A blank line that is already there does as the one above the image
		if (at < lines.length) at++;
		else added.push("");
	}

	const indent = listIndent(lines, start, at);

	added.push(...tags.flatMap((tag, i) => i === 0 ? [indent + tag] : ["", indent + tag]));

	// Also ends the last line of the page
	if (at === lines.length || lines[at].trim()) added.push("");

	return lines.toSpliced(at, 0, ...added).join(detectEol(content));
}

export function insertAtBodyLine(content: string, urlPath: string, dropLine: number, alt = ""): string {
	return insertIntoBody(content, [markdownImage(urlPath, alt)], dropLine);
}

export function insertImageAtLine(content: string, urlPath: string, dropLine: number, alt = "", frontmatterKey = "images"): string {
	return isInFrontmatter(content, dropLine)
		? insertImage(content, urlPath, alt, frontmatterKey)
		: insertAtBodyLine(content, urlPath, dropLine, alt);
}

/** Inserts several images for a single drop, keeping them in the order given. */
export function insertImagesAtLine(content: string, urlPaths: string[], dropLine: number, frontmatterKey = "images"): string {
	return isInFrontmatter(content, dropLine)
		? urlPaths.reduce((result, urlPath) => insertImage(result, urlPath, "", frontmatterKey), content)
		: insertIntoBody(content, urlPaths.map((urlPath) => markdownImage(urlPath, "")), dropLine);
}

/**
 * Adds the image to the frontmatter key, or appends a markdown tag to the body when the key is
 * missing or holds something an image cannot be added to without damaging it.
 */
export function insertImage(content: string, urlPath: string, alt = "", frontmatterKey = "images"): string {
	const lines = content.split(/\r?\n/);
	const frontmatter = findFrontmatter(lines);

	if (frontmatter) {
		const block = lines.slice(frontmatter.startLine + 1, frontmatter.endLine);
		const updated = addToFrontmatter(frontmatter.format, block, urlPath, frontmatterKey);

		if (updated) {
			return [...lines.slice(0, frontmatter.startLine + 1), ...updated, ...lines.slice(frontmatter.endLine)].join(detectEol(content));
		}
	}

	return appendMarkdown(content, urlPath, alt);
}

/** The key can point at a field 1 level down, such as "cover.image". */
function addToFrontmatter(format: Frontmatter["format"], block: string[], urlPath: string, key: string): string[] | undefined {
	const keys = key.split(".");

	if (format === "yaml") {
		const inside = findYamlContinuations(block);

		return inside && addToYaml(block, inside, urlPath, keys);
	}

	if (format === "toml") return addToToml(block, urlPath, keys);

	return undefined;
}

/** Marks the lines that continue a value from a line above, whose text could look like a key. Undefined when a value isn't closed. */
function findYamlContinuations(block: string[]): boolean[] | undefined {
	const inside = block.map(() => false);

	for (let i = 0; i < block.length; i++) {
		const match = block[i].match(/^(\s*(?:-\s+)*)((?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[^\s"'#[{](?:(?!\s#|:\s).)*?)\s*:(?:\s+|$))?(?:[&!]\S*(?:\s+|$))*(.*)$/);

		// Without a key or dash there's no new value
		if (!match || (!match[2] && !match[1].trim()) || isBlankOrComment(match[3])) continue;

		const [, start, key, value] = match;
		const column = key ? start.length : start.lastIndexOf("-");
		let last = i;

		if (/^["'[{]/.test(value)) {
			const text = [value, ...block.slice(i + 1)].join("\n");
			const end = endOfValue(text, "yaml");

			if (end === undefined) return undefined;

			last = i + countLineBreaks(text.slice(0, end));
		} else {
			const isBlock = /^[|>]/.test(value);

			// Any deeper line is more of the same text
			for (let j = i + 1; j < block.length && (!block[j].trim() || leadingWhitespace(block[j]).length > column); j++) {
				if (!isBlock && /^\s*#/.test(block[j])) break;

				// Blank lines at the end only count with "+"
				if (block[j].trim() || /^[|>]\d?\+/.test(value)) last = j;
			}
		}

		inside.fill(true, i + 1, last + 1);
		i = last;
	}

	return inside;
}

function addToYaml(block: string[], inside: boolean[], urlPath: string, keys: string[], start = 0, end = block.length, indent = ""): string[] | undefined {
	const prefix = `${indent}${keys[0]}:`;
	const keyLine = block.findIndex((line, i) => i >= start && i < end && !inside[i] && line.startsWith(prefix) && /^(\s|$)/.test(line.slice(prefix.length)));

	if (keyLine === -1) return undefined;

	const value = block[keyLine].slice(prefix.length);
	const valueEnd = endOfYamlValue(block, inside, keyLine, end, indent);

	if (keys.length > 1) {
		const child = block.slice(keyLine + 1, valueEnd).find((line) => !isBlankOrComment(line));
		const childIndent = child === undefined ? "" : leadingWhitespace(child);

		return isBlankOrComment(value) && childIndent.length > indent.length
			? addToYaml(block, inside, urlPath, keys.slice(1), keyLine + 1, valueEnd, childIndent)
			: undefined;
	}

	if (!isBlankOrComment(value)) {
		const updated = addToInlineValue(value, urlPath, "yaml");

		return updated === undefined ? undefined : block.with(keyLine, `${prefix}${updated}`);
	}

	// Themes that keep the image inside another field expect 1 image there, not a list
	if (indent && valueEnd === keyLine + 1) return block.with(keyLine, `${prefix} ${yamlScalar(urlPath)}${value.trim() && ` ${value.trim()}`}`);

	return addToYamlList(block, keyLine, valueEnd, indent, yamlScalar(urlPath));
}

/** The value runs until the next key at the same level. List items may legally sit at the column of their key. */
function endOfYamlValue(block: string[], inside: boolean[], keyLine: number, limit: number, indent: string): number {
	const belongs = (line: string): boolean => leadingWhitespace(line).length > indent.length || (line.startsWith(indent) && /^-(\s|$)/.test(line.slice(indent.length)));
	let end = keyLine + 1;

	while (end < limit && (inside[end] || isBlankOrComment(block[end]) || belongs(block[end]))) end++;

	// Leave trailing blank lines and comments with whatever follows them
	while (end > keyLine + 1 && !inside[end - 1] && isBlankOrComment(block[end - 1])) end--;

	return end;
}

function addToYamlList(block: string[], keyLine: number, end: number, keyIndent: string, item: string): string[] | undefined {
	const firstItem = block.slice(keyLine + 1, end).find((line) => !isBlankOrComment(line));

	if (firstItem === undefined) return block.toSpliced(keyLine + 1, 0, `${keyIndent}  - ${item}`);

	const indent = firstItem.match(/^(\s*)-(\s|$)/)?.[1];

	// A nested map, e.g. "cover:" with an "image:" beneath it
	if (indent === undefined) return undefined;

	const entry = `${indent}- ${item}`;

	for (let i = keyLine + 1; i < end; i++) {
		const isPlaceholder = block[i].startsWith(`${indent}-`) && /^\s*-\s*(""|'')?\s*$/.test(block[i]);
		const next = block.slice(i + 1, end).find((line) => !isBlankOrComment(line)) ?? "";
		const hasNestedValue = leadingWhitespace(next).length > indent.length;

		if (isPlaceholder && !hasNestedValue) return block.with(i, entry);
	}

	return block.toSpliced(end, 0, entry);
}

function addToToml(block: string[], urlPath: string, keys: string[]): string[] | undefined {
	const wanted = keys.join(".");
	const plain = (name: string): string => name.replace(/\s/g, "");
	let table = "";

	for (let i = 0; i < block.length; i++) {
		const line = block[i];

		if (isBlankOrComment(line)) continue;

		if (/^\s*\[/.test(line)) {
			// Keys below a list of tables, or a table with an unusual name, can't be the one
			const name = line.match(/^\s*\[\s*([\w-]+(?:\s*\.\s*[\w-]+)*)\s*\]\s*(?:#.*)?$/)?.[1];

			table = name === undefined ? "?." : `${plain(name)}.`;
			continue;
		}

		const match = line.match(/^(\s*((?:[\w-]+|"(?:\\.|[^"\\])*"|'[^']*')(?:\s*\.\s*(?:[\w-]+|"(?:\\.|[^"\\])*"|'[^']*'))*)\s*=)(.*)$/);

		if (!match) return undefined;

		if (table + plain(match[2]) === wanted) {
			const updated = addToInlineValue(match[3], urlPath, "toml");

			return updated === undefined ? undefined : block.with(i, `${match[1]}${updated}`);
		}

		// The lines of a longer value could look like a key or table
		const text = [match[3].trim(), ...block.slice(i + 1)].join("\n");

		if (/^["'[{]/.test(text)) {
			const end = endOfValue(text, "toml");

			if (end === undefined) return undefined;

			i += countLineBreaks(text.slice(0, end));
		}
	}

	return undefined;
}

/** Handles `[...]` arrays and empty strings on one line, which YAML and TOML write the same way. */
function addToInlineValue(value: string, urlPath: string, format: Frontmatter["format"]): string | undefined {
	const quoted = JSON.stringify(urlPath);
	const text = value.trimStart();

	if (text.startsWith("[")) {
		const end = endOfValue(text, format);

		if (end === undefined || !isBlankOrComment(text.slice(end))) return undefined;

		const existing = text.slice(1, end - 1).trim().replace(/\s*,$/, "");

		return ` [${existing ? `${existing}, ` : ""}${quoted}]${text.slice(end)}`;
	}

	const empty = text.match(/^(?:""|'')(\s*(?:#.*)?)$/);

	return empty ? ` ${quoted}${empty[1]}` : undefined;
}

function yamlScalar(value: string): string {
	return /^[\w/][\w./-]*$/.test(value) ? value : JSON.stringify(value);
}

function isBlankOrComment(text: string): boolean {
	return /^\s*(#|$)/.test(text);
}

function leadingWhitespace(line: string): string {
	return line.match(/^\s*/)?.[0] ?? "";
}

import * as path from "path";

export const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".svg"];

export function isSupportedImageExtension(ext: string): boolean {
	return IMAGE_EXTENSIONS.includes(ext.toLowerCase());
}

export function sanitizeFilename(name: string): string {
	const ext = path.extname(name);
	const base = path.basename(name, ext);
	const sanitized = base
		// Split accented letters into letter + mark so "é" becomes "e" rather than vanishing
		.normalize("NFKD")
		.toLowerCase()
		.replace(/\s+/g, "-")
		.replace(/[^a-z0-9._-]/g, "")
		.replace(/-+/g, "-")
		.replace(/^-|-$/g, "");

	return `${sanitized || "image"}${ext.toLowerCase()}`;
}

export function urlFromImagesDir(imagesDir: string, filename: string, subpath?: string): string {
	const segments = imagesDir.split(/[\\/]+/).filter((segment) => segment && segment !== ".");

	if (segments[0] === "assets" || segments[0] === "static") segments.shift();

	if (subpath) segments.push(subpath);

	return `/${[...segments, filename].join("/")}`;
}

export function urlFromPageBundle(filename: string): string {
	return filename;
}

interface Frontmatter {
	format: "yaml" | "toml" | "json";
	/** Index of the line holding the closing delimiter. */
	endLine: number;
}

function detectEol(content: string): string {
	return content.includes("\r\n") ? "\r\n" : "\n";
}

function findFrontmatter(lines: string[]): Frontmatter | undefined {
	const first = lines[0].trimEnd();
	let format: Frontmatter["format"];
	let closing: string;

	if (first === "---") {
		format = "yaml";
		closing = "---";
	} else if (first === "+++") {
		format = "toml";
		closing = "+++";
	} else if (/^\{(?!\{)/.test(first)) {
		// "{{" would be a shortcode, not JSON
		format = "json";
		closing = "}";
	} else {
		return undefined;
	}

	const endLine = lines.findIndex((line, i) => i > 0 && line.trimEnd() === closing);

	return endLine === -1 ? undefined : { format, endLine };
}

export function isInFrontmatter(content: string, line: number): boolean {
	const frontmatter = findFrontmatter(content.split(/\r?\n/));

	return frontmatter !== undefined && line <= frontmatter.endLine;
}

function markdownImage(urlPath: string, alt: string): string {
	const encoded = encodeURI(urlPath).replace(/[()?#]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);

	return `![${alt}](${encoded})`;
}

export function appendMarkdown(content: string, urlPath: string, alt = ""): string {
	const eol = detectEol(content);

	return `${content.trimEnd()}${eol}${eol}${markdownImage(urlPath, alt)}${eol}`;
}

export function insertAtBodyLine(content: string, urlPath: string, dropLine: number, alt = ""): string {
	const eol = detectEol(content);
	const lines = content.split(/\r?\n/);
	const insertAt = Math.max(0, Math.min(dropLine, lines.length));

	lines.splice(insertAt, 0, markdownImage(urlPath, alt));

	return lines.join(eol);
}

export function insertImageAtLine(content: string, urlPath: string, dropLine: number, alt = "", frontmatterKey = "images"): string {
	return isInFrontmatter(content, dropLine)
		? insertImage(content, urlPath, alt, frontmatterKey)
		: insertAtBodyLine(content, urlPath, dropLine, alt);
}

/** Inserts several images for a single drop, keeping them in the order given. */
export function insertImagesAtLine(content: string, urlPaths: string[], dropLine: number, frontmatterKey = "images"): string {
	const inFrontmatter = isInFrontmatter(content, dropLine);

	return urlPaths.reduce(
		(result, urlPath, i) => inFrontmatter
			? insertImage(result, urlPath, "", frontmatterKey)
			: insertAtBodyLine(result, urlPath, dropLine + i),
		content,
	);
}

/**
 * Adds the image to the frontmatter key, or appends a markdown tag to the body when the key is
 * missing or holds something an image cannot be added to without damaging it.
 */
export function insertImage(content: string, urlPath: string, alt = "", frontmatterKey = "images"): string {
	const lines = content.split(/\r?\n/);
	const frontmatter = findFrontmatter(lines);

	if (frontmatter) {
		const block = lines.slice(1, frontmatter.endLine);
		const updated = addToFrontmatter(frontmatter.format, block, urlPath, frontmatterKey);

		if (updated) {
			return [lines[0], ...updated, ...lines.slice(frontmatter.endLine)].join(detectEol(content));
		}
	}

	return appendMarkdown(content, urlPath, alt);
}

/** The key can point at a field 1 level down, such as "cover.image". */
function addToFrontmatter(format: Frontmatter["format"], block: string[], urlPath: string, key: string): string[] | undefined {
	const keys = key.split(".");

	if (format === "yaml") return addToYaml(block, urlPath, keys);

	if (format === "toml") return addToToml(block, urlPath, keys);

	return undefined;
}

function addToYaml(block: string[], urlPath: string, keys: string[], start = 0, end = block.length, indent = ""): string[] | undefined {
	const prefix = `${indent}${keys[0]}:`;
	const keyLine = block.findIndex((line, i) => i >= start && i < end && line.startsWith(prefix) && /^(\s|$)/.test(line.slice(prefix.length)));

	if (keyLine === -1) return undefined;

	const value = block[keyLine].slice(prefix.length);
	const valueEnd = endOfYamlValue(block, keyLine, end, indent);

	if (keys.length > 1) {
		const child = block.slice(keyLine + 1, valueEnd).find((line) => !isBlankOrComment(line));
		const childIndent = child === undefined ? "" : leadingWhitespace(child);

		return isBlankOrComment(value) && childIndent.length > indent.length
			? addToYaml(block, urlPath, keys.slice(1), keyLine + 1, valueEnd, childIndent)
			: undefined;
	}

	if (!isBlankOrComment(value)) {
		const updated = addToInlineValue(value, urlPath);

		return updated === undefined ? undefined : block.with(keyLine, `${prefix}${updated}`);
	}

	// Themes that keep the image inside another field expect 1 image there, not a list
	if (indent && valueEnd === keyLine + 1) return block.with(keyLine, `${prefix} ${yamlScalar(urlPath)}${value.trim() && ` ${value.trim()}`}`);

	return addToYamlList(block, keyLine, valueEnd, indent, yamlScalar(urlPath));
}

/** The value runs until the next key at the same level. List items may legally sit at the column of their key. */
function endOfYamlValue(block: string[], keyLine: number, limit: number, indent: string): number {
	const belongs = (line: string): boolean => leadingWhitespace(line).length > indent.length || (line.startsWith(indent) && /^-(\s|$)/.test(line.slice(indent.length)));
	let end = keyLine + 1;

	while (end < limit && (isBlankOrComment(block[end]) || belongs(block[end]))) end++;

	// Leave trailing blank lines and comments with whatever follows them
	while (end > keyLine + 1 && isBlankOrComment(block[end - 1])) end--;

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
		const hasNestedValue = i + 1 < end && leadingWhitespace(block[i + 1]).length > indent.length;

		if (isPlaceholder && !hasNestedValue) return block.with(i, entry);
	}

	return block.toSpliced(end, 0, entry);
}

function addToToml(block: string[], urlPath: string, keys: string[]): string[] | undefined {
	const wanted = keys.join(".");
	const plain = (name: string): string => name.replace(/\s/g, "");
	let table = "";

	for (const [i, line] of block.entries()) {
		if (/^\s*\[/.test(line)) {
			// Keys below a list of tables, or a table with an unusual name, can't be the one
			const name = line.match(/^\s*\[\s*([\w-]+(?:\s*\.\s*[\w-]+)*)\s*\]\s*(?:#.*)?$/)?.[1];

			table = name === undefined ? "?." : `${plain(name)}.`;
			continue;
		}

		const match = line.match(/^(\s*([\w-]+(?:\s*\.\s*[\w-]+)*)\s*=)(.*)$/);

		if (!match || table + plain(match[2]) !== wanted) continue;

		const updated = addToInlineValue(match[3], urlPath);

		return updated === undefined ? undefined : block.with(i, `${match[1]}${updated}`);
	}

	return undefined;
}

/** Handles `[...]` arrays and empty strings on one line, which YAML and TOML write the same way. */
function addToInlineValue(value: string, urlPath: string): string | undefined {
	const quoted = JSON.stringify(urlPath);
	const array = value.match(/^\s*\[(.*)\](\s*(?:#[^\]]*)?)$/);

	if (array) {
		const existing = array[1].trim().replace(/\s*,$/, "");

		return ` [${existing ? `${existing}, ` : ""}${quoted}]${array[2]}`;
	}

	const empty = value.match(/^\s*(?:""|'')(\s*(?:#.*)?)$/);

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

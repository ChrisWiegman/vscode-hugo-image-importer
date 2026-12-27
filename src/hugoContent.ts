import * as path from "path";

const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".svg"]);

export function isSupportedImageExtension(ext: string): boolean {
	return IMAGE_EXTS.has(ext.toLowerCase());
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
	return `![${alt}](${urlPath})`;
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

function addToFrontmatter(format: Frontmatter["format"], block: string[], urlPath: string, key: string): string[] | undefined {
	if (format === "yaml") return addToYaml(block, urlPath, key);

	return undefined;
}

function addToYaml(block: string[], urlPath: string, key: string): string[] | undefined {
	const text = block.join("\n");
	const keyPattern = new RegExp(`^(${escapeRegExp(key)}:)((?:\\n[ \\t]+-[^\\n]*)*)`, "m");

	if (!keyPattern.test(text)) return undefined;

	return text.replace(keyPattern, (_: string, prefix: string, list: string) => {
		const existingLines = list.split("\n").filter((line) => /^[ \t]+-\s*\S/.test(line));
		const indent = existingLines[0]?.match(/^([ \t]+)/)?.[1] ?? "  ";

		return [prefix, ...existingLines, `${indent}- ${urlPath}`].join("\n");
	}).split("\n");
}

function escapeRegExp(str: string): string {
	return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

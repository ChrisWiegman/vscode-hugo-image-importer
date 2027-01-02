import * as path from "path";
import * as vscode from "vscode";
import { insertImagesAtLine, isSupportedImageExtension, sanitizeFilename, urlFromImagesDir, urlFromPageBundle } from "./hugoContent";

/** Cloudflare Pages and others refuse larger files. */
const MAX_IMAGE_SIZE = 25 * 1024 * 1024;

/** What most file systems allow. */
const MAX_NAME_LENGTH = 255;

const withExtensions = (names: string[]): string[] => names.flatMap((name) => ["toml", "yaml", "yml", "json"].map((ext) => `${name}.${ext}`));
const HUGO_CONFIG_FILES = withExtensions(["hugo", "config/_default/hugo", "config/_default/config"]);
/** Other tools use these names too. */
const COMMON_CONFIG_FILES = withExtensions(["config"]);

export const DROP_EDIT_KIND = vscode.DocumentDropOrPasteEditKind.Empty.append("hugo", "image");

async function exists(uri: vscode.Uri): Promise<boolean> {
	try {
		await vscode.workspace.fs.stat(uri);

		return true;
	} catch {
		return false;
	}
}

async function hasAny(dir: vscode.Uri, files: string[]): Promise<boolean> {
	const found = await Promise.all(files.map((file) => exists(vscode.Uri.joinPath(dir, file))));

	return found.includes(true);
}

/** The site the page belongs to, which can be in a subfolder of the workspace. */
async function findSite(document: vscode.Uri, workspace: vscode.Uri): Promise<vscode.Uri | undefined> {
	let named: vscode.Uri | undefined;
	let common: vscode.Uri | undefined;

	for (let dir = vscode.Uri.joinPath(document, ".."); relativeWithin(workspace, dir) !== undefined; dir = vscode.Uri.joinPath(dir, "..")) {
		const isNamed = await hasAny(dir, HUGO_CONFIG_FILES);

		if (isNamed || (await hasAny(dir, COMMON_CONFIG_FILES))) {
			// A config file nearer to the page can be just a file the page is about
			if (relativeWithin(dir, document)?.startsWith("content/")) return dir;

			if (isNamed) named ??= dir;
			else common ??= dir;
		}

		if (dir.path === workspace.path || dir.path === "/") break;
	}

	return named ?? common;
}

interface DroppedImage {
	name: string;
	/** Missing when the image was dropped from somewhere without a path, such as a browser window. */
	uri?: vscode.Uri;
	file?: vscode.DataTransferFile;
}

async function getDroppedImages(dataTransfer: vscode.DataTransfer, scheme: string): Promise<DroppedImage[]> {
	const seen = new Map<string, DroppedImage>();

	// text/uri-list handles multi-file drops from the OS and VS Code explorer
	const uriListText = await dataTransfer.get("text/uri-list")?.asString();

	for (const line of uriListText?.split(/\r?\n/) ?? []) {
		const trimmed = line.trim();

		if (!trimmed || trimmed.startsWith("#")) continue;

		try {
			const uri = vscode.Uri.parse(trimmed, true);

			if (uri.scheme !== "file" && uri.scheme !== scheme) continue;

			if (isSupportedImageExtension(path.posix.extname(uri.path))) {
				seen.set(uri.toString(), { uri, name: path.posix.basename(uri.path) });
			}
		} catch {
			// skip unparseable lines
		}
	}

	// Iterate all items to catch individual DataTransferFile entries
	for (const [, item] of dataTransfer) {
		const file = item.asFile();

		if (!file || !isSupportedImageExtension(path.extname(file.name))) continue;

		seen.set(file.uri?.toString() ?? `unsaved:${seen.size}`, { uri: file.uri, name: file.name, file });
	}

	return [...seen.values()];
}

/** Leaves out folders with a name like an image. A missing file stays, so that importing it gives an error. */
async function withoutFolders(images: DroppedImage[]): Promise<DroppedImage[]> {
	const keep = await Promise.all(images.map(async ({ uri }) => {
		try {
			return !uri || !((await vscode.workspace.fs.stat(uri)).type & vscode.FileType.Directory);
		} catch {
			return true;
		}
	}));

	return images.filter((_, i) => keep[i]);
}

/** Path of `target` relative to `dir`, or undefined when it is not inside it. */
function relativeWithin(dir: vscode.Uri, target: vscode.Uri): string | undefined {
	if (dir.scheme !== target.scheme || dir.authority !== target.authority) return undefined;

	const relative = path.posix.relative(dir.path, target.path);

	return relative === ".." || relative.startsWith("../") ? undefined : relative;
}

/** The image as the page already sees it, when it needs no importing. */
function existingUrl(image: DroppedImage, document: vscode.TextDocument, imagesRoot: vscode.Uri | undefined, imagesDir: string): string | undefined {
	if (!image.uri) return undefined;

	if (imagesRoot) {
		const relative = relativeWithin(imagesRoot, image.uri);

		return relative ? urlFromImagesDir(imagesDir, relative) : undefined;
	}

	const relative = relativeWithin(vscode.Uri.joinPath(document.uri, ".."), image.uri);

	// Only a leaf bundle (index.md, or index.en.md for a translation) owns the files in its subdirectories
	const ownsSubdirectories = /^index\.(?:[\w-]+\.)?(?:md|markdown)$/.test(path.posix.basename(document.uri.path));

	return relative && (ownsSubdirectories || !relative.includes("/")) ? urlFromPageBundle(relative) : undefined;
}

async function resolveDestUri(dirUri: vscode.Uri, name: string, reserved: Set<string>): Promise<{ uri: vscode.Uri; name: string }> {
	const ext = path.extname(name);
	const base = path.basename(name, ext);

	for (let i = 0; i <= 99; i++) {
		const suffix = `${i === 0 ? "" : `-${i}`}${ext}`;
		const candidate = `${base.slice(0, MAX_NAME_LENGTH - suffix.length)}${suffix}`;
		const uri = vscode.Uri.joinPath(dirUri, candidate);

		if (!reserved.has(candidate) && !(await exists(uri))) {
			reserved.add(candidate);

			return { uri, name: candidate };
		}
	}

	throw new Error(`could not find a unique filename for ${name}`);
}

/** Adds the file to the edit and returns its size. */
async function addImport(edit: vscode.WorkspaceEdit, image: DroppedImage, destUri: vscode.Uri, copy: boolean): Promise<number> {
	if (!copy && image.uri && (await exists(image.uri))) {
		const { type, size } = await vscode.workspace.fs.stat(image.uri);

		// A moved link could point nowhere, so its contents are copied instead
		if (!(type & vscode.FileType.SymbolicLink)) {
			edit.renameFile(image.uri, destUri, { overwrite: false });

			return size;
		}
	}

	const contents = image.file
		? await image.file.data()
		: image.uri && (await vscode.workspace.fs.readFile(image.uri));

	if (contents) edit.createFile(destUri, { overwrite: false, contents });

	return contents?.length ?? 0;
}

/** Replaces only the part of the document that differs. */
function addContentChange(edit: vscode.WorkspaceEdit, document: vscode.TextDocument, updated: string): void {
	const original = document.getText();
	const maxPrefix = Math.min(original.length, updated.length);
	let start = 0;

	while (start < maxPrefix && original[start] === updated[start]) start++;

	// Never start between the two halves of a CRLF, which is not a valid position
	if (start > 0 && original[start - 1] === "\r") start--;

	let tail = 0;

	while (tail < maxPrefix - start && original[original.length - 1 - tail] === updated[updated.length - 1 - tail]) tail++;

	if (original[original.length - tail] === "\n" && original[original.length - tail - 1] === "\r") tail--;

	edit.replace(
		document.uri,
		new vscode.Range(document.positionAt(start), document.positionAt(original.length - tail)),
		updated.slice(start, updated.length - tail),
	);
}

/** The site of a page that is inside a workspace folder. */
export async function siteOf(page: vscode.Uri): Promise<vscode.Uri | undefined> {
	const folder = vscode.workspace.getWorkspaceFolder(page);

	if (!folder) return undefined;

	// A workspace can have both a site and a folder of that site
	const outermost = (vscode.workspace.workspaceFolders ?? [])
		.map(({ uri }) => uri)
		.reduce((outer, uri) => relativeWithin(uri, outer) === undefined ? outer : uri, folder.uri);

	return findSite(page, outermost);
}

function textSetting(page: vscode.Uri, name: string, fallback: string): string {
	const value: unknown = vscode.workspace.getConfiguration("hugoImageImporter", page).get(name, fallback);

	if (typeof value !== "string") throw new Error(`${name} setting must be text`);

	return value;
}

/** The imagesDir setting as a path from the root of the site. */
async function getImagesDir(page: vscode.Uri, site: vscode.Uri): Promise<string> {
	const setting = path.posix.normalize(textSetting(page, "imagesDir", "assets/images").trim().replace(/\\/g, "/"))
		.replace(/^[A-Z]:/, (drive) => drive.toLowerCase());
	const isAbsolute = /^(\/|[a-z]:)/i.test(setting);
	const fromSite = isAbsolute ? relativeWithin(site, site.with({ path: vscode.Uri.file(setting).path })) : undefined;
	const dir = fromSite ?? setting;
	const top = dir.split("/")[1];

	// "/assets/images" is fine, but "/Users/me/images" is a folder elsewhere on the computer
	const isElsewhere = fromSite === undefined && isAbsolute && (!dir.startsWith("/")
		|| (top && !(await exists(vscode.Uri.joinPath(site, top))) && (await exists(site.with({ path: `/${top}` })))));

	if (isElsewhere || !relativeWithin(site, vscode.Uri.joinPath(site, dir))) {
		throw new Error("imagesDir setting must be a directory within the site");
	}

	return dir;
}

/** Adds the images to the edit, without writing anything yet, and returns their paths for the page and how many are new. */
async function addImages(edit: vscode.WorkspaceEdit, document: vscode.TextDocument, images: DroppedImage[], siteRoot: vscode.Uri): Promise<{ urls: string[]; imported: number }> {
	const config = vscode.workspace.getConfiguration("hugoImageImporter", document.uri);
	const copy = config.get<boolean>("copyInsteadOfMove", true);

	let imagesDir = "";
	let imagesRoot: vscode.Uri | undefined;
	let destDir = vscode.Uri.joinPath(document.uri, "..");
	let subpath: string | undefined;

	if (!config.get<boolean>("usePageBundle", false)) {
		imagesDir = await getImagesDir(document.uri, siteRoot);
		imagesRoot = vscode.Uri.joinPath(siteRoot, imagesDir);

		if (config.get<boolean>("organizeByDate", true)) {
			const now = new Date();

			subpath = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`;
		}

		destDir = subpath ? vscode.Uri.joinPath(imagesRoot, subpath) : imagesRoot;
	}

	const reserved = new Set<string>();
	const tooLarge: string[] = [];
	const urls: string[] = [];
	const done = new Map<string, string>();
	let imported = 0;

	for (const image of images) {
		const source = image.uri && vscode.Uri.joinPath(image.uri, ".").toString();
		const existing = (source && done.get(source)) ?? existingUrl(image, document, imagesRoot, imagesDir);

		if (existing) {
			urls.push(existing);
			continue;
		}

		const dest = await resolveDestUri(destDir, sanitizeFilename(image.name), reserved);

		imported++;

		if (await addImport(edit, image, dest.uri, copy) > MAX_IMAGE_SIZE) tooLarge.push(dest.name);

		const url = imagesRoot ? urlFromImagesDir(imagesDir, dest.name, subpath) : urlFromPageBundle(dest.name);

		urls.push(url);

		if (source) done.set(source, url);
	}

	if (tooLarge.length > 0) {
		void vscode.window.showWarningMessage(
			`Hugo Image Importer: ${tooLarge.join(", ")} ${tooLarge.length === 1 ? "is" : "are"} larger than 25 MB, which some hosts refuse. Make ${tooLarge.length === 1 ? "it" : "them"} smaller before you publish the page.`,
		);
	}

	return { urls, imported };
}

function addReferences(edit: vscode.WorkspaceEdit, document: vscode.TextDocument, urls: string[], line: number): void {
	const key = textSetting(document.uri, "frontmatterKey", "images");

	addContentChange(edit, document, insertImagesAtLine(document.getText(), [...new Set(urls)], line, key));
}

let lastImport: Promise<unknown> = Promise.resolve();

/**
 * Imports images for a page and returns the paths the page can use. Other extensions call this through
 * the `hugoImageImporter.import` command. The page only changes when a line is given.
 */
export function importImages(page: vscode.Uri, uris: vscode.Uri[], line?: number): Promise<string[] | undefined> {
	// One at a time, as 2 imports would otherwise pick the same free name
	const result = lastImport.then(() => importNow(page, uris, line));

	lastImport = result.catch(() => undefined);

	return result;
}

async function importNow(page: vscode.Uri, uris: vscode.Uri[], line?: number): Promise<string[] | undefined> {
	const site = await siteOf(page);
	const images = await withoutFolders(uris
		.filter((uri) => isSupportedImageExtension(path.posix.extname(uri.path)))
		.map((uri) => ({ uri, name: path.posix.basename(uri.path) })));

	if (!site || images.length === 0) return undefined;

	const document = await vscode.workspace.openTextDocument(page);
	const edit = new vscode.WorkspaceEdit();
	const { urls, imported } = await addImages(edit, document, images, site);

	if (line !== undefined) addReferences(edit, document, urls, line);

	// VS Code refuses an edit without anything in it
	if ((imported > 0 || line !== undefined) && !(await vscode.workspace.applyEdit(edit))) throw new Error("VS Code did not accept the change");

	return urls;
}

export class HugoImageDropProvider implements vscode.DocumentDropEditProvider {
	async provideDocumentDropEdits(
		document: vscode.TextDocument,
		position: vscode.Position,
		dataTransfer: vscode.DataTransfer,
		token: vscode.CancellationToken,
	): Promise<vscode.DocumentDropEdit | undefined> {
		const site = await siteOf(document.uri);

		if (!site) return undefined;

		const images = await withoutFolders(await getDroppedImages(dataTransfer, document.uri.scheme));

		if (images.length === 0 || token.isCancellationRequested) return undefined;

		try {
			const edit = await this.createEdit(document, position, images, site);

			return token.isCancellationRequested ? undefined : edit;
		} catch (err) {
			void vscode.window.showErrorMessage(`Hugo Image Importer: ${errorText(err)}`);

			return undefined;
		}
	}

	/**
	 * VS Code asks every drop provider for an edit and then applies only one, so nothing may be
	 * written here. File operations go in the edit, which also makes them part of undo.
	 */
	private async createEdit(
		document: vscode.TextDocument,
		position: vscode.Position,
		images: DroppedImage[],
		siteRoot: vscode.Uri,
	): Promise<vscode.DocumentDropEdit> {
		const edit = new vscode.WorkspaceEdit();

		const { urls } = await addImages(edit, document, images, siteRoot);

		addReferences(edit, document, urls, position.line);

		const dropEdit = new vscode.DocumentDropEdit("", "Import as Hugo image", DROP_EDIT_KIND);

		dropEdit.additionalEdit = edit;

		return dropEdit;
	}
}

export function errorText(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

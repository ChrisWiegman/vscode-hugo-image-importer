import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { HugoImageDropProvider, siteOf } from "../../src/dropProvider";

const PNG = Buffer.from("not really a png");

suite("Drop provider", () => {
	const root = vscode.workspace.workspaceFolders?.[0].uri.fsPath ?? "";
	const now = new Date();
	const month = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}`;
	const config = () => vscode.workspace.getConfiguration("hugoImageImporter");
	let sourceDir: string;
	let counter = 0;

	setup(() => {
		sourceDir = fs.mkdtempSync(path.join(os.tmpdir(), "hugo-image-importer-"));
	});

	teardown(async () => {
		for (const key of ["usePageBundle", "copyInsteadOfMove", "imagesDir", "organizeByDate", "frontmatterKey"]) {
			await config().update(key, undefined, vscode.ConfigurationTarget.Workspace);
		}
		await vscode.commands.executeCommand("workbench.action.closeAllEditors");
		fs.rmSync(sourceDir, { recursive: true, force: true });
		fs.rmSync(path.join(root, "assets"), { recursive: true, force: true });
		fs.rmSync(path.join(root, "static"), { recursive: true, force: true });
		fs.rmSync(path.join(root, "content"), { recursive: true, force: true });
	});

	const set = (key: string, value: unknown) => config().update(key, value, vscode.ConfigurationTarget.Workspace);
	const runImport = (page: vscode.Uri, ...args: unknown[]) => vscode.commands.executeCommand<string[] | undefined>("hugoImageImporter.import", page, ...args);

	function writeImage(dir: string, name: string): vscode.Uri {
		const file = path.join(dir, name);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, PNG);

		return vscode.Uri.file(file);
	}

	async function openPost(content: string): Promise<vscode.TextDocument> {
		const file = path.join(root, "content", `post-${counter++}`, "index.md");
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, content);
		const doc = await vscode.workspace.openTextDocument(file);
		await vscode.window.showTextDocument(doc);

		return doc;
	}

	function uriList(...uris: vscode.Uri[]): vscode.DataTransfer {
		const dataTransfer = new vscode.DataTransfer();
		dataTransfer.set("text/uri-list", new vscode.DataTransferItem(uris.map(String).join("\r\n")));

		return dataTransfer;
	}

	async function provide(doc: vscode.TextDocument, line: number, dataTransfer: vscode.DataTransfer) {
		const token = new vscode.CancellationTokenSource().token;

		return new HugoImageDropProvider().provideDocumentDropEdits(doc, new vscode.Position(line, 0), dataTransfer, token);
	}

	async function drop(doc: vscode.TextDocument, line: number, dataTransfer: vscode.DataTransfer): Promise<void> {
		const edit = await provide(doc, line, dataTransfer);
		assert.ok(edit?.additionalEdit, "Expected a drop edit");
		assert.ok(await vscode.workspace.applyEdit(edit.additionalEdit), "Edit was not applied");
	}

	test("writes nothing until the edit is applied", async () => {
		const doc = await openPost("Body.\n");
		const edit = await provide(doc, 0, uriList(writeImage(sourceDir, "a.png")));
		assert.strictEqual(edit?.title, "Import as Hugo image");
		assert.ok(!fs.existsSync(path.join(root, "assets")));
	});

	test("copies the image and inserts the reference", async () => {
		const doc = await openPost("One.\nTwo.\n");
		const source = writeImage(sourceDir, "My Photo.png");
		await drop(doc, 1, uriList(source));
		assert.strictEqual(doc.getText(), `One.\nTwo.\n\n![](/images/${month}/my-photo.png)\n`);
		assert.deepStrictEqual(fs.readFileSync(path.join(root, "assets/images", month, "my-photo.png")), PNG);
		assert.ok(fs.existsSync(source.fsPath), "Source should be kept");
	});

	test("finds a site in a subfolder of the workspace", async () => {
		const site = path.join(root, "content", "nested");
		const file = path.join(site, "content", "a.md");
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(path.join(site, "hugo.toml"), "");
		fs.writeFileSync(file, "One.\n");
		const doc = await vscode.workspace.openTextDocument(file);
		await vscode.window.showTextDocument(doc);
		await drop(doc, 0, uriList(writeImage(sourceDir, "a.png")));
		assert.strictEqual(doc.getText(), `One.\n\n![](/images/${month}/a.png)\n`);
		assert.ok(fs.existsSync(path.join(site, "assets/images", month, "a.png")));
	});

	test("moves the image when copying is off", async () => {
		await config().update("copyInsteadOfMove", false, vscode.ConfigurationTarget.Workspace);
		const doc = await openPost("One.\n");
		const source = writeImage(sourceDir, "a.png");
		await drop(doc, 0, uriList(source));
		assert.ok(fs.existsSync(path.join(root, "assets/images", month, "a.png")));
		assert.ok(!fs.existsSync(source.fsPath), "Source should be gone");
	});

	test("gives images that share a name distinct files, in order", async () => {
		const doc = await openPost("One.\n");
		await drop(doc, 0, uriList(writeImage(sourceDir, "x/a.png"), writeImage(sourceDir, "y/a.png")));
		assert.strictEqual(doc.getText(), `One.\n\n![](/images/${month}/a.png)\n\n![](/images/${month}/a-1.png)\n`);
		assert.ok(fs.existsSync(path.join(root, "assets/images", month, "a-1.png")));
	});

	test("references an image already in imagesDir instead of duplicating it", async () => {
		const doc = await openPost("One.\n");
		await drop(doc, 0, uriList(writeImage(path.join(root, "assets/images/old"), "a.png")));
		assert.strictEqual(doc.getText(), "One.\n\n![](/images/old/a.png)\n");
		assert.ok(!fs.existsSync(path.join(root, "assets/images", month)));
	});

	test("places images beside the post in page bundle mode", async () => {
		await config().update("usePageBundle", true, vscode.ConfigurationTarget.Workspace);
		const doc = await openPost("One.\n");
		await drop(doc, 0, uriList(writeImage(sourceDir, "a.png")));
		assert.strictEqual(doc.getText(), "One.\n\n![](a.png)\n");
		assert.ok(fs.existsSync(path.join(path.dirname(doc.uri.fsPath), "a.png")));
	});

	test("imports a dropped file that has no path", async () => {
		const doc = await openPost("One.\n");
		const item = new vscode.DataTransferItem("");
		item.asFile = () => ({ name: "a.png", data: async () => new Uint8Array(PNG) });
		const dataTransfer = new vscode.DataTransfer();
		dataTransfer.set("image/png", item);
		await drop(doc, 0, dataTransfer);
		assert.deepStrictEqual(fs.readFileSync(path.join(root, "assets/images", month, "a.png")), PNG);
	});

	test("edits CRLF documents cleanly", async () => {
		const doc = await openPost("---\r\nimages:\r\n  - /a.png\r\n---\r\n\r\nBody.\r\n");
		await drop(doc, 1, uriList(writeImage(sourceDir, "b.png")));
		assert.strictEqual(
			doc.getText(),
			`---\r\nimages:\r\n  - /a.png\r\n  - /images/${month}/b.png\r\n---\r\n\r\nBody.\r\n`,
		);
	});

	test("undo reverts the document and the imported file", async () => {
		const doc = await openPost("One.\n");
		await drop(doc, 0, uriList(writeImage(sourceDir, "a.png")));
		await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
		await vscode.commands.executeCommand("undo");
		assert.strictEqual(doc.getText(), "One.\n");
		assert.ok(!fs.existsSync(path.join(root, "assets/images", month, "a.png")));
	});

	test("refuses an imagesDir outside the workspace", async () => {
		await config().update("imagesDir", "../elsewhere", vscode.ConfigurationTarget.Workspace);
		const doc = await openPost("One.\n");
		assert.strictEqual(await provide(doc, 0, uriList(writeImage(sourceDir, "a.png"))), undefined);
	});

	test("fills a field inside another field", async () => {
		await config().update("frontmatterKey", "cover.image", vscode.ConfigurationTarget.Workspace);
		const doc = await openPost("---\ncover:\n  image: \"\"\n---\n\nBody.\n");
		await drop(doc, 0, uriList(writeImage(sourceDir, "a.png")));
		assert.strictEqual(doc.getText(), `---\ncover:\n  image: "/images/${month}/a.png"\n---\n\nBody.\n`);
	});

	test("warns about an image some hosts refuse", async () => {
		const shown: string[] = [];
		const original = vscode.window.showWarningMessage;
		const doc = await openPost("One.\n");
		const large = writeImage(sourceDir, "large.png");
		fs.truncateSync(large.fsPath, 25 * 1024 * 1024 + 1);
		(vscode.window as { showWarningMessage: unknown }).showWarningMessage = async (message: string) => void shown.push(message);

		try {
			await provide(doc, 0, uriList(writeImage(sourceDir, "small.png")));
			assert.deepStrictEqual(shown, []);
			await provide(doc, 0, uriList(large));
			await config().update("copyInsteadOfMove", false, vscode.ConfigurationTarget.Workspace);
			await provide(doc, 0, uriList(large));
		} finally {
			(vscode.window as { showWarningMessage: unknown }).showWarningMessage = original;
		}

		assert.strictEqual(shown.length, 2);
		assert.match(shown[0], /large\.png is larger than 25 MB/);
	});

	test("imports for other extensions and only changes the page when asked", async () => {
		const doc = await openPost("One.\nTwo.\n");
		const run = (...args: unknown[]) => vscode.commands.executeCommand<string[] | undefined>("hugoImageImporter.import", doc.uri, ...args);
		const source = writeImage(sourceDir, "My Photo.png");

		assert.deepStrictEqual(await run([source]), [`/images/${month}/my-photo.png`]);
		assert.ok(fs.existsSync(path.join(root, "assets/images", month, "my-photo.png")));
		assert.strictEqual(doc.getText(), "One.\nTwo.\n");

		const imported = vscode.Uri.file(path.join(root, "assets/images", month, "my-photo.png"));
		assert.deepStrictEqual(await run([imported]), [`/images/${month}/my-photo.png`]);
		assert.deepStrictEqual(await run([source], 1), [`/images/${month}/my-photo-1.png`]);
		assert.strictEqual(doc.getText(), `One.\nTwo.\n\n![](/images/${month}/my-photo-1.png)\n`);
		assert.strictEqual(await run([vscode.Uri.file("/tmp/notes.txt")]), undefined);
	});

	test("keeps imports that overlap apart, also after one fails", async () => {
		await set("copyInsteadOfMove", false);
		const doc = await openPost("One.\n");
		const first = writeImage(sourceDir, "x/a.png");
		const second = writeImage(sourceDir, "y/a.png");
		fs.writeFileSync(second.fsPath, "second");
		const [failed, ...urls] = await Promise.allSettled([
			runImport(doc.uri, [vscode.Uri.file(path.join(sourceDir, "missing.png"))]),
			runImport(doc.uri, [first]),
			runImport(doc.uri, [second]),
		]);
		assert.strictEqual(failed.status, "rejected");
		assert.deepStrictEqual(urls.map((url) => url.status === "fulfilled" && url.value), [[`/images/${month}/a.png`], [`/images/${month}/a-1.png`]]);
		assert.deepStrictEqual(fs.readFileSync(path.join(root, "assets/images", month, "a.png")), PNG);
		assert.strictEqual(fs.readFileSync(path.join(root, "assets/images", month, "a-1.png"), "utf8"), "second");
	});

	test("moves an image given twice once", async () => {
		await set("copyInsteadOfMove", false);
		const doc = await openPost("One.\n");
		const a = writeImage(sourceDir, "a.png");
		const url = `/images/${month}/a.png`;
		assert.deepStrictEqual(await runImport(doc.uri, [a, a], 0), [url, url]);
		assert.strictEqual(doc.getText(), `One.\n\n![](${url})\n`);
	});

	test("ignores a folder with a name like an image", async () => {
		await set("copyInsteadOfMove", false);
		const doc = await openPost("One.\n");
		const folder = vscode.Uri.file(path.dirname(writeImage(sourceDir, "Shots.png/a.png").fsPath));
		assert.strictEqual(await provide(doc, 0, uriList(folder)), undefined);
		assert.strictEqual(await runImport(doc.uri, [folder], 0), undefined);
		assert.ok(fs.existsSync(folder.fsPath));
	});

	test("copies what a link points to when moving", async function() {
		if (process.platform === "win32") this.skip();

		await set("copyInsteadOfMove", false);
		const doc = await openPost("One.\n");
		writeImage(sourceDir, "real.png");
		const link = path.join(sourceDir, "link.png");
		fs.symlinkSync("real.png", link);
		await drop(doc, 0, uriList(vscode.Uri.file(link)));
		const imported = path.join(root, "assets/images", month, "link.png");
		assert.ok(!fs.lstatSync(imported).isSymbolicLink());
		assert.deepStrictEqual(fs.readFileSync(imported), PNG);
		assert.ok(fs.existsSync(link));
	});

	test("references an image in a subfolder of a translated bundle", async () => {
		await set("usePageBundle", true);
		const index = await openPost("One.\n");
		const file = path.join(path.dirname(index.uri.fsPath), "index.en.md");
		fs.writeFileSync(file, "One.\n");
		const doc = await vscode.workspace.openTextDocument(file);
		await drop(doc, 0, uriList(writeImage(path.dirname(file), "images/a.png")));
		assert.strictEqual(doc.getText(), "One.\n\n![](images/a.png)\n");
	});

	test("shortens a long name to fit a number", async () => {
		const doc = await openPost("One.\n");
		const long = writeImage(sourceDir, `${"a".repeat(251)}.png`);
		await runImport(doc.uri, [long]);
		assert.deepStrictEqual(await runImport(doc.uri, [long]), [`/images/${month}/${"a".repeat(249)}-1.png`]);
	});

	test("resolves imagesDir to a directory within the site", async () => {
		await set("organizeByDate", false);
		const doc = await openPost("One.\n");
		const source = writeImage(sourceDir, "a.png");

		for (const [dir, folder, url] of [
			["assets/../static/img", "static/img", "/img/a.png"],
			[" /assets/images/ ", "assets/images", "/images/a.png"],
			["//assets//images", "assets/images", "/images/a-1.png"],
			[path.join(root, "assets/inside"), "assets/inside", "/inside/a.png"],
		]) {
			await set("imagesDir", dir);
			assert.deepStrictEqual(await runImport(doc.uri, [source]), [url], dir);
			assert.ok(fs.existsSync(path.join(root, folder, "a.png")), dir);
		}

		for (const [dir, message] of [[sourceDir, /within the site/], [5, /must be text/]] as const) {
			await set("imagesDir", dir);
			await assert.rejects(Promise.resolve(runImport(doc.uri, [source])), message);
		}
	});

	test("picks the site that holds the page as content", async () => {
		const base = path.join(root, "assets/sites");

		for (const [i, [configs, page, site]] of ([
			[["hugo.toml", "content/p/hugo.toml"], "content/p/index.md", ""],
			[["config.toml", "content/config.yaml", "content/p/config.json"], "content/p/index.md", ""],
			[["hugo.toml", "content/nested/config.toml"], "content/nested/content/a.md", "content/nested"],
			[["config.json", "content/blog/config.toml"], "content/blog/content/p/index.md", "content/blog"],
			[["hugo.toml", "posts/p/config.yaml"], "posts/p/index.md", ""],
			[["hugo.toml", "themes/x/exampleSite/config.toml"], "themes/x/exampleSite/content/a.md", "themes/x/exampleSite"],
		] as Array<[string[], string, string]>).entries()) {
			const outer = path.join(base, String(i));

			for (const config of configs) {
				fs.mkdirSync(path.dirname(path.join(outer, config)), { recursive: true });
				fs.writeFileSync(path.join(outer, config), "");
			}

			assert.strictEqual((await siteOf(vscode.Uri.file(path.join(outer, page))))?.path, vscode.Uri.file(path.join(outer, site)).path, page);
		}
	});

	test("finds the site when a folder of it is in the workspace too", async () => {
		const doc = await openPost("One.\n");
		const site = vscode.Uri.file(root);
		const content = vscode.Uri.joinPath(site, "content");
		const folders = [site, content].map((uri, index) => ({ uri, index, name: String(index) }));
		const original = Object.getOwnPropertyDescriptors(vscode.workspace);
		Object.defineProperty(vscode.workspace, "workspaceFolders", { configurable: true, get: () => folders });
		Object.defineProperty(vscode.workspace, "getWorkspaceFolder", { configurable: true, value: () => folders[1] });

		try {
			assert.strictEqual((await siteOf(doc.uri))?.path, site.path);
		} finally {
			Object.defineProperty(vscode.workspace, "workspaceFolders", original.workspaceFolders);
			Object.defineProperty(vscode.workspace, "getWorkspaceFolder", original.getWorkspaceFolder);
		}
	});

	test("ignores files that are not images", async () => {
		const doc = await openPost("One.\n");
		assert.strictEqual(await provide(doc, 0, uriList(vscode.Uri.file("/tmp/notes.txt"))), undefined);
	});
});

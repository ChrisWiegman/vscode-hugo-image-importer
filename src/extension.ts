import * as vscode from "vscode";
import { DROP_EDIT_KIND, errorText, HugoImageDropProvider, importImages, siteOf } from "./dropProvider";
import { IMAGE_EXTENSIONS } from "./hugoContent";

export function activate(context: vscode.ExtensionContext): void {
	context.subscriptions.push(
		vscode.languages.registerDocumentDropEditProvider(
			{ language: "markdown" },
			new HugoImageDropProvider(),
			{ dropMimeTypes: ["files", "text/uri-list"], providedDropEditKinds: [DROP_EDIT_KIND] },
		),
		// Errors reach whoever called with a page, as they know best what to do about them
		vscode.commands.registerCommand("hugoImageImporter.import", (page?: vscode.Uri, images?: vscode.Uri[], line?: number) =>
			page && images ? importImages(page, images, line) : pickImages()),
	);
}

async function pickImages(): Promise<string[] | undefined> {
	const editor = vscode.window.activeTextEditor;

	if (editor?.document.languageId !== "markdown" || !(await siteOf(editor.document.uri))) {
		void vscode.window.showInformationMessage("Open a page of a Hugo site first.");

		return undefined;
	}

	const images = await vscode.window.showOpenDialog({
		canSelectMany: true,
		openLabel: "Import",
		filters: { Images: IMAGE_EXTENSIONS.map((extension) => extension.slice(1)) },
	});

	if (!images) return undefined;

	try {
		return await importImages(editor.document.uri, images, editor.selection.active.line);
	} catch (err) {
		void vscode.window.showErrorMessage(`Hugo Image Importer: ${errorText(err)}`);

		return undefined;
	}
}

export function deactivate(): void {
	// intentionally empty
}

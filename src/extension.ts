import * as vscode from "vscode";
import { DROP_EDIT_KIND, HugoImageDropProvider } from "./dropProvider";

export function activate(context: vscode.ExtensionContext): void {
	context.subscriptions.push(
		vscode.languages.registerDocumentDropEditProvider(
			{ language: "markdown" },
			new HugoImageDropProvider(),
			{ dropMimeTypes: ["files", "text/uri-list"], providedDropEditKinds: [DROP_EDIT_KIND] },
		),
	);
}

export function deactivate(): void {
	// intentionally empty
}

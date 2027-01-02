import * as fs from "fs";
import * as path from "path";
import { runTests } from "@vscode/test-electron";

function sanitizeLaunchEnv(): void {
	delete process.env.ELECTRON_RUN_AS_NODE;
	delete process.env.VSCODE_CLI;
}

async function main(): Promise<void> {
	sanitizeLaunchEnv();

	const extensionDevelopmentPath = path.resolve(__dirname, "../../");
	const extensionTestsPath = path.resolve(__dirname, "./suite/index");

	// VS Code's built-in AI chat extension emits a url.parse() deprecation warning
	// in the extension host; it is not needed for these tests, so turn it off.
	// Undo deletes imported files, which shouldn't fill the trash of whoever runs the tests.
	const userDataDir = path.resolve(extensionDevelopmentPath, ".vscode-test/user-data");
	const settingsDir = path.join(userDataDir, "User");

	fs.mkdirSync(settingsDir, { recursive: true });
	fs.writeFileSync(
		path.join(settingsDir, "settings.json"),
		JSON.stringify({ "chat.disableAIFeatures": true, "files.enableTrash": false }, null, "\t"),
	);

	// The drop provider only acts inside a workspace that looks like a Hugo site
	const workspaceDir = path.resolve(extensionDevelopmentPath, ".vscode-test/workspace");

	fs.rmSync(workspaceDir, { recursive: true, force: true });
	fs.mkdirSync(workspaceDir, { recursive: true });
	fs.writeFileSync(path.join(workspaceDir, "hugo.toml"), "");

	await runTests({
		extensionDevelopmentPath,
		extensionTestsPath,
		launchArgs: [workspaceDir, `--user-data-dir=${userDataDir}`],
	});
}

main().catch((err: unknown) => {
	console.error("Failed to run tests:", err);
	process.exit(1);
});

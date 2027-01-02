import * as assert from "assert";
import { appendMarkdown, insertAtBodyLine, insertImage, insertImageAtLine, insertImagesAtLine, isSupportedImageExtension, sanitizeFilename, urlFromImagesDir, urlFromPageBundle } from "../src/hugoContent";

describe("isSupportedImageExtension", () => {
	it("accepts known image extensions", () => {
		for (const ext of [".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".svg"]) {
			assert.strictEqual(isSupportedImageExtension(ext), true, ext);
		}
	});

	it("accepts uppercase variants", () => {
		assert.strictEqual(isSupportedImageExtension(".JPG"), true);
		assert.strictEqual(isSupportedImageExtension(".PNG"), true);
		assert.strictEqual(isSupportedImageExtension(".AVIF"), true);
	});

	it("rejects non-image extensions", () => {
		assert.strictEqual(isSupportedImageExtension(".md"), false);
		assert.strictEqual(isSupportedImageExtension(".txt"), false);
		assert.strictEqual(isSupportedImageExtension(""), false);
	});
});

describe("sanitizeFilename", () => {
	it("lowercases the filename", () => {
		assert.strictEqual(sanitizeFilename("Photo.PNG"), "photo.png");
	});

	it("replaces spaces with hyphens", () => {
		assert.strictEqual(sanitizeFilename("my photo.jpg"), "my-photo.jpg");
	});

	it("collapses multiple spaces into one hyphen", () => {
		assert.strictEqual(sanitizeFilename("my  photo.jpg"), "my-photo.jpg");
	});

	it("removes parentheses and other special chars", () => {
		assert.strictEqual(sanitizeFilename("my photo (1).jpg"), "my-photo-1.jpg");
	});

	it("handles macOS screenshot filenames", () => {
		assert.strictEqual(
			sanitizeFilename("Screenshot 2026-05-10 at 14.32.55.png"),
			"screenshot-2026-05-10-at-14.32.55.png",
		);
	});

	it("preserves hyphens and underscores", () => {
		assert.strictEqual(sanitizeFilename("my_photo-hero.jpg"), "my_photo-hero.jpg");
	});

	it("collapses multiple hyphens", () => {
		assert.strictEqual(sanitizeFilename("my--photo.jpg"), "my-photo.jpg");
	});

	it("trims leading and trailing hyphens from the base", () => {
		assert.strictEqual(sanitizeFilename("(photo).jpg"), "photo.jpg");
	});

	it("falls back to 'image' when base is entirely stripped", () => {
		assert.strictEqual(sanitizeFilename("!!!.jpg"), "image.jpg");
	});

	it("lowercases the extension", () => {
		assert.strictEqual(sanitizeFilename("photo.JPEG"), "photo.jpeg");
	});

	it("reduces accented letters to their base letter", () => {
		assert.strictEqual(sanitizeFilename("Caf\u00e9 Zoe\u0308.png"), "cafe-zoe.png");
	});

	it("spells out letters without a base letter", () => {
		assert.strictEqual(sanitizeFilename("Ærø Straße Łódź.png"), "aero-strasse-lodz.png");
	});

	it("never gives a hidden file", () => {
		assert.strictEqual(sanitizeFilename(".hidden.png"), "hidden.png");
		assert.strictEqual(sanitizeFilename("..png"), "image.png");
		assert.strictEqual(sanitizeFilename(".-.png"), "image.png");
	});
});

describe("urlFromImagesDir", () => {
	it("strips leading assets/ prefix", () => {
		assert.strictEqual(
			urlFromImagesDir("assets/images", "photo.png", "2025/08"),
			"/images/2025/08/photo.png",
		);
	});

	it("strips leading static/ prefix", () => {
		assert.strictEqual(
			urlFromImagesDir("static/img", "photo.png", "2025/08"),
			"/img/2025/08/photo.png",
		);
	});

	it("leaves non-assets non-static paths as-is", () => {
		assert.strictEqual(
			urlFromImagesDir("uploads/images", "photo.png", "2025/08"),
			"/uploads/images/2025/08/photo.png",
		);
	});

	it("omits subpath when not provided (organizeByDate=false)", () => {
		assert.strictEqual(
			urlFromImagesDir("assets/images", "photo.png"),
			"/images/photo.png",
		);
	});

	it("omits subpath for static/ dir (organizeByDate=false)", () => {
		assert.strictEqual(
			urlFromImagesDir("static/img", "photo.png"),
			"/img/photo.png",
		);
	});

	it("tolerates stray slashes, ./ and backslashes", () => {
		for (const dir of ["assets/images/", "/assets/images", "./assets/images", "assets\\images", "static/../assets/images", " assets/images"]) {
			assert.strictEqual(urlFromImagesDir(dir, "photo.png"), "/images/photo.png", dir);
		}
	});

	it("handles assets or static being the images directory itself", () => {
		assert.strictEqual(urlFromImagesDir("static", "photo.png"), "/photo.png");
	});

	it("includes subpath with zero-padded month", () => {
		const url = urlFromImagesDir("assets/images", "photo.jpg", "2025/01");
		assert.ok(url.includes("/2025/01/"), `Expected /2025/01/ in ${url}`);
	});
});

describe("urlFromPageBundle", () => {
	it("returns just the filename (relative reference)", () => {
		assert.strictEqual(urlFromPageBundle("photo.png"), "photo.png");
	});

	it("preserves the original filename including extension", () => {
		assert.strictEqual(urlFromPageBundle("my-hero-image.webp"), "my-hero-image.webp");
	});
});

describe("appendMarkdown", () => {
	it("appends image tag after trimmed content with double newline", () => {
		const result = appendMarkdown("Hello world", "/images/2025/08/photo.png");
		assert.strictEqual(result, "Hello world\n\n![](/images/2025/08/photo.png)\n");
	});

	it("trims trailing whitespace before appending", () => {
		const result = appendMarkdown("Hello world   \n\n", "/images/photo.png");
		assert.strictEqual(result, "Hello world\n\n![](/images/photo.png)\n");
	});

	it("handles empty content", () => {
		const result = appendMarkdown("", "/images/photo.png");
		assert.strictEqual(result, "\n\n![](/images/photo.png)\n");
	});

	it("includes alt text when provided", () => {
		const result = appendMarkdown("Hello world", "/images/photo.png", "A sunset");
		assert.strictEqual(result, "Hello world\n\n![A sunset](/images/photo.png)\n");
	});
});

describe("insertAtBodyLine", () => {
	// Line layout:
	// 0: First paragraph.
	// 1: (empty)
	// 2: Second paragraph.
	const doc = "First paragraph.\n\nSecond paragraph.";

	it("gives the image a paragraph of its own, below the one it's dropped on", () => {
		for (const line of [0, 1]) {
			assert.strictEqual(insertAtBodyLine(doc, "/a.png", line), "First paragraph.\n\n![](/a.png)\n\nSecond paragraph.");
		}

		assert.strictEqual(insertAtBodyLine(doc, "/a.png", 2), `${doc}\n\n![](/a.png)\n`);
		assert.strictEqual(insertAtBodyLine("One.\nTwo.\n", "/a.png", 0), "One.\nTwo.\n\n![](/a.png)\n");
	});

	it("uses the blank lines that are already there", () => {
		for (const line of [0, 1, 2]) {
			assert.strictEqual(insertAtBodyLine("One.\n\n\nTwo.", "/a.png", line), "One.\n\n![](/a.png)\n\nTwo.");
		}

		assert.strictEqual(insertAtBodyLine("One.\n\n", "/a.png", 2), "One.\n\n![](/a.png)\n");
		assert.strictEqual(insertAtBodyLine("---\ntitle: x\n---\n", "/a.png", 3), "---\ntitle: x\n---\n\n![](/a.png)\n");
	});

	it("stays out of code blocks", () => {
		const code = "Text:\n```js\na\n\n~~~\nb\n```";

		for (const line of [0, 1, 2, 3, 4, 6]) {
			assert.strictEqual(insertAtBodyLine(`${code}\n\nTwo.`, "/a.png", line), `${code}\n\n![](/a.png)\n\nTwo.`);
		}

		assert.strictEqual(insertAtBodyLine("```\na\n\nb", "/a.png", 1), "```\na\n\n![](/a.png)\n\nb");
	});

	it("keeps a list together", () => {
		assert.strictEqual(insertAtBodyLine("- a\n- b\n\nTwo.", "/a.png", 0), "- a\n- b\n\n![](/a.png)\n\nTwo.");
		assert.strictEqual(insertAtBodyLine("1. a\n\n2. b", "/a.png", 0), "1. a\n\n   ![](/a.png)\n\n2. b");
		assert.strictEqual(insertAtBodyLine("- a\n  - b\n\n    c\n", "/a.png", 1), "- a\n  - b\n\n    ![](/a.png)\n\n    c\n");
		assert.strictEqual(insertAtBodyLine("-\ta\n\n\tb\n", "/a.png", 0), "-\ta\n\n    ![](/a.png)\n\n\tb\n");
		assert.strictEqual(insertAtBodyLine("1. a\nb\n\n2. c", "/a.png", 0), "1. a\nb\n\n   ![](/a.png)\n\n2. c");
		assert.strictEqual(insertAtBodyLine("  - a\n## B\n\n    code", "/a.png", 1), "  - a\n## B\n\n![](/a.png)\n\n    code");
		assert.strictEqual(insertAtBodyLine("One.\n\n    code\n", "/a.png", 0), "One.\n\n![](/a.png)\n\n    code\n");
	});

	it("includes alt text in the inserted tag", () => {
		const result = insertAtBodyLine(doc, "/images/photo.png", 1, "A nice view");
		assert.ok(result.includes("![A nice view](/images/photo.png)"), `Got: ${JSON.stringify(result)}`);
	});

	it("clamps drop line to document length", () => {
		const result = insertAtBodyLine("Single line.", "/images/photo.png", 999);
		assert.ok(result.includes("![](/images/photo.png)"), `Got: ${JSON.stringify(result)}`);
	});
});

describe("insertImage — no frontmatter", () => {
	it("appends to plain body content", () => {
		const result = insertImage("Some body text.", "/images/2025/08/photo.png");
		assert.strictEqual(result, "Some body text.\n\n![](/images/2025/08/photo.png)\n");
	});

	it("appends when content does not start with ---", () => {
		const result = insertImage("No frontmatter here.", "/images/photo.png");
		assert.ok(result.includes("![](/images/photo.png)"));
		assert.ok(!result.includes("images:"));
	});

	it("appends when frontmatter exists but has no images: key", () => {
		const doc = "---\ntitle: My Post\ndate: 2025-01-01\n---\n\nBody content.";
		const result = insertImage(doc, "/images/photo.png");
		assert.ok(result.endsWith("\n\n![](/images/photo.png)\n"), `Got: ${JSON.stringify(result)}`);
		assert.ok(!result.includes("images:"));
	});

	it("includes alt text in fallback append", () => {
		const result = insertImage("Body.", "/images/photo.png", "Alt here");
		assert.ok(result.includes("![Alt here](/images/photo.png)"));
	});
});

describe("insertImage — with images: frontmatter", () => {
	it("appends to an existing images: array (2-space indent)", () => {
		const doc =
			"---\ntitle: My Post\nimages:\n  - /images/2025/01/first.png\n---\n\nBody.";
		const result = insertImage(doc, "/images/2025/08/second.png");
		assert.ok(
			result.includes("  - /images/2025/01/first.png\n  - /images/2025/08/second.png"),
			`Got: ${JSON.stringify(result)}`,
		);
	});

	it("appends to an existing images: array (3-space indent)", () => {
		const doc =
			"---\ntitle: My Post\nimages:\n   - /images/2025/01/first.png\n---\n\nBody.";
		const result = insertImage(doc, "/images/2025/08/second.png");
		assert.ok(
			result.includes("   - /images/2025/01/first.png\n   - /images/2025/08/second.png"),
			`Got: ${JSON.stringify(result)}`,
		);
	});

	it("adds first entry with 2-space indent when images: is empty", () => {
		const doc = "---\ntitle: My Post\nimages:\n---\n\nBody.";
		const result = insertImage(doc, "/images/2025/08/photo.png");
		assert.ok(result.includes("images:\n  - /images/2025/08/photo.png"), `Got: ${JSON.stringify(result)}`);
	});

	it("fills a blank placeholder entry (  -) without creating a duplicate", () => {
		const doc = "---\ntitle: My Post\nimages:\n  -\n---\n\nBody.";
		const result = insertImage(doc, "/images/2025/08/photo.png");
		assert.ok(result.includes("images:\n  - /images/2025/08/photo.png"), `Got: ${JSON.stringify(result)}`);
		const entries = (result.match(/^\s+-\s/gm) ?? []);
		assert.strictEqual(entries.length, 1, "should have exactly one images entry");
	});

	it("fills a blank placeholder entry with trailing space (  - ) without creating a duplicate", () => {
		const doc = "---\ntitle: My Post\nimages:\n  - \n---\n\nBody.";
		const result = insertImage(doc, "/images/2025/08/photo.png");
		assert.ok(result.includes("images:\n  - /images/2025/08/photo.png"), `Got: ${JSON.stringify(result)}`);
		const entries = (result.match(/^\s+-\s/gm) ?? []);
		assert.strictEqual(entries.length, 1, "should have exactly one images entry");
	});

	it("appends after existing entry even when a blank placeholder also exists", () => {
		const doc = "---\ntitle: My Post\nimages:\n  - /images/first.png\n  -\n---\n\nBody.";
		const result = insertImage(doc, "/images/second.png");
		assert.ok(result.includes("  - /images/first.png"), `missing first entry in: ${JSON.stringify(result)}`);
		assert.ok(result.includes("  - /images/second.png"), `missing second entry in: ${JSON.stringify(result)}`);
		const entries = (result.match(/^\s+-\s\S/gm) ?? []);
		assert.strictEqual(entries.length, 2, "should have exactly two non-empty images entries");
	});

	it("does not duplicate images: key in document", () => {
		const doc = "---\ntitle: My Post\nimages:\n  - /images/first.png\n---\n\nBody.";
		const result = insertImage(doc, "/images/second.png");
		const count = (result.match(/^images:/gm) ?? []).length;
		assert.strictEqual(count, 1, "images: key appears more than once");
	});

	it("preserves body content after frontmatter", () => {
		const doc = "---\ntitle: Post\nimages:\n  - /images/a.png\n---\n\nBody text here.";
		const result = insertImage(doc, "/images/b.png");
		assert.ok(result.includes("Body text here."), "Body was lost");
	});

	it("does not append a markdown tag when images: exists", () => {
		const doc = "---\ntitle: Post\nimages:\n  - /images/a.png\n---\n\nBody.";
		const result = insertImage(doc, "/images/b.png");
		assert.ok(!result.includes("![]"), "Should not append markdown tag when using frontmatter");
	});
});

describe("insertImage — configurable frontmatter key", () => {
	it("uses a custom key when specified", () => {
		const doc = "---\ntitle: Post\ncover:\n  - /images/a.png\n---\n\nBody.";
		const result = insertImage(doc, "/images/b.png", "", "cover");
		assert.ok(result.includes("  - /images/b.png"), `Got: ${JSON.stringify(result)}`);
		assert.ok(!result.includes("![]"), "Should not append markdown tag");
	});

	it("falls back to append when custom key is absent", () => {
		const doc = "---\ntitle: Post\nimages:\n  - /images/a.png\n---\n\nBody.";
		const result = insertImage(doc, "/images/b.png", "", "cover");
		assert.ok(result.includes("![](/images/b.png)"), `Got: ${JSON.stringify(result)}`);
	});
});

describe("insertImageAtLine — position routing", () => {
	// line 0: ---
	// line 1: title: Post
	// line 2: images:
	// line 3:   - /images/a.png
	// line 4: ---   ← fmEndLine
	// line 5: (empty)
	// line 6: Body text.
	const docWithImages = "---\ntitle: Post\nimages:\n  - /images/a.png\n---\n\nBody text.";

	it("inserts into frontmatter images when dropped in frontmatter", () => {
		const result = insertImageAtLine(docWithImages, "/images/b.png", 2);
		assert.ok(result.includes("  - /images/b.png"), `Got: ${JSON.stringify(result)}`);
		assert.ok(!result.includes("![]"), "Should not insert inline markdown tag");
	});

	it("inserts into body at drop position when dropped in content area", () => {
		const result = insertImageAtLine(docWithImages, "/images/b.png", 6);
		assert.ok(result.includes("![](/images/b.png)"), `Got: ${JSON.stringify(result)}`);
		const fmEntries = (result.match(/^ {2}- /gm) ?? []).length;
		assert.strictEqual(fmEntries, 1, "Should not add to frontmatter images");
	});

	it("inserts between paragraphs, not at end of document", () => {
		const doc = "---\ntitle: Post\n---\n\nFirst.\n\nSecond.";
		// drop at line 5 (empty line between "First." and "Second.")
		const result = insertImageAtLine(doc, "/images/b.png", 5);
		const bodyOnly = result.slice(result.indexOf("\n---\n", 4) + 5);
		assert.ok(
			bodyOnly.includes("First.\n\n![](/images/b.png)\n\nSecond."),
			`Expected mid-body insertion, got: ${JSON.stringify(bodyOnly)}`,
		);
	});

	it("treats closing --- line as frontmatter", () => {
		const result = insertImageAtLine(docWithImages, "/images/b.png", 4);
		assert.ok(result.includes("  - /images/b.png"), `Got: ${JSON.stringify(result)}`);
		assert.ok(!result.includes("![]"));
	});

	it("treats line after closing --- as body", () => {
		const result = insertImageAtLine(docWithImages, "/images/b.png", 5);
		assert.ok(result.includes("![](/images/b.png)"), `Got: ${JSON.stringify(result)}`);
	});

	it("inserts into body when there is no frontmatter", () => {
		const result = insertImageAtLine("Just body.", "/images/photo.png", 0);
		assert.ok(result.includes("![](/images/photo.png)"));
	});

	it("inserts into body when frontmatter has no images: key, regardless of drop line", () => {
		const doc = "---\ntitle: Post\n---\n\nBody.";
		const result = insertImageAtLine(doc, "/images/photo.png", 1);
		assert.ok(result.includes("![](/images/photo.png)"));
		assert.ok(!result.includes("images:"));
	});

	it("includes alt text in body insertion", () => {
		const result = insertImageAtLine(docWithImages, "/images/b.png", 6, "My alt");
		assert.ok(result.includes("![My alt](/images/b.png)"), `Got: ${JSON.stringify(result)}`);
	});

	it("uses configurable frontmatter key", () => {
		const doc = "---\ntitle: Post\ncover:\n  - /images/a.png\n---\n\nBody.";
		const result = insertImageAtLine(doc, "/images/b.png", 2, "", "cover");
		assert.ok(result.includes("  - /images/b.png"), `Got: ${JSON.stringify(result)}`);
		assert.ok(!result.includes("![]"));
	});
});

describe("insertImageAtLine — frontmatter shapes", () => {
	const add = (frontmatter: string, key = "images") =>
		insertImageAtLine(`---\n${frontmatter}\n---\n\nBody.`, "/b.png", 1, "", key);
	const page = (frontmatter: string) => `---\n${frontmatter}\n---\n\nBody.`;
	const inBody = (frontmatter: string) => `${page(frontmatter)}\n\n![](/b.png)\n`;

	const updated: Array<[string, string, string]> = [
		["inline array", "images: [\"/a.png\"]", "images: [\"/a.png\", \"/b.png\"]"],
		["empty inline array", "images: []", "images: [\"/b.png\"]"],
		["inline array with comment", "images: [/a.png] # hero", "images: [/a.png, \"/b.png\"] # hero"],
		["empty string", "images: \"\"", "images: \"/b.png\""],
		["unindented list", "images:\n- /a.png\ntitle: x", "images:\n- /a.png\n- /b.png\ntitle: x"],
		["unindented placeholder", "images:\n-\ntitle: x", "images:\n- /b.png\ntitle: x"],
		["list of maps", "images:\n  - src: /a.png\n    alt: x", "images:\n  - src: /a.png\n    alt: x\n  - /b.png"],
		["comment after key", "images: # hero", "images: # hero\n  - /b.png"],
		["comment before next key", "images:\n  - /a.png\n\n# next\ntitle: x", "images:\n  - /a.png\n  - /b.png\n\n# next\ntitle: x"],
	];

	for (const [name, before, after] of updated) {
		it(`updates: ${name}`, () => assert.strictEqual(add(before), page(after)));
	}

	const untouched: Array<[string, string]> = [
		["existing scalar", "images: /a.png"],
		["nested map", "images:\n  image: /a.png"],
		["array spanning lines", "images: [\n  /a.png\n]"],
		["key that only shares a prefix", "images:foo: x"],
	];

	for (const [name, before] of untouched) {
		it(`falls back to the body: ${name}`, () => assert.strictEqual(add(before), inBody(before)));
	}

	const nested: Array<[string, string, string]> = [
		["empty string", "title: x\ncover:\n  image: \"\"\n  alt: y", "title: x\ncover:\n  image: \"/b.png\"\n  alt: y"],
		["no value", "cover:\n  image:\n  alt: y", "cover:\n  image: /b.png\n  alt: y"],
		["no value with a comment", "cover:\n    image: # hero", "cover:\n    image: /b.png # hero"],
		["list", "cover:\n  image:\n    - /a.png\n  alt: y", "cover:\n  image:\n    - /a.png\n    - /b.png\n  alt: y"],
		["unindented list", "cover:\n  image:\n  - /a.png\n  alt: y", "cover:\n  image:\n  - /a.png\n  - /b.png\n  alt: y"],
		["same name at the top", "image: /x.png\ncover:\n  # hero\n  image: \"\"", "image: /x.png\ncover:\n  # hero\n  image: \"/b.png\""],
	];

	for (const [name, before, after] of nested) {
		it(`updates a nested field: ${name}`, () => assert.strictEqual(add(before, "cover.image"), page(after)));
	}

	const nestedUntouched: Array<[string, string]> = [
		["already filled in", "cover:\n  image: /a.png"],
		["missing", "cover:\n  alt: y\nimage: \"\""],
		["deeper than asked for", "cover:\n  other:\n    image: \"\""],
		["parent on 1 line", "cover: { image: \"\" }"],
		["parent without fields", "cover:\nimage: \"\""],
	];

	for (const [name, before] of nestedUntouched) {
		it(`falls back to the body for a nested field: ${name}`, () => assert.strictEqual(add(before, "cover.image"), inBody(before)));
	}

	it("updates a nested TOML field in a table or with a dotted key", () => {
		const toml = (frontmatter: string) => `+++\n${frontmatter}\n+++\nBody.`;
		const addToml = (frontmatter: string) => insertImageAtLine(toml(frontmatter), "/b.png", 1, "", "cover.image");

		assert.strictEqual(addToml("image = \"\"\n[ cover ] # hero\nimage = \"\""), toml("image = \"\"\n[ cover ] # hero\nimage = \"/b.png\""));
		assert.strictEqual(addToml("cover.image = []"), toml("cover.image = [\"/b.png\"]"));

		for (const other of ["[[cover]]\nimage = \"\"", "[other]\ncover.image = \"\"", "[cover.x]\nimage = \"\""]) {
			assert.strictEqual(addToml(other), `${toml(other)}\n\n![](/b.png)\n`);
		}
	});

	it("quotes paths that are not plain YAML", () => {
		const result = insertImageAtLine(page("images:"), "/my photo: 1.png", 1);
		assert.ok(result.includes("  - \"/my photo: 1.png\""), result);
	});

	it("closes the frontmatter where Hugo does, at any line that starts with the delimiter", () => {
		for (const closing of ["----", "--- x"]) {
			assert.strictEqual(insertImageAtLine(`---\nimages:\n${closing}\nBody.`, "/b.png", 1), `---\nimages:\n  - /b.png\n${closing}\nBody.`);
			assert.strictEqual(insertImageAtLine(`---\ntitle: x\n${closing}\nimages:\n---\n`, "/b.png", 3), `---\ntitle: x\n${closing}\nimages:\n---\n\n![](/b.png)\n`);
		}
	});

	it("finds frontmatter below blank lines", () => {
		for (const line of [0, 1, 2]) {
			assert.strictEqual(insertImageAtLine("\n---\nimages: []\n---\nBody.", "/b.png", line), "\n---\nimages: [\"/b.png\"]\n---\nBody.");
		}
	});

	it("leaves text below characters that Hugo doesn't skip in the body", () => {
		for (const start of ["\u00a0\n", "\u2003\n", "\u3000\n", "\n\ufeff"]) {
			const doc = `${start}---\nimages: []\n---\n`;
			assert.strictEqual(insertImageAtLine(doc, "/b.png", 2), `${start}---\nimages: []\n---\n\n![](/b.png)\n`);
		}

		assert.strictEqual(insertImageAtLine("\ufeff\n \t---\nimages: []\n---\n", "/b.png", 2), "\ufeff\n \t---\nimages: [\"/b.png\"]\n---\n");
	});

	it("isn't misled by comments and plain text", () => {
		for (const text of ["title: Hello # note: [draft", "title: Hello # see: 'tis", "description: foo\n  - \"bar", "x: &a\n  y: b # c: \"", "- a # b: {"]) {
			assert.strictEqual(add(`${text}\nimages: []`), page(`${text}\nimages: ["/b.png"]`));
		}

		assert.strictEqual(add("images: []\ntitle: x # a: {"), page("images: [\"/b.png\"]\ntitle: x # a: {"));
		assert.strictEqual(add("images:\n  - /a.png # was: \"x"), page("images:\n  - /a.png # was: \"x\n  - /b.png"));
		assert.strictEqual(add("images: [!!str \"/a].png\", &x '/c].png', d&!.png]"), page("images: [!!str \"/a].png\", &x '/c].png', d&!.png, \"/b.png\"]"));
		assert.strictEqual(
			insertImageAtLine("+++\nx = [1#c ]\n]\nimages = []\n+++\n", "/b.png", 1),
			"+++\nx = [1#c ]\n]\nimages = [\"/b.png\"]\n+++\n",
		);
	});

	it("keeps array comments that hold brackets", () => {
		assert.strictEqual(add("images: [] # e.g. [hero, thumb]"), page("images: [\"/b.png\"] # e.g. [hero, thumb]"));
		assert.strictEqual(add("images: [\"/a] #1.png\", '/it''s].png', /it's.png] # c]"), page("images: [\"/a] #1.png\", '/it''s].png', /it's.png, \"/b.png\"] # c]"));
		const open = "+++\nimages = [ # list [x]\n\"/a.png\"]\n+++\nBody.";
		assert.strictEqual(insertImageAtLine(open, "/b.png", 1), `${open}\n\n![](/b.png)\n`);
		const nestedArray = "+++\nimages = [[\"/a.png\"],[\"x\"]\n]\n+++\nBody.";
		assert.strictEqual(insertImageAtLine(nestedArray, "/b.png", 1), `${nestedArray}\n\n![](/b.png)\n`);
	});

	it("leaves text that looks like the key alone", () => {
		const before = [
			"description = \"\"\"\nAdd\nimages = []\nto \\\"\"\" it\"\"\"",
			"description = '''\nimages = []\n[x]'''",
			"m = [\n  [\"a\", \"]\"], # ]\n]",
			"\"a = b\" = \"\"\"\nimages = []\"\"\"",
		];

		for (const text of before) {
			assert.strictEqual(
				insertImageAtLine(`+++\n${text}\nimages = []\n+++\n`, "/b.png", 1),
				`+++\n${text}\nimages = ["/b.png"]\n+++\n`,
			);
		}

		for (const text of ["description: \"a\nimages:\nb\"", "description: 'a\nimages:\nit''s'", "x: {\nimages: [],\n}", "x: |\n  y: \"\n\n  z"]) {
			assert.strictEqual(add(`${text}\nimages: []`), page(`${text}\nimages: ["/b.png"]`));
		}
	});

	it("keeps list values that start or go on further down", () => {
		const below = "images:\n  -\n\n    # c\n    src: /a.png";
		assert.strictEqual(add(below), page(`${below}\n  - /b.png`));
		const text = "images:\n  - |\n    x\n    # foo";
		assert.strictEqual(add(`${text}\ntitle: x`), page(`${text}\n  - /b.png\ntitle: x`));
	});

	it("keeps CRLF line endings", () => {
		const doc = "---\r\nimages:\r\n  - /a.png\r\n---\r\n\r\nBody.";
		assert.strictEqual(insertImageAtLine(doc, "/b.png", 1), "---\r\nimages:\r\n  - /a.png\r\n  - /b.png\r\n---\r\n\r\nBody.");
		assert.strictEqual(insertImageAtLine(doc, "/b.png", 5), "---\r\nimages:\r\n  - /a.png\r\n---\r\n\r\nBody.\r\n\r\n![](/b.png)\r\n");
	});

	it("updates a TOML array", () => {
		assert.strictEqual(
			insertImageAtLine("+++\nimages = [\"/a.png\"]\n+++\nBody.", "/b.png", 1),
			"+++\nimages = [\"/a.png\", \"/b.png\"]\n+++\nBody.",
		);
	});

	it("ignores a TOML key inside a table", () => {
		const doc = "+++\n[params]\nimages = []\n+++\nBody.";
		assert.strictEqual(insertImageAtLine(doc, "/b.png", 1), `${doc}\n\n![](/b.png)\n`);
	});

	it("never writes markdown into JSON frontmatter", () => {
		const doc = "{\n  \"title\": \"x\"\n}\n\nBody.";
		assert.strictEqual(insertImageAtLine(doc, "/b.png", 1), `${doc}\n\n![](/b.png)\n`);
	});

	it("finds the end of JSON frontmatter in any layout", () => {
		for (const json of ["{\"title\":\"x\"}", "{\n\"title\":\"}\\\"{\",\n\"images\":[]}", "{\n\"a\": {\n\"b\":1\n}\n,\"c\":2\n  }"]) {
			const doc = `${json}\nBody.`;
			const end = json.split("\n").length;

			for (let line = 0; line < end; line++) assert.strictEqual(insertImageAtLine(doc, "/b.png", line), `${doc}\n\n![](/b.png)\n`);

			assert.strictEqual(insertImageAtLine(doc, "/b.png", end), `${doc}\n\n![](/b.png)\n`);
		}
	});
});

describe("insertImagesAtLine", () => {
	it("keeps the dropped order in the body", () => {
		assert.strictEqual(insertImagesAtLine("One.\nTwo.", ["/a.png", "/b.png"], 1), "One.\nTwo.\n\n![](/a.png)\n\n![](/b.png)\n");
	});

	it("keeps the dropped order in the frontmatter", () => {
		assert.strictEqual(
			insertImagesAtLine("---\nimages:\n---\n", ["/a.png", "/b.png", "/c.png"], 2),
			"---\nimages:\n  - /a.png\n  - /b.png\n  - /c.png\n---\n",
		);
	});

	it("encodes characters that would break a markdown link", () => {
		assert.strictEqual(insertImagesAtLine("", ["/my photo (1).png"], 0), "![](/my%20photo%20%281%29.png)\n");
		assert.strictEqual(insertImagesAtLine("", ["shot 12:30.png"], 0), "![](./shot%2012:30.png)\n");
	});
});

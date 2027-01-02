# Hugo Image Importer

A VS Code extension that streamlines adding images to Hugo content. Drag an image file from your file manager or VS Code's Explorer onto any open Hugo markdown file and the extension handles the rest automatically.

This is an independent project. It isn't affiliated with or endorsed by the [Hugo](https://gohugo.io) project.

## What it does

1. **Copies** the image into `assets/images/YYYY/MM/` (using today's date). The destination is [configurable](#configuration). The original file is preserved in its source location. An image that is already in the images directory is referenced where it is.
2. **Inserts** the reference based on where you drop:
   - **Drop in the frontmatter** — if an `images:` array exists, the URL is appended to it (featured/hero image); otherwise a `![]()` tag is appended to the body.
   - **Drop in the body** — a `![]()` markdown tag is added below the paragraph you drop it on, as a paragraph of its own.

## Requirements

The workspace must contain a Hugo configuration file (`hugo` or `config`, as `.toml`, `.yaml`, `.yml` or `.json`) at the root of the site or under `config/_default/`. The site can be a subfolder of your workspace, and sample configuration files among your content are ignored. The extension is a no-op outside Hugo sites.

## Supported formats

`.jpg` · `.jpeg` · `.png` · `.webp` · `.gif` · `.avif` · `.svg`

## Usage

1. Open your Hugo site folder in VS Code.
2. Open a markdown content file.
3. Drag an image from Finder/Explorer (or VS Code's file explorer) and drop it onto the open editor. Drop in the **frontmatter** to add to the `images:` array; drop in the **body** to insert a `![]()` tag.
4. The extension copies the file and updates the document. If VS Code shows a drop widget with multiple options, choose **"Import as Hugo image"**.

You can also place the cursor and run **Hugo Image Importer: Import Images from This Computer…** from the Command Palette, which does the same without dragging.

Filenames are changed to lowercase, without accents, spaces or symbols, so `My Café.png` becomes `my-cafe.png`. When the name is taken, a number is added, as in `my-cafe-1.png`.

An image larger than 25 MB is imported with a warning, as some hosts refuse files of that size.

## Configuration

| Setting | Default | Description |
|---|---|---|
| `hugoImageImporter.imagesDir` | `assets/images` | Path to the Hugo images directory, relative to the root of the site. Supports both `assets/` (Hugo Pipes) and `static/` directories. Ignored when `usePageBundle` is true. |
| `hugoImageImporter.organizeByDate` | `true` | When true, images are placed in a `YYYY/MM/` subdirectory beneath `imagesDir`. When false, images are placed directly in `imagesDir`. Ignored when `usePageBundle` is true. |
| `hugoImageImporter.usePageBundle` | `false` | When true, the image is placed in the same directory as the markdown file (Hugo leaf bundle mode) and referenced with a relative path. The `imagesDir` and `organizeByDate` settings are ignored. |
| `hugoImageImporter.frontmatterKey` | `images` | The YAML or TOML frontmatter key used for the featured/hero image array. Change to `image`, `cover`, `thumbnail`, etc. to match your theme's schema, or `cover.image` for a field 1 level down. Only used when dropping into the frontmatter. |
| `hugoImageImporter.copyInsteadOfMove` | `true` | When true (default), the source image is copied and the original is preserved. When false, the image is moved to the destination. A symbolic link is always copied. |

### Image directory options

**`assets/images` (default)** — use Hugo Pipes for image processing. The `assets/` prefix is stripped when generating the URL reference, so `assets/images/2025/05/photo.jpg` is referenced as `/images/2025/05/photo.jpg`.

**`static/images` or `static/img`** — images are copied verbatim to the output without processing. The `static/` prefix is stripped the same way, so `static/img/2025/05/photo.jpg` is referenced as `/img/2025/05/photo.jpg`.

**Page bundles (`usePageBundle: true`)** — images are placed next to the markdown file. The content file must be a leaf bundle (`content/posts/my-post/index.md`) for the image to show. Beside a plain page such as `content/posts/my-post.md` it only shows when the site uses `uglyURLs`, as the page is otherwise published in a folder of its own. The image is referenced by its filename only (e.g., `photo.jpg` / `![](photo.jpg)`), which Hugo resolves as a page resource.

## How image placement works

The drop position determines where the image reference goes.

### Drop in the frontmatter → `images:` array (featured image)

When you drop onto the frontmatter block and the post has an `images:` key, the URL is appended to that list:

```yaml
---
title: My Post
images:
  - /images/2025/08/hero.png      # existing
  - /images/2025/08/new-photo.png # added by extension
---
```

If the frontmatter has no `images:` key, the image falls through to a `![]()` tag at the end of the body instead. An empty string (`images: ""`) is replaced by the URL.

Inline arrays (`images: ["/a.png"]`) work in both YAML and TOML. The image also falls through to the body when the key already holds a single value (`image: /a.png`), a nested map or an array spanning several lines in brackets, and for JSON frontmatter, so existing frontmatter is never overwritten.

With `frontmatterKey` set to a field inside another, such as `cover.image`, an empty one is filled in:

```yaml
cover:
  image: /images/2025/08/hero.png # added by extension
  alt: A desk
```

### Drop in the body → inline markdown tag

When you drop anywhere below the closing `---`, a standard markdown image tag is inserted below the paragraph, list or code block at that line, or right there on a blank line — regardless of whether an `images:` array exists in the frontmatter:

```markdown
---
title: My Post
images:
  - /images/2025/08/hero.png
---

Existing body content.

![](/images/2025/08/new-photo.png)

More body content.
```

Each image gets blank lines around it, so that it's a paragraph of its own. Between the steps of a list with blank lines, the image becomes part of the step above it, so the numbering carries on.

## For other extensions

The `hugoImageImporter.import` command takes the page and the images as `vscode.Uri`s, and returns the paths the page can use:

```ts
const paths = await vscode.commands.executeCommand<string[] | undefined>("hugoImageImporter.import", page, images, line);
```

The page is only changed when you give a line, counting from 0, which works like dropping the images on that line. The result is `undefined` when the page isn't in a Hugo site or nothing is an image.

## The difference with `hugo-pick-image`

[hugo-tools](https://github.com/ChrisWiegman/hugo-tools) has a command that does nearly the same from a terminal. It moves the original and stops when the name is taken. This extension copies the image, unless you turn `copyInsteadOfMove` off, and picks a free name, such as `photo-1.png`.

## License

MIT

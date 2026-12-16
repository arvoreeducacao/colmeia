# Page packages (.zip)

The people team publishes the careers pages and the candidate messages by sending a `.zip` package. The package becomes a new version of the page, through the same version flow as `POST /api/careers/pages/:page/versions` with `{ html, css }`: the same cleanup, the same history, the same publish step. Nothing is published until someone publishes that version.

## How to send it

`POST /api/careers/pages/:page/versions` with the file as the body and `Content-Type: application/zip` (or `application/x-zip-compressed`). Only `people_team` and `admin` can send it. `:page` is one of `careers`, `opening`, `feedback`, `offer`, `invite`.

The answer is `201` with `{ version, removed, files: { used, ignored } }`. `removed` lists what the cleanup took out of the page (see below). `files.used` lists the files that went into the version; `files.ignored` lists the files the page does not use and the files the system adds (`__MACOSX/`, `.DS_Store`).

A JSON body (`{ html, css }`) keeps working on the same route, so a connector can send a page without a package.

## The format

```
index.html        required, the page
styles.css        optional, any number of .css files, in any folder
img/logo.png      optional, images and fonts the page points to
```

- `index.html` is required at the root of the package. A package with a single folder at the root (`site/index.html`, `site/img/...`) also works: that folder is the root.
- `index.html` may be a whole document (`<!doctype html><html><head>...<body>`) or only the body. Only what is inside `<body>` becomes the page; `<head>`, `<title>` and `<meta>` are dropped.
- CSS: every `.css` file of the package goes into the page, first the ones `index.html` links with `<link rel="stylesheet" href="...">`, in that order, then the others in alphabetical order, then the `<style>` blocks of `index.html`.
- Images and fonts: `src` and `srcset` in `index.html` and `url(...)` in the CSS may point to files in the package with a relative path (`img/logo.png`, `../img/bg.png` from a CSS file). The file goes inside the version as a `data:` address, so the page has no file outside the version.
- Addresses that start with `https://` stay as they are. Template fields (`{{logoUrl}}`) stay as they are.
- Text files are UTF-8.

### Allowed files

| Type   | Extensions                                       |
| ------ | ------------------------------------------------ |
| Page   | `index.html` (one)                               |
| Styles | `.css`                                           |
| Images | `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg` |
| Fonts  | `.woff2`, `.woff`                                |

The content of each image and font must match its extension (a `.png` must be a PNG).

### Limits

| What                          | Limit  |
| ----------------------------- | ------ |
| The `.zip` file               | 2 MB   |
| Files in the package          | 40     |
| `index.html`                  | 200 KB |
| All `.css` files together     | 100 KB |
| Each image or font            | 512 KB |
| All images and fonts together | 1.5 MB |

## What is refused, and why

A refused package creates no version. The answer is `422` with `{ error: 'invalid_bundle', reason, files }`, where `files` names the files at fault.

| `reason`                       | Why                                                                                                                                                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `too_large`                    | The `.zip` is over 2 MB.                                                                                                                                                                                                       |
| `not_zip`                      | The file is not a zip, or a file inside it is damaged or larger than the zip says.                                                                                                                                             |
| `encrypted`                    | The zip has a password.                                                                                                                                                                                                        |
| `unsupported`                  | The zip uses a compression other than deflate or stored, or is a ZIP64 file.                                                                                                                                                   |
| `unsafe_path`                  | A path leaves the package (`../`, `/`, `C:`, `\`) or a file is a symbolic link.                                                                                                                                                |
| `duplicate`                    | Two files have the same path.                                                                                                                                                                                                  |
| `too_many_files`               | More than 40 files.                                                                                                                                                                                                            |
| `missing_index`                | There is no `index.html` at the root.                                                                                                                                                                                          |
| `file_type`                    | A file is not in the allowed list: scripts (`.js`), other pages (`.html`), data, video and any other type. Scripts never run on Enxame pages, so the package is refused instead of shipping a page that silently does nothing. |
| `file_too_large`               | `index.html`, the CSS or an image or font is over its limit.                                                                                                                                                                   |
| `assets_too_large`             | Images and fonts together are over 1.5 MB.                                                                                                                                                                                     |
| `wrong_content`                | An image or font does not match its extension.                                                                                                                                                                                 |
| `encoding`                     | `index.html` or a `.css` file is not UTF-8.                                                                                                                                                                                    |
| `missing_file`                 | The page points to a file that is not in the package.                                                                                                                                                                          |
| `template_syntax` (as `error`) | A `{{#list}}` is not closed with `{{/list}}`.                                                                                                                                                                                  |

## What the cleanup takes out

After the package is read, the page goes through the same cleanup as every version (`cleanup.ts`). The cleanup removes and reports: `<script>`, frames, forms and buttons, `<object>`, `<embed>`, `<link>` and `<meta>`, `style="..."` attributes, `on...=` event attributes, addresses that are not `https`, `mailto` or `tel` (images may also use `data:`), `{{{field}}}` and `{{& field}}` (they become `{{field}}`), partials (`{{> other}}`), `@import` and unsafe CSS.

The page is shown in a sandboxed frame without scripts, in the editor preview and on the public page, with a content policy that allows only inline styles and `https:` or `data:` images and fonts. Nothing from a package runs in the Enxame origin.

## Fields each page receives

Use `{{field}}` for a value and `{{#list}}...{{/list}}` to repeat a list. The preview fills them with sample values.

| Page       | Fields                                                                                                                                                                              |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `careers`  | `company`, `headline`, `subheadline`, `responseDays`, `openingsCount`, `openings` (`title`, `team`, `workplace`, `pay`, `url`), `benefits` (`label`), `contactUrl`, `talentPoolUrl` |
| `opening`  | `company`, `title`, `team`, `workplace`, `pay`, `contract`, `summary`, `responsibilities`, `requirements`, `applyUrl`, `careersUrl`                                                 |
| `feedback` | `company`, `candidateName`, `openingTitle`, `feedback`                                                                                                                              |
| `offer`    | `company`, `candidateName`, `openingTitle`, `pay`, `contract`, `startDate`                                                                                                          |
| `invite`   | `company`, `candidateName`, `openingTitle`, `when`, `where`, `interviewer`                                                                                                          |

`feedback`, `offer` and `invite` are e-mails. Many e-mail apps hide images that come inside the message, so prefer `https://` images there.

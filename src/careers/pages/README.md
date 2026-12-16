# Page packages (.zip)

The people team publishes the careers pages and the candidate messages by sending a `.zip` package. The package becomes a new version of the page, through the same version flow as `POST /api/careers/pages/:page/versions` with `{ html, css }`: the same cleanup, the same history, the same publish step. Nothing is published until someone publishes that version.

## How to send it

`POST /api/careers/pages/:page/versions` with the file as the body and `Content-Type: application/zip` (or `application/x-zip-compressed`). Only `people_team` and `admin` can send it. `:page` is one of `careers`, `opening`, `feedback`, `offer`, `invite`.

The answer is `201` with `{ version, removed, files: { used, ignored } }`. `removed` lists what the cleanup took out of the page (see below). `files.used` lists the files that went into the version; `files.ignored` lists every other file, including the ones the system adds (`__MACOSX/`, `.DS_Store`).

A JSON body (`{ html, css }`) keeps working on the same route, so a connector can send a page without a package.

## The format

The package follows the page format in `docs/careers-pages.md`, the same one the MCP tool `save_careers_page_version` takes:

```
index.html        required, the body of the page
styles.css        every style of the page
```

- `index.html` is required at the root of the package. A package with a single folder at the root (`site/index.html`, `site/styles.css`) also works: that folder is the root. The names are read without case (`Index.html` works).
- `index.html` holds only the body of the page. If it is a whole document (`<!doctype html><html><head>...<body>`), only what is inside `<body>` becomes the page; `<head>`, `<title>` and `<meta>` are dropped.
- `styles.css` holds every style. A package without it saves a page without styles.
- Every other file is ignored and listed in `files.ignored`: images, fonts, scripts, other `.css` and `.html` files. Images and fonts come from an `https://` address or a `data:` URI written in the page, as in every version.
- Text files are UTF-8.

### Limits

The limits are the ones of every version, so a version from a package can be changed again through the JSON route, the quick edit and the MCP tool.

| What         | Limit              |
| ------------ | ------------------ |
| The `.zip`   | 400 KB             |
| `index.html` | 200,000 characters |
| `styles.css` | 100,000 characters |

## What is refused, and why

A refused package creates no version. The answer is `422` with `{ error: 'invalid_bundle', reason, files }`, where `files` names the files at fault.

| `reason`                       | Why                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------- |
| `too_large`                    | The `.zip` is over 400 KB (`413`).                                                 |
| `not_zip`                      | The file is not a zip, or a file inside it is damaged or larger than the zip says. |
| `encrypted`                    | The zip has a password.                                                            |
| `unsupported`                  | The zip uses a compression other than deflate or stored, or is a ZIP64 file.       |
| `unsafe_path`                  | A path leaves the package (`../`, `/`, `C:`, `\`) or a file is a symbolic link.    |
| `duplicate`                    | Two files have the same path.                                                      |
| `missing_index`                | There is no `index.html` at the root.                                              |
| `file_too_large`               | `index.html` or `styles.css` is over its limit.                                    |
| `encoding`                     | `index.html` or `styles.css` is not UTF-8.                                         |
| `template_syntax` (as `error`) | A `{{#list}}` is not closed with `{{/list}}`.                                      |

## What the cleanup takes out

After the package is read, the page goes through the same cleanup as every version (`cleanup.ts`). The cleanup removes and reports: `<script>`, frames, forms and buttons, `<object>`, `<embed>`, `<link>` and `<meta>`, `style="..."` attributes, `on...=` event attributes, addresses that are not `https`, `mailto` or `tel` (images may also use `data:`), `{{{field}}}` and `{{& field}}` (they become `{{field}}`), partials (`{{> other}}`), `@import` and unsafe CSS.

The page is shown in a sandboxed frame without scripts, in the editor preview and on the public page, with a content policy that allows only inline styles and `https:` or `data:` images and fonts. Nothing from a package runs in the Colmeia origin.

## Fields each page receives

Use `{{field}}` for a value and `{{#list}}...{{/list}}` to repeat a list. The preview fills them with sample values.

| Page       | Fields                                                                                                                                                                              |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `careers`  | `company`, `headline`, `subheadline`, `responseDays`, `openingsCount`, `openings` (`title`, `team`, `workplace`, `pay`, `url`), `benefits` (`label`), `contactUrl`, `talentPoolUrl` |
| `opening`  | `company`, `title`, `team`, `workplace`, `pay`, `contract`, `summary`, `responsibilities`, `requirements`, `applyUrl`, `careersUrl`                                                 |
| `feedback` | `company`, `candidateName`, `openingTitle`, `feedback`                                                                                                                              |
| `offer`    | `company`, `candidateName`, `openingTitle`, `pay`, `contract`, `startDate`                                                                                                          |
| `invite`   | `company`, `candidateName`, `openingTitle`, `when`, `where`, `interviewer`                                                                                                          |

`feedback`, `offer` and `invite` are e-mails. Many e-mail apps hide images that come inside the message as `data:` URIs, so use `https://` images there.

# Careers pages

The careers pages are built outside Colmeia, by a person or an assistant, and sent in. Colmeia does not edit them as code. Two doors take a page, and both follow this format:

- the MCP tool `save_careers_page_version` (see `docs/mcp.md`), with the two files as `html` and `css`;
- a zip upload on the pages screen, with the two files at the root of the zip (the reasons a zip is refused are in `src/careers/pages/README.md`).

Every page sent is saved as a new version. Publishing chooses the version people see, and any older version can be published again. The page versions live in `src/careers/pages`; the MCP tool `get_careers_page_format` answers with the same fields and rules as this file, from `src/mcp/careers-format.ts`.

## Pages

| Page | Kind | Where it shows |
|---|---|---|
| `careers` | public | `/careers`, the list of open openings |
| `opening` | public | `/careers/<opening>`, the page of each published opening |
| `feedback` | message | the message a rejected candidate receives |
| `offer` | message | the message with the job offer |
| `invite` | message | the interview invitation |

## Files

| File | What it holds | Limit |
|---|---|---|
| `index.html` | The body of the page only, as a [Mustache](https://mustache.github.io/mustache.5.html) template. No `<html>`, `<head>` or `<body>`: Colmeia adds them. | 200,000 characters |
| `styles.css` | Every style of the page. | 100,000 characters |

A request that saves a page carries both files and stays under 400 KB. In a zip, other files are ignored: images and fonts are not uploaded, so they come from an `https` address or a `data:` URI.

## Template

- `{{field}}` prints a field, always escaped.
- `{{#list}}...{{/list}}` repeats for each item of a list, and shows the block when a field is not empty.
- `{{^field}}...{{/field}}` shows the block when a field is empty or a list has no items.
- `{{.}}` prints the current item of a list of text.
- `{{{field}}}` and `{{&field}}` become `{{field}}`, and partials (`{{> name}}`) are removed, so no value is printed without escaping.
- An unclosed section is refused with `template_syntax` and the detail of the error.

## Data fields

Every page receives these fields. The sample values are what the preview uses.

### `careers`

| Field | Type | Meaning |
|---|---|---|
| `company` | text | Company name |
| `headline` | text | Main sentence of the page |
| `subheadline` | text or empty | Sentence under the headline |
| `responseDays` | number or empty | Days within which every application gets an answer |
| `openingsCount` | number | Open openings |
| `openings` | list | One item per open opening: `title`, `team`, `workplace` (text such as "Híbrido · Rio de Janeiro"), `pay` (text or empty) and `url` (link to the opening page) |
| `benefits` | list | One item per benefit: `label` |
| `contactUrl` | url or empty | Contact link of the people team |
| `talentPoolUrl` | url or empty | Link to join the talent pool |

### `opening`

| Field | Type | Meaning |
|---|---|---|
| `company` | text | Company name |
| `title` | text | Title of the opening |
| `team` | text | Team of the opening |
| `workplace` | text | Remote, hybrid or on site, with the city |
| `pay` | text or empty | Pay range |
| `contract` | text or empty | Contract type, such as CLT |
| `summary` | text | One paragraph about the job |
| `responsibilities` | list of text | What the person will do; print each item with `{{.}}` |
| `requirements` | list of text | What the opening asks for; print each item with `{{.}}` |
| `applyUrl` | url | Link to the application form |
| `careersUrl` | url | Link back to the list of openings |

### `feedback`, `offer` and `invite`

All three receive `company`, `candidateName` (full name of the candidate) and `openingTitle`. Then:

| Page | Field | Meaning |
|---|---|---|
| `feedback` | `feedback` | The feedback written for this candidate |
| `offer` | `pay` | Pay of the offer |
| `offer` | `contract` | Contract type |
| `offer` | `startDate` | Start date, already written in words |
| `invite` | `when` | Day and time, already written in words |
| `invite` | `where` | Place or video call |
| `invite` | `interviewer` | Who runs the interview |

## What a page can have

- Tags: the common text, layout, list and table tags (`header`, `nav`, `main`, `section`, `article`, `aside`, `footer`, `h1` to `h6`, `p`, `a`, `ul`, `ol`, `li`, `table` and so on), plus `img`, `picture`, `source`, `svg`, `path`, `circle`, `rect` and `g`.
- Attributes: `class`, `id`, `lang`, `dir`, `title`, `role`, `aria-*` and `data-*` on every tag; `href` on links (`https`, `mailto`, `tel`); `src`, `srcset`, `alt`, `width`, `height`, `loading` and `decoding` on images; `srcset`, `media` and `type` on `source`; the drawing attributes of the `svg` shapes.
- Links open in the whole window, with `rel="noopener noreferrer"`.
- Fonts come only through `@font-face` with an `https` or `data:` URL.

## What Colmeia removes

Colmeia cleans every page before it saves it and lists what it removed, so the person sees it:

| Code | Removed |
|---|---|
| `script` | `<script>` |
| `frame` | `<iframe>`, `<frame>`, `<frameset>` |
| `form` | `<form>`, `<input>`, `<button>`, `<textarea>`, `<select>` |
| `embed` | `<object>`, `<embed>`, `<applet>`, `<meta>`, `<link>`, `<base>` |
| `inline_style` | `<style>` tags and `style` attributes (styles go in `styles.css`) |
| `event_handler` | `on*` attributes |
| `unsafe_url` | `javascript:`, `vbscript:` and `data:text/html` links |
| `unescaped_value` | `{{{field}}}` and `{{&field}}`, turned into `{{field}}` |
| `partial` | `{{> name}}` |
| `css_import` | `@import` |
| `css_unsafe` | `expression()`, `behavior`, `-moz-binding`, `javascript:`, `<` and backslashes in the CSS |

## How a page renders

A page renders inside a sandboxed frame, without scripts, with this content security policy: `default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; font-src https: data:; form-action 'none'`. Write it to work on a phone first.

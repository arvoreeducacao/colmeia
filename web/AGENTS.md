# Rules for agents working on the web

This file adds web rules to the root `AGENTS.md`. Read both before you change `web/`.

## Form controls

- Use the components in `web/src/ui` for every choice a person makes:
  - `Select` (`select.tsx`) for one option from a list. Above 10 options it becomes a searchable combobox; pass `searchable` to force either way.
  - `DatePicker` and `DateRangePicker` (`date-picker.tsx`) for a day or a period. People type `dd/mm/aaaa` or pick in the calendar; the form receives `YYYY-MM-DD`.
  - `Checkbox` (`checkbox.tsx`) for on and off, with `indeterminate` for a partial selection.
  - `RadioGroup` (`radio-group.tsx`) for one option among a few that stay visible.
- Never render a native `<select>`, `<option>`, `<datalist>` or an `<input>` of type `checkbox`, `radio`, `date`, `datetime-local`, `month`, `week`, `time`, `range` or `color`. The browser draws them, so they break the Colmeia look and change from one system to another. `web/src/ui/native-controls.test.ts` fails when one comes back.
- Text inputs and text areas stay native.
- Every control needs a name a screen reader can read: `label` (visible, or with `hideLabel`), `aria-label`, or an outside `<label htmlFor>` pointing at the control `id`. Pass `hint` and `error` to the control instead of writing them next to it, so they are tied with `aria-describedby`.
- Give a control `name` when it lives in a `<form>` that is submitted. Each one works controlled (`value` and `onChange`) or uncontrolled (`defaultValue`).
- A new kind of control (time, slider, color) is a new component in `web/src/ui` that follows its WAI-ARIA pattern, with tests, before any screen uses it.

## Loading states

- Load data with `ResourceView` (`web/src/ui/resource-view.tsx`) and pick the skeleton `shape` closest to the screen: `table`, `cards`, `chart`, `person`, `plan`, `detail`, `form` or `shell`.
- Never show a bare loading text. `web/src/ui/skeleton.test.tsx` fails when a `role="status"` element shows only a loading message.
- A new screen that no shape fits gets a new shape in `web/src/ui/skeleton.tsx`, with the real sizes of the screen, so nothing jumps when the data arrives.

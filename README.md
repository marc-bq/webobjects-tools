# WebObjects Tools

VS Code and Cursor extension that aims for WOLips-class WebObjects tooling. It supports Wonder inline bindings and classic `.wod` declarations, and it treats Maven projects as the first build layout.

The daily workflow this MVP covers is the same one WOLips provides in Eclipse: highlight component files, jump between HTML, `.wod`, and Java, and open the component files together in real editors.

## Repository

| Field | Value |
| --- | --- |
| Package name | `webobjects-tools` |
| Display name | WebObjects Tools |
| Publisher | `marc-bq` |
| Extension id | `marc-bq.webobjects-tools` |
| Version | `0.1.0` |
| Origin remote | `https://origin.cursor.com/git/marc-b/wolips-vscode.git` (private) |
| Public repository | `https://github.com/marc-bq/webobjects-tools` |
| Preferred local path | `~/Projects/wolips-vscode` |
| Default branch | `main` |

Work happens as local commits on `main`. Do not open pull requests until that policy changes. A later push to GitHub is planned; Origin is the remote that exists now.

Cloud checkouts of this repository have used `/agent/repos/tmp-6293400cd634e04f`. That path is a cloud working copy. On a Mac, prefer `~/Projects/wolips-vscode`.

## Status

Phases 0 through 6 and the parity work are on `main`. The table lists the commit where each piece landed.

| Phase | What landed | Baseline commit |
| --- | --- | --- |
| 0 | TypeScript extension scaffold, `wod` language registration, language-server stub, extension tests, `.vsix` packaging | `a8a626b`, renamed in `fec71b2` |
| 1 | TextMate highlighting for `.wod`, HTML `<webobject>` and `<wo:...>` tags, light `.woo` and `.api` highlighting | `9875818` |
| 2 | Ctrl-click / Cmd-click navigation among HTML, `.wod`, and Java, plus reverse usages | `fd21ef8` |
| 3 | Configurable split layout of real editor groups for a component | `fa1a855` |
| — | Scroll sync between HTML, `.wod`, and Java | `3fe1f01` |
| 4 | Completion of key paths, element types, and binding keys; diagnostics | `18648f0`, `f2a4253`, `28dbc72` |
| 5 | `webobjects` launch and attach through Debugger for Java | `208f629` |
| 6 | Visual EOModel editor with format-preserving saves | `8299fef` |
| Parity | New component wizard, renames, build and deploy tasks, EOGenerator, `.api` editor | `3f21c42`, `a5ae563`, `a7e96fd`, `a276c90`, `e00939d` |

Phases 4 to 6 are done: completion and diagnostics, Maven-first launch and debug, and the visual EOModel editor. The parity work is done too: the `.api` editor, the component wizard, EOGenerator, renames, builds, and deployment through the project's scripts.

### What already works

Highlighting:

- `.wod` colors element names, element types, binding keys, strings, key paths, `YES` / `NO` / `TRUE` / `FALSE` / `NULL` / `NIL`, numbers, parent bindings (`^`), form-value bindings (`?`), `~` expressions, and comments.
- HTML injection into `text.html.basic` colors `<webobject>` and `<wo:...>` tags, `name` values, and quoted `$` and `^` bindings.
- `.woo` is language `woo` with a small property-list grammar. `.api` is language `woapi` with a small XML grammar.

Navigation (Ctrl-click on Windows and Linux, Cmd-click on macOS):

- An HTML `<webobject>` name opens the matching `.wod` declaration.
- A `.wod` declaration name returns to the matching HTML names.
- A `.wod` type opens the Java class when that source is in the workspace.
- A `.wod` binding key or key path opens the Java member. Nested paths follow the member type when that class is in the workspace, including members inherited from workspace superclasses.
- HTML `$` bindings and `<wo:...>` attribute values open the Java member.
- **WebObjects: Show HTML and WOD Usages** lists HTML and `.wod` usages of the Java member under the cursor. Members with usages show a CodeLens.
- **WebObjects: Go to Component Template** (`Cmd+Alt+1` on macOS, `Ctrl+Alt+1` elsewhere) opens the component HTML from Java.
- **WebObjects: Go to Component Java** (`Cmd+Alt+2` / `Ctrl+Alt+2`) opens the class from HTML or `.wod`.

The component index walks `*.wo` directories and matches Java classes by simple name, so the `.java` file can live in another directory. Repeated names such as `Main` stay in the nearer module. `target/`, `build/`, `out/`, and `node_modules/` are skipped.

Scroll sync (setting `wolips.syncScroll`, on by default) follows the cursor in HTML and `.wod` editors:

- On an HTML `<webobject>` name, the visible `.wod` editor scrolls to the declaration and highlights it.
- On a `.wod` binding key or key path, or an HTML `$` binding, the visible Java editor scrolls to the member and highlights it.
- On a `.wod` declaration name, the visible HTML editor scrolls to the matching `<webobject>`.
- Only editors already on screen move. Their cursor and focus stay where they are, and no file is opened.
- Element types (`<wo:...>` tag names and `.wod` types) do not scroll Java to the class declaration.
- The highlight clears when the cursor leaves the name or key path.

Key path completion offers the members of the component's Java class and its workspace superclasses:

- In `.wod`, in a binding value such as `value = gre` or `title = user.`, including form values (`?key`).
- In HTML, inside `$` and `[...]` bindings such as `value="$user."` or `value="[us"`. Typing `$` or `.` opens the list; `Ctrl+Space` opens it anywhere in a key path.
- Keys use KVC names: `getSessionName()` completes as `sessionName` and `isActive()` as `active`. Void methods, methods with parameters, and static members are left out.
- After a dot, completion follows the type of the previous segment. For a list such as `List<Item> items()`, it offers the members of `Item`, as KVC does on an `NSArray`.
- Members of the component class come first, then each superclass. Each item shows its type and the class that declares it.
- Nothing is offered on declaration names, types, strings, plain HTML attributes, parent bindings (`^name`), or after a segment that does not resolve.

Element type completion:

- In `.wod`, after `Name :`, it offers the WebObjects 5.4 dynamic elements, workspace components, and elements that have a workspace `.api` file. Workspace components come first.
- In HTML, after `<wo:`, it offers the same names plus the Wonder shortcuts such as `str`, `if`, and `loop`, each showing the element it stands for.

Binding key completion:

- In `.wod`, at the start of a binding inside a declaration, it offers the binding keys of the declaration's element and inserts `key = ;`.
- In HTML, at an attribute name inside a `<wo:...>` tag, it inserts `key=""`.
- Keys already bound in the declaration or tag are left out. Required keys come first and say so; `.api` `defaults` hints (such as `Boolean`) are shown.
- Binding keys come from, in order: a workspace `.api` file named after the element (the nearest one when several exist), the built-in WebObjects 5.4 definitions in `src/navigation/elements.ts`, and the fields and one-argument setters of a workspace component class.
- `.api` files name their element by file name. Their `class` attribute is ignored when a file name exists, because Wonder `.api` files often carry stale values such as `Main.java`.

Diagnostics (setting `wolips.diagnostics`, on by default) appear in the Problems panel with source `WOLips` for open HTML and `.wod` files:

| Code | Severity | When |
| --- | --- | --- |
| `missing-declaration` | Error | A `<webobject name>` has no declaration in the component's `.wod`. |
| `duplicate-declaration` | Error | A `.wod` declares the same name twice. |
| `unused-declaration` | Warning | A `.wod` declaration is not used by any HTML of the component. |
| `invalid-bindings` | Warning | A declaration or `<wo:...>` tag misses a required binding or breaks a validation of its definition (`.api` `<validation>` rules and the built-in one-of rules, such as `WOHyperlink` needing `action`, `href`, `pageName`, or another target). |
| `unknown-key` | Warning | A key path segment is not answered by the class it is read from. |

Unknown keys are reported only when every class on the way is known: workspace classes, or a chain that ends in `Object`, `WOComponent`, `ERXComponent`, `ERXNonSynchronizingComponent`, or `ERXStatelessComponent`, whose readable keys are listed in `src/navigation/diagnostics.ts`. Checking stops silently at a superclass or member type outside the workspace, at collections (`List<...>`, arrays, `NSArray`, `NSDictionary`, `Map`), at `@` operators, and at parent bindings. Namespaced inline attributes such as `loc:value` count as binding `value`. Problems are recomputed while typing and whenever the workspace index is rebuilt (on save and on file changes).

A run over the 87 components of the Wonder sample applications reports only four unused declarations, all real.

Known completion limits: Java changes reach completion when the file is saved, because the index is rebuilt on save; keys inherited from `WOComponent` or Wonder classes (`session`, `application`) appear only when their sources are in the workspace; `@` operators such as `@count` are not offered; `.api` files inside framework jars are not read, so Wonder elements get binding keys only when their sources (or `.api` files) are in the workspace.

Inline HTML values follow Wonder: a value without `$` or `[...]` is a literal, so `filename="btn_del.png"` is not a key path. Helper and flag suffixes such as `$name|reverse` and `$name // VALID` end the key path.

Known navigation limits: nested key paths stop when the intermediate type is not a workspace class; parent bindings (`^name`) and quoted literals do not navigate to Java; framework element classes navigate only when their `.java` source is in the workspace.

Split layout uses real text editors (`vscode.setEditorLayout` and `showTextDocument`), so search, folding, bookmarks, and later breakpoints stay available.

- **WebObjects: Open Component** (`Cmd+Alt+O` on macOS, `Ctrl+Alt+O` elsewhere) opens the component of the active editor. From the Command Palette it lists every workspace component, filtered as you type its name (or folder), with the active editor's component first. The Explorer menu offers it on `.wo` folders and on `.html`, `.wod`, `.woo`, `.api`, and `.java` files; the editor menu passes the file it was opened on.
- Default preset `default`: HTML above `.wod` in the left column, Java alone on the right.
- Built-in presets: `default`, `html-java`, `html-wod-java-columns`, `java-left`, `stacked`.
- Setting `wolips.componentLayout` holds `activePreset`, `rememberLast` (true by default), and user `presets`.
- **WebObjects: Open Component With Layout** and **WebObjects: Choose Component Layout** remember the choice.
- **WebObjects: Save Component Layout as Preset** writes the current arrangement into `wolips.componentLayout.presets`.
- **WebObjects: Reset Component Layout** restores `default`.
- A component without a `.wod` still opens the files that exist.

Launch and debug (debug type `webobjects`) runs a built `.woa` bundle through Debugger for Java (`vscjava.vscode-java-debug`), so breakpoints stay on the Java sources:

- **Launch** finds the bundle in `target/` (Maven) first, then `build/` or `dist/` (Ant), up to three folders deep; with several bundles it asks which one. Set `woa` to pick one.
- It reads `Contents/MacOS/MacOSClassPath.txt` (or the UNIX or Windows file on those platforms) for the application class, the bundle's JVM options, and the class path. `APPROOT` expands to the bundle's `Contents`, `WOROOT` and `LOCALROOT` to the settings `wolips.launch.woRoot` and `wolips.launch.localRoot`, and `HOMEROOT` to the home folder.
- The working directory is the `.woa` directory. Arguments are `-WOPort` (`port`, default 55555), `-WOAutoOpenInBrowser` (`autoOpenInBrowser`, default true), `-WODirectConnectEnabled` when `directConnect` is set, then `args`.
- JVM options are the bundle's `JVMOptions`, then `wolips.launch.vmArgs`, then `vmArgs`. The default `wolips.launch.vmArgs` is `--add-exports=java.base/sun.security.action=ALL-UNNAMED`, without which WebObjects 5.4 stops on Java 9 and later with an `IllegalAccessError` in `NSTimeZone`. Clear it for Java 8.
- **Attach** connects Debugger for Java to `hostName` (default `localhost`) and `port` (default 8000) of an application started with `-agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=8000`.
- Without Debugger for Java installed, starting a session offers to install it. Without a bundle, it says to build first (for example `mvn package`).
- The Run and Debug view also lists one dynamic launch per bundle found.

```json
{
  "type": "webobjects",
  "request": "launch",
  "name": "WebObjects: Launch",
  "port": 55555,
  "autoOpenInBrowser": true,
  "vmArgs": ["-Xmx1g"]
}
```

The configuration this produces was checked by running the real `wotaskd.woa` bundle on Java 17: it starts Wonder and takes the requested port once the default `--add-exports` option is present.

EOModel editor:

- Opening `index.eomodeld` inside an `.eomodeld` folder opens the visual editor. **WebObjects: Open EOModel** does the same. In the Explorer it is on `.eomodeld` folders and the files inside them, and in the editor menu of those files. From the Command Palette it lists every model of the workspace, filtered as you type its name, with the model of the active editor first.
- **Entities** tab: the entity list, entity fields (`className`, `externalName`, `parent`, and others), and tables of attributes and relationships. Attributes edit their column, prototype, external type, value class, width, null flag, primary key, locking, and class property flags. Relationships edit destination, to-many, mandatory, delete rule, joins (`source=destination` pairs), flattened definition, and class property.
- **Diagram** tab: one box per entity with its attributes (primary keys marked, non-class properties dimmed) and a line per relationship, thicker for to-many. Clicking a box opens the entity.
- Renames follow through: an entity rename renames its `.plist` and `.fspec`, the index entry, relationship destinations, and `parent` references; an attribute rename updates class properties, locking and primary key lists, and joins on both sides; a relationship rename updates class properties.
- **Save** writes only the files that changed. **Revert** reloads from disk. Closing the editor with unsaved changes asks whether to save. **Open plist** shows the entity's file beside the editor.

EOGenerator:

- **WebObjects: Generate EO Classes** (also on `.eomodeld` folders in the Explorer, and **Generate classes** in the EOModel editor, which saves the model first) writes one `_Entity.java` per entity that has its own class, and an `Entity.java` subclass only when it does not exist yet. `_Entity.java` is rewritten only when its content changes; subclasses are never overwritten. Entities with class `EOGenericRecord` and prototype entities are skipped.
- Destinations come from the model's `.eogen` file when there is one (`-destination`, `-subclassDestination`, `-packagedirs`, `-refmodel`, relative to the project folder), else the project's `src/main/java` or `Sources` folder, in package folders.
- Generated classes hold `ENTITY_NAME`, `ERXKey` constants (style `wonder`) and `*_KEY` strings for class-property attributes and relationships, typed accessors, `set…Relationship` and `addTo…`/`removeFrom…` methods that update inverse relationships, `localInstanceIn`, `create…` with the mandatory attributes and to-one relationships as parameters, and `fetch…` helpers.
- Java types come from each attribute's value class and type, through its prototype: prototype entities (`EOPrototypes`, `EOJDBCPrototypes`, and the like) in any model of the workspace, else common ERPrototypes names (`id`, `boolean`, `amount`, `dateTime`, `varchar…`, and others). Relationship types come from the destination entity's class in any model of the workspace.
- Settings: `wolips.eogenerator.superclass` (default `er.extensions.eof.ERXGenericRecord`, used when the entity has no parent entity) and `wolips.eogenerator.style` (`wonder`, or `plain` for String keys only).

The templates are written for this extension. Classes generated for the SecretPal and ERXTest models of the Wonder sources compile with `javac` against the WebObjects and Wonder jars, and their key types match the ones Wonder's own templates produced.

Saving keeps the original files: both old-style (OpenStep) and XML property lists are read, and each file is written back in its own format. OpenStep files are patched in place: entries and elements that did not change keep their exact bytes, and only edited values are rewritten, in the EOModeler layout (4-space indents, `; ` after entries, quotes around anything other than letters and digits). New keys go in alphabetical position when the file's keys are sorted. Keys the editor does not show (`userInfo`, `fetchSpecificationDictionary`, `internalInfo`, `connectionDictionary`, and any others) are never dropped.

This was checked against the 34 models of the Wonder sources: all 209 entity and index files come back byte for byte when nothing changes, and 1,045 random edits (changed values, removed keys, added keys, added and removed rows) all parse back to the edited model.

New component wizard:

- **WebObjects: New Component** (also on folders in the Explorer) asks for the name, the template (HTML and `.wod`, or inline HTML with Wonder tags), the superclass, the Java package, and whether to write an `.api` file.
- It creates `Name.wo/` with `Name.html`, `Name.wod` (HTML and WOD template only), and `Name.woo`, an optional `Name.api` beside the bundle, and `Name.java` with the `WOContext` constructor. It then opens the component in the split layout.
- The target folder is the components folder of the file or folder it was started from. The Java folder and package default to where most sibling components keep their classes, else the project's `src/main/java` (Maven) or `Sources` (WOLips) folder.
- The superclass list starts with the one most workspace components extend, then `WOComponent`, `ERXComponent`, `ERXNonSynchronizingComponent`, and `ERXStatelessComponent`; **Other…** takes any name. Imports are added for framework classes and for workspace classes in another package.
- Nothing is written when any of the files or the bundle folder already exists.

Renaming:

- **Rename Symbol** (F2) on a `.wod` declaration name or an HTML `<webobject name>` renames the declaration and every `<webobject>` that uses it, in the `.wod` and all HTML files of the component. It refuses a name the `.wod` already declares.
- **WebObjects: Rename Component** (editor and Explorer context menus, on HTML, `.wod`, Java, or a `.wo` folder) renames the `.wo` bundle and the files in it named after the component, the `.api` file and its `class` attribute, `.wod` declarations of that type in every component, and `<wo:Name>` / `</wo:Name>` tags in every template.
- The Java class is renamed through the Java language support (Language Support for Java renames the file and every Java reference). Without it, the class file gets the class declaration, constructors, and `Name.class` references renamed, and the file is renamed; other Java references are left for the user, and the command says so.
- Open files are saved before and after a component rename.

Build and deploy:

- Tasks of type `webobjects` (in **Tasks: Run Task** and **Tasks: Run Build Task**) build every Maven project (`pom.xml`) and Ant project (`build.xml`) in the workspace, up to three folders deep. Maven offers `package`, `clean package`, `install`, `clean install`, and `clean`, using `./mvnw` when the project has a wrapper; Ant offers its default target and `clean`. WebObjects applications come first, then frameworks.
- **WebObjects: Build** picks a project and a goal and runs the task.
- Deploy tasks run the deploy scripts the project already has: commands listed in `wolips.deploy.scripts` (a command string, or `{ "name", "command", "cwd" }`), then files named `deploy*` (`.sh`, `.command`, `.bat`, `.cmd`, `.ps1`, `.py`, `.rb`, or no extension) in the workspace and project folders and their `scripts/`, `script/`, `bin/`, `deploy/`, `deployment/`, and `tools/` folders. Each runs in its own folder; executable shell scripts run directly, others through `sh`.
- **WebObjects: Deploy** picks a script and asks for confirmation before running it.

```json
"wolips.deploy.scripts": [
  { "name": "Production", "command": "./deploy.sh production", "cwd": "MyApp" }
]
```

On the Wonder sources, task discovery finds 163 projects: 34 applications, 82 frameworks, 22 Ant projects, and the parent and jar modules.

API editor:

- Opening an `.api` file shows the visual editor; **Open as text** switches to the text editor, and **WebObjects: Edit Component API** (also an editor title button on `.api` files) switches back.
- It edits the `class` attribute, whether the component wraps content, and the bindings: name, required, `defaults` list (Actions, Boolean, Date Format Strings, Direct Action Classes, Direct Actions, Frameworks, MIME Types, Number Format Strings, Page Names, Resources, YES/NO), order, and deletion. **Add bindings from Java** adds the fields and setters of the component class that are not bindings yet.
- Validations show their message and condition. Conditions are edited as expressions such as `unbound(action) && (bound(href) || !settable(value))`, with `bound`, `unbound`, `settable`, `unsettable`, `gettable`, `ungettable`, `!`, `&&`, `||`, and parentheses. Conditions that use other elements (such as `<count>`) are kept as written and edited as text.
- Edits go through the text document, so undo, redo, save, and the dirty marker work as in any editor. Attributes and elements the editor does not show (`passthrough`, `settable`, comments, extra `<wo>` attributes) are kept. Files are written in the WOLips layout (tabs, a blank line before the bindings and before each validation).
- Diagnostics and binding completion read the saved `.api` files, so required bindings and validations added here are checked in templates.

On the 936 `.api` files of the Wonder sources, writing and reading back gives the same definition for every file, and 655 of the 657 conditions shown as expressions parse back to the same condition tree; the other two group several `<not>` children under `<and>`, which means the same.

Sample files for a visual check are in `examples/`: `examples/Main.wo/` (`Main.html`, `Main.wod`, `Main.woo`, `Main.api`) and `examples/Inline.html`.

## Decisions

These choices are already in effect. Keep them unless the project owner changes them.

- Support Wonder inline bindings and classic `.wod` files.
- Maven first for later launch and debug. Ant comes after Maven. Gradle stays out until a real project needs it.
- Implementation is original TypeScript. Do not copy WOLips sources. WOLips uses the ObjectStyle Group Software License; treat it as a behavior reference only.
- When adapting logic later, prefer [IntelliJWOPlugin](https://github.com/markusstoll/IntelliJWOPlugin) (MIT, Copyright (c) 2026 Markus Stoll) and keep attribution in `NOTICE`.
- Highlighting and HTML↔WOD navigation work without the Java extensions. Later advanced Java navigation and debug are expected to use Language Support for Java (`redhat.java`) and Debugger for Java.
- Component editing stays in real text editor groups. A webview belongs to a later visual EOModel editor, and possibly a later `.api` editor.
- The language server is a stub today. Navigation, key path completion, and layout live in the extension, because the component index and the parsers live there. Moving them to the server is a separate refactor.
- No pull requests for now. Commit on `main` in the local checkout.

## Architecture

The extension activates from `src/extension.ts` (`./out/extension.js`). It registers navigation, registers the component layout commands, and starts the language client.

```text
src/extension.ts          activation, language client
src/navigation/           component index, parsers, definition provider, usages
src/layout/               component files, presets, open-component commands
server/src/server.ts      language server stub (incremental sync only)
syntaxes/                 TextMate grammars
examples/                 sample component and inline HTML
src/test/                 extension, grammar, navigation, and layout tests
src/test/fixtures/        fixtures, including navigation components
```

Navigation modules:

- `componentIndex.ts` — workspace index of components and Java classes
- `htmlParser.ts`, `wodParser.ts`, `javaParser.ts` — source parsers
- `resolve.ts` — definition targets
- `kvc.ts`, `aliases.ts` — key-path names and tag aliases
- `usages.ts` — reverse HTML and `.wod` usages
- `register.ts` — definition provider, commands, CodeLens
- `syncScroll.ts` — scrolls the visible companion editor to the definition under the cursor
- `completion.ts` — completion of key paths, element types, and binding keys
- `elements.ts` — built-in WebObjects element definitions, `.api` parsing, and binding validations
- `elementLookup.ts` — finds the definition of an element type and lists element names
- `diagnostics.ts` — problems in HTML and `.wod` files; `diagnosticsProvider.ts` publishes them

Launch modules:

- `src/launch/woa.ts` — finds `.woa` bundles, reads their class path files, and builds Debugger for Java configurations
- `src/launch/register.ts` — the `webobjects` debug configuration provider

EOModel modules:

- `src/eomodel/plist.ts` — OpenStep and XML property lists, with in-place patching of OpenStep files
- `src/eomodel/model.ts` — `.eomodeld` loading, edits with rename cascades, and saving
- `src/eomodel/editor.ts` — the custom editor and the **Open EOModel** and **Generate EO Classes** commands
- `src/eomodel/eogenerator.ts` — `.eogen` options, prototype types, and the generated Java classes
- `media/eomodel.js`, `media/eomodel.css` — the editor webview

Wizard modules:

- `src/wizard/newComponent.ts` — plans the new component's files and suggests locations
- `src/wizard/register.ts` — the **New Component** command

Refactoring modules:

- `src/refactor/rename.ts` — declaration renames and component rename plans
- `src/refactor/register.ts` — the rename provider and **Rename Component** command

Task modules:

- `src/tasks/projects.ts` — finds Maven and Ant projects and deploy scripts
- `src/tasks/register.ts` — the `webobjects` task provider and the **Build** and **Deploy** commands

API editor modules:

- `src/api/apiDocument.ts` — `.api` reading and writing, and condition expressions
- `src/api/editor.ts` — the custom editor, its operations, and **Edit Component API**
- `media/api.js` — the editor webview

Layout modules:

- `files.ts` — locate the HTML, `.wod`, Java, `.woo`, and `.api` files of a component
- `presets.ts` — built-in and user layout presets
- `register.ts` — layout commands and editor-group placement

Grammars in `syntaxes/`:

- `wod.tmLanguage.json` — `source.wod`
- `woo.tmLanguage.json` — `source.woo`
- `api.tmLanguage.json` — `text.xml.woapi`
- `html-webobjects.injection.tmLanguage.json` — injected into `text.html.basic`

The language client talks to `server/out/server.js` over IPC and selects `wod` documents. The stub declares incremental text sync and logs that it is running. Key path completion is registered in the extension next to the definition provider; the remaining Phase 4 analysis can move here together with the index.

`npm run compile` runs `tsc -p ./` and `tsc -p ./server`. Compiled extension output goes to `out/`; compiled server output goes to `server/out/`.

## Build, test, and install

Requires Node.js and npm. The package targets VS Code `^1.85.0`. Node 22 or newer is enough; the checkout has been compiled with current Node.

From the repository root:

```bash
npm install
npm run compile
npm test
npm run package
```

Scripts:

- `npm run compile` — compile the extension and the language server
- `npm run watch` — rebuild the extension when sources change
- `npm run watch:server` — rebuild the language server when its sources change
- `npm test` — compile, then run the VS Code extension tests (`pretest` compiles first)
- `npm run package` — write `webobjects-tools-0.1.0.vsix`, with `STORE.md` as its store page
- `npm run screenshots` — retake the store page screenshots in `images/`

`npm test` runs the extension tests, including activation of `marc-bq.webobjects-tools`, in the Cursor app at `/Applications/Cursor.app` (see `.vscode-test.mjs`). Set `WOLIPS_TEST_EDITOR` to another editor binary to use it instead. When neither exists, the launcher downloads a VS Code test instance. 98 tests pass.

Downloaded VS Code 1.150 and later name their binary `Code` instead of `Electron`, and `@vscode/test-cli` 0.0.10 cannot start them. That is why the tests use Cursor.

On a machine without a display, use a display such as `DISPLAY=:1`, or:

```bash
xvfb-run -a npm test
```

If the test launcher cannot open VS Code, `npm run compile` is the minimum check that the extension and the language server compile.

### Store page and screenshots

`STORE.md` is the user-facing page shown in the Extensions view (and later the Marketplace). This README is for developers and is not packaged. `npm run package` packs `STORE.md` as the extension readme, with the `images/` folder beside it; relative image links are kept, so the Extensions view shows the images from the installed extension.

`npm run screenshots` runs `src/test/screenshots/capture.shot.ts` in a clean, downloaded VS Code 1.105.1 (set `WOLIPS_SCREENSHOT_VSCODE` for another version; Cursor opens on a login screen in a fresh profile). It opens the demo project in `examples/DemoApp/` with a 1600×1000 window, sets up each scene, and captures only the window whose title contains `DemoApp`, with `screencapture -l`. It stops with an error when no such window exists. The images are resized to 1600 pixels wide. macOS only; the terminal needs the Screen Recording permission.

Publishing to the Marketplace or Open VSX needs public image URLs: once the repository is public, add `--baseImagesUrl` with the raw file URL of the repository.

### Publish

The extension is published as `marc-bq.webobjects-tools` to the Visual Studio Marketplace (VS Code) and to Open VSX (Cursor, VSCodium, and other editors). The store page is `STORE.md`; its images are served from the public GitHub repository, so push `main` there before publishing.

1. Raise `version` in `package.json` and add a `CHANGELOG.md` entry.
2. `npm test`, then `npm run package`.
3. Visual Studio Marketplace: `npx vsce login marc-bq` once with an Azure DevOps token (scope Marketplace › Manage), then `npm run publish:vscode`.
4. Open VSX: `npx ovsx create-namespace marc-bq -p <token>` once, then `npm run publish:openvsx -- -p <token>`.

The display name is WebObjects Tools, not WOLips, so the store does not suggest an official WOLips extension. Settings and command ids keep the `wolips.` prefix.

### Run in the Extension Development Host

1. Open `~/Projects/wolips-vscode` in VS Code or Cursor.
2. Run `npm install` and `npm run compile` (or `npm run watch`).
3. Press F5 with the launch configuration **Run Extension**. The pre-launch task compiles first.
4. In the new window, open a folder that contains components. `examples/` is enough for highlighting. Navigation fixtures live under `src/test/fixtures/navigation/`.
5. Open a component file (HTML, `.wod`, or Java) and run **WebObjects: Open Component** (`Cmd+Alt+O` on macOS).

### Install the packaged extension in Cursor

```bash
npm install
npm run compile
npm run package
```

In Cursor, open Extensions, choose the `...` menu, choose **Install from VSIX...**, and select `webobjects-tools-0.1.0.vsix`. From a terminal, `cursor --install-extension webobjects-tools-0.1.0.vsix` does the same. Reload the window, then open the WebObjects project folder.

Reinstalling a `.vsix` with the same version replaces the files on disk, but Cursor keeps running the old code until **Developer: Reload Window**. Searching settings for `wolips.syncScroll` confirms that the current build is loaded.

## References

Study these trees when behavior is unclear. They are not part of this repository.

- IntelliJWOPlugin, preferred source to study before adapting logic: https://github.com/markusstoll/IntelliJWOPlugin (MIT). Useful areas include WOD references, HTML↔WOD navigation, component switching, Java line markers, and `WebObjectDefinitions.xml`.
- WOLips, behavior reference only: https://github.com/wocommunity/wolips. Do not copy fragments. Relevant behavior lives in the Eclipse plugins for locate, `wodclipse`, bindings, the component editor, launching, and the EOModel editor.

Cloud environments may already have shallow clones at `/agent/repos/IntelliJWOPlugin` and `/agent/repos/wolips`, and a working copy of this extension at `/agent/repos/tmp-6293400cd634e04f`. Those paths are absent on a typical Mac checkout. Clone the upstream repositories locally when you need them, and keep the copies outside this repository.

Project notes, when the agent store is available, record the same product choices: Wonder plus classic `.wod`, Maven first, no pull requests, and the local path `~/Projects/wolips-vscode`.

## License

MIT. See [LICENSE](LICENSE).

[NOTICE](NOTICE) records attribution for IntelliJWOPlugin. Navigation ideas and the default split of HTML above the WOD were informed by that MIT project. No IntelliJ platform sources are included. WOLips was used only as a behavior reference.

## Next work

1. **Phase 4 — completion and diagnostics.** Done. The analysis lives in the extension with the component index; moving it into the language server means moving the index and parsers too.
2. **Phase 5 — launch and debug.** Done for Maven and Ant bundles, launch and attach.
3. **Phase 6 — EOModel.** Done: reading old-style and XML models, the visual editor, format-preserving saves, and a first model diagram.
4. **Parity work.** Done: the visual `.api` editor, the component wizard, EOGenerator, renames, builds from the extension, and deployment through the project's scripts.

Possible next steps: move the analysis into the language server together with the component index; read `.api` files and prototypes from framework jars; let the EOModel diagram be arranged by hand and remember positions; add fetch specification editing to the EOModel editor.

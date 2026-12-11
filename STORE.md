# WebObjects Tools

WebObjects and Project Wonder tooling for VS Code and Cursor. It brings the everyday WOLips workflow from Eclipse to the editor: components open as HTML, `.wod`, and Java side by side; you can jump between them; key paths and bindings complete and are checked as you type; and there are visual editors for EOModels and `.api` files.

It works with classic `.wod` declarations and Wonder inline bindings (`<wo:str value="$name" />`), in Maven and Ant projects.

## Features at a glance

- Highlighting for `.wod`, `.woo`, `.api`, and the WebObjects tags in HTML
- Cmd-click / Ctrl-click navigation between HTML, `.wod`, and Java
- Components open in a split layout, with scroll sync between the files
- Completion for key paths, element types, and binding keys
- Problems for missing, duplicate, and unused declarations, missing required bindings, and unknown keys
- Launch and debug of `.woa` bundles with breakpoints in your Java code
- A visual EOModel editor and an EOGenerator that writes `_Entity` and `Entity` classes
- A visual `.api` editor
- A New Component wizard, component and declaration renames, and build and deploy tasks

## Work on a component

Right-click a `.wo` folder or any file of a component in the Explorer and choose **WebObjects: Open Component**, or press `Cmd+Alt+O` (`Ctrl+Alt+O` on Windows and Linux) in one of its files. From the Command Palette, **WebObjects: Open Component** lists all components: type part of a name and press Enter. The HTML opens above the `.wod`, with the Java class on the right. These are ordinary editors, so search, folding, and breakpoints work as usual.

When the cursor is on a `<webobject name>`, the `.wod` editor scrolls to its declaration. When it is on a binding, the Java editor scrolls to the member. The other editors keep their cursor and focus.

![A component open in the split layout: HTML and WOD on the left, Java on the right. The cursor on the Card webobject has scrolled the WOD editor to the Card declaration.](images/component-layout.png)

Cmd-click (Ctrl-click) to move between the files:

| From | To |
| --- | --- |
| An HTML `<webobject>` name | Its `.wod` declaration |
| A `.wod` declaration name | The HTML that uses it |
| A `.wod` element type | The component's Java class |
| A binding or key path in `.wod` or HTML | The Java field or method, following nested paths |

In Java, a CodeLens above each field and method used in a template shows the number of HTML/WOD usages; click it to list them. **WebObjects: Go to Component Template** (`Cmd+Alt+1`) and **WebObjects: Go to Component Java** (`Cmd+Alt+2`) switch between the template and the class.

Other layouts are available: run **WebObjects: Choose Component Layout**, or save your own arrangement with **WebObjects: Save Component Layout as Preset**.

## Completion

Key paths complete with the members of the component class and its superclasses, using KVC names (`getName()` becomes `name`, `isActive()` becomes `active`). After a dot, completion follows the type of the previous key, including the element type of a list.

![Completing currentProduct. in a WOD binding lists the Product keys: available, description, name, price, and stock.](images/completion.png)

Element types complete after `Name :` in `.wod` and after `<wo:` in HTML. The list has the WebObjects dynamic elements, your workspace components, the elements that have an `.api` file, and the Wonder shortcuts such as `str`, `if`, and `loop`.

Binding keys complete inside a declaration or a `<wo:...>` tag. Required bindings are listed first, and bindings that are already set are left out. The keys come from the element's `.api` file, the built-in WebObjects definitions, or the fields of a component class.

![Completing attributes in a wo:ProductCard tag offers the compact and showPrice bindings of the ProductCard component first.](images/binding-completion.png)

## Problems as you type

Open HTML and `.wod` files are checked as you edit. Problems are listed in the Problems panel with source `WOLips`:

- A `<webobject>` name that has no declaration in the `.wod`
- A name that is declared twice
- A declaration that no HTML uses
- A required binding that is missing, or a broken `.api` validation rule (for example, a `WOHyperlink` with no action, `href`, or page name)
- A key that the class does not answer, such as a misspelled `curentProduct`

Unknown keys are reported only when the whole path is known. Checking stops quietly at framework classes whose sources are not in the workspace and at collections.

![The Problems panel lists a missing Footer declaration, a WOConditional without its condition binding, and an unknown key curentProduct.](images/diagnostics.png)

## Run and debug

Add a launch configuration of type `webobjects`, or pick **WebObjects** in the Run and Debug view. The extension finds the built `.woa` bundle (in `target/` for Maven, or in `build/` or `dist/` for Ant) and reads its class path and JVM options. It then starts the application through Debugger for Java, so breakpoints in your sources work.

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

To debug an application that is already running with a JDWP agent, use `"request": "attach"` with `hostName` and `port`.

WebObjects 5.4 needs `--add-exports=java.base/sun.security.action=ALL-UNNAMED` on Java 9 and later. The extension adds this option by default through the `wolips.launch.vmArgs` setting; clear the setting if you run on Java 8.

## EOModel editor

Right-click an `.eomodeld` folder (or a file in it) and choose **WebObjects: Open EOModel**, or run that command from the Command Palette and type the model name. The **Entities** tab edits entities, attributes (column, prototype, types, width, and the null, key, locking, and class-property flags), and relationships (destination, to-many, mandatory, delete rule, joins, and flattened definition). The **Diagram** tab draws the entities and their relationships.

Renames follow through: renaming an entity or attribute updates relationships, joins, and key lists in the whole model. **Save** writes only the files that changed, in their original format. Unchanged entries keep their exact bytes, so diffs stay small, and keys the editor does not show are kept.

![The EOModel editor with the Customer entity open: its attributes table and the orders relationship to Order.](images/eomodel-editor.png)

**Generate classes** (or **WebObjects: Generate EO Classes**) writes an `_Entity.java` for each entity and an `Entity.java` subclass when it does not exist yet. Subclasses are never overwritten. Generated classes have typed accessors, key constants (`ERXKey` with Wonder), relationship helpers that keep inverses in sync, and `create…` and `fetch…` methods. Destinations come from the model's `.eogen` file when there is one.

## API editor

`.api` files open in a visual editor. You can set the bindings, whether each is required, and its defaults list (such as Boolean, YES/NO, or Page Names), and reorder them. **Add bindings from Java** adds the component's fields that are not bindings yet.

Validations are written as expressions such as `unbound(action) && (bound(href) || !settable(value))`. Required bindings and validations take effect in completion and in the Problems panel as soon as the file is saved. **Open as text** switches to the XML at any time.

![The API editor for ProductCard: three bindings with their required flags and defaults, and a validation that needs showPrice when compact is bound.](images/api-editor.png)

## Create, rename, build, and deploy

- **WebObjects: New Component** (also on folders in the Explorer) creates the `.wo` bundle, the Java class, and an optional `.api` file. It uses an HTML and WOD template or an inline Wonder template. The superclass, package, and Java folder default to what your other components use.
- **Rename Symbol** (`F2`) on a declaration name renames it in the `.wod` and in every HTML of the component.
- **WebObjects: Rename Component** renames the bundle, its files, the `.api` file, the Java class, and every `.wod` declaration and `<wo:Name>` tag that uses the component.
- **WebObjects: Build** and **Tasks: Run Build Task** run Maven (`package`, `install`, `clean`, and others; through `./mvnw` when present) or Ant for each project in the workspace.
- **WebObjects: Deploy** runs your project's own deploy scripts (`deploy*` files, or the commands in `wolips.deploy.scripts`) after you confirm.

## Requirements

- VS Code 1.85 or later, or Cursor
- [Debugger for Java](https://marketplace.visualstudio.com/items?itemName=vscjava.vscode-java-debug) to run and debug applications. The extension offers to install it when you start a session.
- [Language Support for Java](https://marketplace.visualstudio.com/items?itemName=redhat.java) is recommended. Renaming a component uses it to update the Java references.

Your Java sources must be in the workspace for navigation, completion, and key checks to see the classes. Keys of framework classes whose sources are not in the workspace are not completed or checked.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `wolips.syncScroll` | `true` | Scroll the visible `.wod` and Java editors to the name under the cursor. |
| `wolips.diagnostics` | `true` | Report WebObjects problems in HTML and `.wod` files. |
| `wolips.componentLayout` | `default` preset | The split layout used by **Open Component**, and your saved presets. |
| `wolips.launch.vmArgs` | `--add-exports=…` | JVM options added to every launch. |
| `wolips.launch.woRoot` | empty | Folder that `WOROOT` class path entries point to. Empty uses `/System` on macOS and Linux. |
| `wolips.launch.localRoot` | empty | Folder that `LOCALROOT` class path entries point to. Empty uses `/` on macOS and Linux. |
| `wolips.deploy.scripts` | `[]` | Extra deploy commands, shown before the `deploy*` scripts found in the projects. |
| `wolips.eogenerator.superclass` | `er.extensions.eof.ERXGenericRecord` | Superclass of generated classes for entities without a parent. |
| `wolips.eogenerator.style` | `wonder` | `wonder` adds `ERXKey` constants; `plain` uses only string keys. |

## Commands

All commands are in the Command Palette under **WebObjects**:

| Command | Shortcut (macOS) |
| --- | --- |
| Open Component | `Cmd+Alt+O` |
| Go to Component Template | `Cmd+Alt+1` |
| Go to Component Java | `Cmd+Alt+2` |
| Open Component With Layout, Choose / Save / Reset Component Layout | |
| Show HTML and WOD Usages | |
| New Component, Rename Component | |
| Open EOModel, Generate EO Classes | |
| Edit Component API | |
| Build, Deploy | |

On Windows and Linux, use `Ctrl` instead of `Cmd`.

## Feedback

Report problems and ideas in the [issue tracker](https://github.com/marc-bq/webobjects-tools/issues).

## License

MIT. This is an independent project. It is not affiliated with Apple or with the WOLips project of the WOCommunity.

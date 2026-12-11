# WOLips for VS Code

Extensió de VS Code per editar aplicacions WebObjects amb el flux de treball diari de WOLips: components, plantilles i, més endavant, depuració i models de dades.

VS Code extension for editing WebObjects applications with the daily workflow of WOLips: components, templates, and later debugging and data models.

## Objectius / Goals

- Donar suport tant als bindings clàssics de fitxers `.wod` com als bindings inline de Wonder (`<webobject>` i etiquetes `<wo:...>`).
- Mantenir l'edició de text real: els fitxers continuen obrint-se com a text, amb cerca, plegat i marcadors.
- Separar la interfície (aquesta extensió) de l'anàlisi del llenguatge (language server en TypeScript, al mateix repositori).
- Implementació pròpia. Aquest projecte no copia codi de WOLips.

Support both classic `.wod` bindings and Wonder inline bindings. Keep real text editing. The TypeScript language server lives in this repository. The implementation is original and does not copy WOLips code.

## MVP

L'MVP cobreix les fases 0 a 3:

1. **Bastida** (aquesta fase): extensió TypeScript que s'activa amb el llenguatge `wod`, language server stub i proves.
2. **Ressaltat** de `.wod` i de les etiquetes WebObjects dins de l'HTML. Els fitxers de mostra són a `examples/`. Obriu-los a l'Extension Development Host i canvieu entre un tema clar i un de fosc per comprovar els colors. `.woo` i `.api` tenen un ressaltat lleuger.
3. **Navegació** amb Ctrl-click (Cmd-click a macOS) entre HTML, `.wod` i Java. Des d'un membre Java, **WebObjects: Show HTML and WOD Usages** mostra els usos, i el CodeLens en compta els usos. **WebObjects: Go to Component Template** obre l'HTML del component.
4. **Disposició partida** configurable. Per defecte, HTML a dalt i `.wod` a baix a l'esquerra, i Java a la dreta.

## Disposició del component / Component layout

Obriu un fitxer del component (HTML, `.wod` o Java) i executeu **WebObjects: Open Component** (`Ctrl+Alt+O`, `Cmd+Alt+O` a macOS). La disposició per defecte deixa l'HTML a dalt i el `.wod` a baix a la columna esquerra, i el Java sol a la dreta, encara que la classe sigui en un altre directori. Els fitxers s'obren en grups d'editors reals.

- **WebObjects: Open Component With Layout** tria un preset i el recorda.
- **WebObjects: Choose Component Layout** canvia el preset recordat.
- **WebObjects: Save Component Layout as Preset** desa la disposició actual a `wolips.componentLayout.presets`.
- **WebObjects: Reset Component Layout** torna al preset `default`.

Presets integrats: `default`, `html-java`, `html-wod-java-columns`, `java-left`, `stacked`. `wolips.componentLayout.activePreset` tria el preset; `rememberLast` (cert per defecte) reutilitza l'última tria. Si el component no té `.wod` (bindings inline), s'obren els fitxers que existeixen.

Open a component file and run **WebObjects: Open Component**. The default layout puts HTML above `.wod` on the left and Java on the right. Presets live in `wolips.componentLayout`. The last chosen layout is remembered. A component without a `.wod` still opens the files that exist.

Fora de l'MVP, i previst després: anàlisi de bindings, llançament i depuració (Maven primer) i l'editor visual d'EOModel.

The MVP is phases 0–3: scaffold, highlighting, Ctrl-click navigation, and a configurable split layout. Binding analysis, Maven-first launch and debug, and the visual EOModel editor come later.

## Desenvolupament / Development

Cal Node.js 22 o compatible i npm.

```bash
npm install
npm run compile
```

Per obrir l'Extension Development Host des de VS Code o Cursor: obriu aquesta carpeta, executeu `npm install` i `npm run compile` (o `npm run watch`) i premeu F5 amb la configuració **Run Extension**. A la finestra nova, obriu un projecte amb components (`examples/` serveix de mostra, o un projecte WebObjects) i executeu **WebObjects: Open Component**.

Per instal·lar-la a Cursor sense el Development Host:

```bash
npm install
npm run compile
npm run package
```

Després, a Cursor: Extensions → `...` → **Install from VSIX...** i trieu `wolips-vscode-0.0.1.vsix`. Recarregueu la finestra i obriu la carpeta del projecte.

To run it in Cursor, open this folder, run `npm install` and `npm run compile`, then press F5 with **Run Extension**. In the new window, open a component and run **WebObjects: Open Component**. To install the packaged extension, run `npm run package` and use **Install from VSIX...**.

Scripts:

- `npm run compile` — compila l'extensió i el language server.
- `npm run watch` — recompila l'extensió en canviar els fonts. El servidor es recompila amb `npm run watch:server`.
- `npm run package` — genera el paquet `.vsix`.
- `npm test` — executa les proves d'extensió.

## Proves / Tests

```bash
npm test
```

`npm test` descarrega una instància de VS Code i llança les proves d'extensió, inclosa l'activació de `marc-b.wolips-vscode`. En un entorn sense pantalla, cal un display (per exemple `DISPLAY=:1`) o bé:

```bash
xvfb-run -a npm test
```

Si el llançador de proves no pot obrir VS Code, `npm run compile` continua sent la comprovació mínima que l'extensió i el language server compilen.

## Llicència / License

MIT. Vegeu [LICENSE](LICENSE).

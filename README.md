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

Fora de l'MVP, i previst després: anàlisi de bindings, llançament i depuració (Maven primer) i l'editor visual d'EOModel.

The MVP is phases 0–3: scaffold, highlighting, Ctrl-click navigation, and a configurable split layout. Binding analysis, Maven-first launch and debug, and the visual EOModel editor come later.

## Desenvolupament / Development

Cal Node.js 22 o compatible i npm.

```bash
npm install
npm run compile
```

Per obrir l'Extension Development Host des de VS Code o Cursor: obriu aquesta carpeta, executeu `npm run compile` (o `npm run watch`) i premeu F5 amb la configuració **Run Extension**. A la finestra nova, obriu un fitxer `*.wod` o una carpeta que en contingui.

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

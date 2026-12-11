/** Short Wonder tag names mapped to element class simple names. */
export const WO_TAG_ALIASES: Record<string, string> = {
  str: "WOString",
  string: "WOString",
  if: "WOConditional",
  not: "WOConditional",
  conditional: "WOConditional",
  condition: "WOConditional",
  loop: "WORepetition",
  foreach: "WORepetition",
  repeat: "WORepetition",
  repetition: "WORepetition",
  form: "WOForm",
  textfield: "WOTextField",
  textField: "WOTextField",
  checkbox: "WOCheckBox",
  checkBox: "WOCheckBox",
  link: "WOHyperlink",
  hyperlink: "WOHyperlink",
  image: "WOImage",
  img: "WOImage",
  submit: "WOSubmitButton",
  submitButton: "WOSubmitButton",
  container: "WOGenericContainer",
  genericContainer: "WOGenericContainer",
  element: "WOGenericElement",
  genericElement: "WOGenericElement",
};

export function resolveTagClassName(localName: string): string {
  return WO_TAG_ALIASES[localName] ?? WO_TAG_ALIASES[localName.toLowerCase()] ?? localName;
}

import { JavaClassModel, JavaMember } from "./javaParser";

export interface ResolvedMember {
  member: JavaMember;
  owner: JavaClassModel;
  file: string;
}

export function capitalize(key: string): string {
  if (!key) {
    return key;
  }
  return key.charAt(0).toUpperCase() + key.slice(1);
}

export function decapitalize(name: string): string {
  if (!name) {
    return name;
  }
  if (name.length > 1 && name[0] === name[0].toUpperCase() && name[1] === name[1].toUpperCase()) {
    return name;
  }
  return name.charAt(0).toLowerCase() + name.slice(1);
}

/** KVC names that a template key path may use for this Java member. */
export function kvcNames(memberName: string): string[] {
  const names = new Set<string>([memberName]);
  if (memberName.startsWith("get") && memberName.length > 3 && memberName[3] === memberName[3].toUpperCase()) {
    names.add(decapitalize(memberName.slice(3)));
  } else if (memberName.startsWith("is") && memberName.length > 2 && memberName[2] === memberName[2].toUpperCase()) {
    names.add(decapitalize(memberName.slice(2)));
  } else if (memberName.startsWith("set") && memberName.length > 3 && memberName[3] === memberName[3].toUpperCase()) {
    names.add(decapitalize(memberName.slice(3)));
  } else if (memberName.startsWith("_get") && memberName.length > 4) {
    names.add(decapitalize(memberName.slice(4)));
  } else if (memberName.startsWith("_") && memberName.length > 1) {
    names.add(memberName.slice(1));
  }
  return [...names];
}

export function findMember(classes: JavaClassModel[], key: string): JavaMember | undefined {
  const cap = capitalize(key);
  const candidates: Array<(member: JavaMember) => boolean> = [
    (member) => member.kind === "method" && member.name === key && member.paramCount === 0,
    (member) => member.kind === "method" && member.name === `get${cap}` && member.paramCount === 0,
    (member) => member.kind === "method" && member.name === `is${cap}` && member.paramCount === 0,
    (member) => member.kind === "method" && member.name === key,
    (member) => member.kind === "field" && member.name === key,
    (member) => member.kind === "field" && member.name === `_${key}`,
    (member) => member.kind === "method" && member.name === `_${key}`,
    (member) => member.kind === "method" && member.name === `_get${cap}`,
    (member) => member.kind === "method" && member.name === `_is${cap}`,
    (member) => member.kind === "method" && member.name === `set${cap}` && member.paramCount === 1,
    (member) => member.kind === "method" && member.name === `_set${cap}` && member.paramCount === 1,
    (member) => member.kind === "field" && member.name === `is${cap}`,
    (member) => member.kind === "field" && member.name === `_is${cap}`,
  ];
  for (const predicate of candidates) {
    for (const cls of classes) {
      const found = cls.members.find((member) => !member.isStatic && predicate(member));
      if (found) {
        return found;
      }
    }
  }
  return undefined;
}

export function ownerOf(classes: JavaClassModel[], member: JavaMember): JavaClassModel | undefined {
  return classes.find((cls) => cls.members.includes(member));
}

import { test, expect } from "@playwright/test";
import {
  types,
  issue,
  empty,
  option,
  choices,
  styleWarnings,
} from "../packages/contracts/src/materials";
import { randomUUID } from "node:crypto";
test("13 typów pytań · odpowiedzi i odwołania do dowodów", () => {
  const id = randomUUID();
  const article = {
    title: "Base",
    lead: "Intro",
    outline: "",
    cover: "",
    sources: [],
    blocks: [
      {
        id,
        checked: true,
        type: "paragraph" as const,
        text: "Text",
        sources: [],
      },
    ],
  };
  for (const type of Object.keys(types) as (keyof typeof types)[]) {
    const options = choices.has(type)
      ? (type === "TRUE_FALSE" ? ["True", "False"] : ["Cat", "Dog", "Fox"]).map(
          (text, i) => ({
            ...option(),
            text,
            correct:
              !["ORDERING", "MATCHING", "CATEGORIZATION"].includes(type) &&
              i < (type === "MULTIPLE_CHOICE" ? 2 : 1),
            partner: text + " pair",
            group: String(i % 2),
          }),
        )
      : [];
    const c = {
      ...empty(),
      title: "Fill __",
      type,
      refs: [id],
      explanation: "Explanation",
      options,
      pattern:
        type === "MISSING_DIGITS"
          ? "*66"
          : type === "MISSING_LETTERS"
            ? "C_T"
            : "TAC",
      solution: type === "MISSING_DIGITS" ? "9" : "CAT",
      answer: type === "NUMERIC" ? 0 : null,
    };
    expect(issue("questions", c, article), type).toBe("");
    expect(
      issue("questions", { ...c, refs: [randomUUID()] }, article),
      type,
    ).toBeTruthy();
    expect(
      issue(
        "questions",
        { ...c, options: [], solution: "", answer: null },
        article,
      ),
      type,
    ).toBeTruthy();
  }
  expect(styleWarnings("In today’s world we delve into…")).toHaveLength(2);
});

import { repeated } from "../apps/api/src/unique";
test("Powtórki w jednej sekcji i różne pytania o to samo zwierzę", () => {
  const x = {
    ...empty(),
    title: "A tiger hides",
    body: "The tiger hides in long grass to approach its prey.",
    refs: [randomUUID()],
  };
  expect(
    repeated("facts", x, {
      ...x,
      title: "Another title",
      body: "A tiger hides in long grass to approach its prey!",
    }),
  ).toBeTruthy();
  expect(
    repeated("questions", x, { ...x, title: "A TIGER HIDES?" }),
  ).toBeTruthy();
  expect(
    repeated(
      "cards",
      { ...x, body: "Tiger" },
      { ...x, title: "Which animal swims?", body: "Tiger" },
    ),
  ).toBeFalsy();
});

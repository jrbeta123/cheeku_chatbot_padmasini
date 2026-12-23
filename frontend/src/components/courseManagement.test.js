import assert from "node:assert/strict";
import test from "node:test";
import { groupMaterialsByChapter } from "./courseManagement.js";

test("groups grammar materials into chapters and keeps their sections together", () => {
  const materials = [
    { id: "one", main_category: "Grammar", topic: "Nouns" },
    { id: "two", main_category: "Grammar", chapter: "Nouns" },
    { id: "three", main_category: "Grammar", topic: "Verbs" },
  ];

  const chapters = groupMaterialsByChapter(materials, "Grammar");

  assert.deepEqual(chapters.map(({ title }) => title), ["Nouns", "Verbs"]);
  assert.deepEqual(chapters[0].materials.map(({ id }) => id), ["one", "two"]);
  assert.equal(chapters[0].subcategory, "");
});

test("keeps reading chapters with the same name in different sections separate", () => {
  const materials = [
    { id: "one", main_category: "Reading Comprehension", subcategory: "Anuchhed", topic: "A Visit" },
    { id: "two", main_category: "Reading Comprehension", subcategory: "Gadya", topic: "A Visit" },
    { id: "three", main_category: "Grammar", topic: "A Visit" },
  ];

  const chapters = groupMaterialsByChapter(materials, "Reading Comprehension");

  assert.equal(chapters.length, 2);
  assert.notEqual(chapters[0].id, chapters[1].id);
  assert.deepEqual(chapters.map(({ subcategory }) => subcategory), ["Anuchhed", "Gadya"]);
  assert.deepEqual(chapters.map(({ materials: sections }) => sections.length), [1, 1]);
});

test("provides a fallback title when legacy material has no chapter name", () => {
  const chapters = groupMaterialsByChapter(
    [{ id: "legacy", main_category: "Grammar" }],
    "Grammar",
  );

  assert.equal(chapters[0].title, "Untitled chapter");
});
